"use client";

import { use, useRef, useState, useCallback, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check, Loader2 } from "lucide-react";
import { ProjectProvider, useProject } from "@/contexts/ProjectContext";
import { MonacoEditor } from "@/components/editor/MonacoEditor";
import { PdfPreview, type PdfPreviewHandle } from "@/components/editor/PdfPreview";
import { ChatPanel, type ChatPanelHandle } from "@/components/chat/ChatPanel";
import { ResizeHandle } from "@/components/editor/ResizeHandle";
import { Button } from "@/components/ui/button";
import { applyDiffs, type ParsedDiff, type PendingChange } from "@/lib/diff-parser";
import { PHASE1_STEPS, type PhaseProgress } from "@/lib/phase1";
import type { editor } from "monaco-editor";

const lineSpanOf = (text: string) =>
  Math.max(1, text.split("\n").length - (text.endsWith("\n") ? 1 : 0));
const newlinesIn = (text: string) => text.split("\n").length - 1;

// Fold freshly applied changes into the pending list. A change that rewrites
// text INSIDE a still-pending proposal (the agent revising its own proposal
// after the user's feedback) is merged into it: Keep then accepts the
// revision and Undo goes back to the text before the first proposal — never
// two stacked changes on one bullet. Pending changes that sit after an applied
// one shift by its size difference so their offsets and line markers stay right.
function mergePending(existing: PendingChange[], incoming: PendingChange[]): PendingChange[] {
  const list = existing.map((c) => ({ ...c }));
  for (const c of incoming) {
    const delta = c.newText.length - c.originalText.length;
    const lineDelta = newlinesIn(c.newText) - newlinesIn(c.originalText);
    const host = list.find(
      (e) =>
        e.offset <= c.offset &&
        c.offset + c.originalText.length <= e.offset + e.newText.length
    );
    for (const e of list) {
      if (e === host || e.offset <= c.offset) continue;
      e.offset += delta;
      e.startLine += lineDelta;
      e.endLine += lineDelta;
    }
    if (host) {
      const rel = c.offset - host.offset;
      host.newText =
        host.newText.slice(0, rel) + c.newText + host.newText.slice(rel + c.originalText.length);
      host.endLine = host.startLine + lineSpanOf(host.newText) - 1;
      if (c.source) host.source = c.source;
    } else {
      list.push({ ...c });
    }
  }
  return list;
}

// Keep/Undo on a Phase 3 rewrite is recorded on its agent, so a reopen (or
// another tab) knows it was reviewed and does not offer it again.
function reportPhase3Review(changes: PendingChange[], review: "kept" | "undone") {
  for (const c of changes) {
    if (!c.source) continue;
    fetch("/api/llm/phase3", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "review", agentId: c.source.agentId, review }),
    }).catch(() => {});
  }
}

function EditorContent({ projectId }: { projectId: string }) {
  const { project, activeFile, updateFileContent, isLoading, isSaving, saveVersion } =
    useProject();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const pdfRef = useRef<PdfPreviewHandle>(null);
  const [scrollToLine, setScrollToLine] = useState<number | undefined>();
  const initialSaveVersion = useRef(saveVersion);

  const [editorWidthPct, setEditorWidthPct] = useState(60);
  const [chatHeightPx, setChatHeightPx] = useState(200);
  const [chatExpanded, setChatExpanded] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  const [pendingChanges, setPendingChanges] = useState<PendingChange[]>([]);
  const pendingChangesRef = useRef(pendingChanges);
  pendingChangesRef.current = pendingChanges;
  const contentBeforeApply = useRef<string>("");
  const activeFileRef = useRef(activeFile);
  activeFileRef.current = activeFile;

  // --- Phase 1 workflow ---
  const chatRef = useRef<ChatPanelHandle>(null);
  const lastApplyMadeChanges = useRef(false);
  // Phase 2: an item's proposal is pending; Keep/Undo on it answers the agent.
  const phase2Awaiting = useRef(false);
  const phase2Undone = useRef(false);
  const searchParams = useSearchParams();
  const router = useRouter();
  const phase1Started = useRef(false);
  const [phase1, setPhase1] = useState({
    active: false,
    stepIndex: 0,
    awaiting: false,
  });
  const phase1Ref = useRef(phase1);
  phase1Ref.current = phase1;
  const [phase2Active, setPhase2Active] = useState(false);
  // Phase 3: rewrites have landed as pending Keep/Undo and await review.
  // Phase 3 landed rewrites and waits for Keep/Undo; remembers whether any
  // agent failed, because a run with failures must never be marked complete.
  const [phase3Active, setPhase3Active] = useState<{ failed: number; total: number } | null>(null);

  const handleVerticalResize = useCallback(
    (delta: number) => {
      if (!containerRef.current) return;
      const totalWidth = containerRef.current.offsetWidth;
      const pctDelta = (delta / totalWidth) * 100;
      setEditorWidthPct((prev) => Math.min(80, Math.max(20, prev + pctDelta)));
    },
    []
  );

  const handleHorizontalResize = useCallback(
    (delta: number) => {
      setChatHeightPx((prev) => Math.min(500, Math.max(48, prev - delta)));
    },
    []
  );

  const handleApplyCode = useCallback(
    (code: string) => {
      if (!activeFile) return;
      const trimmed = code.trim();
      const isCompleteDoc =
        trimmed.includes("\\documentclass") || trimmed.includes("\\begin{document}");
      if (!isCompleteDoc) {
        alert(
          "This code block is only a snippet, not the complete document. Ask the AI to return the full file before applying."
        );
        return;
      }
      updateFileContent(activeFile.uuid, code);
    },
    [activeFile, updateFileContent]
  );

  const handleApplyDiffs = useCallback(
    (diffs: { search: string; replace: string; hint?: number; anchorBefore?: string; source?: { runId: string; agentId: string } }[]) => {
      // Apply against the LIVE content, never the closure's: Phase 3 lands one
      // batch of agents after another, so this can run twice before the page
      // re-renders, and the second apply must build on the first.
      const file = activeFileRef.current;
      if (!file) return { applied: 0, errors: [] as string[] };

      const parsed: ParsedDiff[] = diffs.map((d) => ({
        // Unique across applies: pending changes accumulate, and Keep/Undo
        // address them by id.
        id: crypto.randomUUID(),
        search: d.search,
        replace: d.replace,
        hint: d.hint,
        anchorBefore: d.anchorBefore,
        source: d.source,
      }));

      const result = applyDiffs(file.content, parsed);

      // Record for the Phase 1 loop whether this proposal created a pending change.
      lastApplyMadeChanges.current = result.changes.length > 0;

      if (result.changes.length > 0) {
        updateFileContent(file.uuid, result.content);
        // Keep the refs current synchronously (state lands on the next render):
        // a second apply in the same tick builds on this one instead of
        // overwriting it, and the new changes join the pending list.
        activeFileRef.current = { ...file, content: result.content };
        const merged = mergePending(pendingChangesRef.current, result.changes);
        pendingChangesRef.current = merged;
        setPendingChanges(merged);
      }

      // Hand the outcome back so the chat can make a silent no-op visible
      // (a proposed change that matched nothing in the file, or was malformed).
      return { applied: result.changes.length, errors: result.errors };
    },
    [updateFileContent]
  );

  const handleKeepChange = useCallback((id: string) => {
    reportPhase3Review(pendingChangesRef.current.filter((c) => c.id === id), "kept");
    setPendingChanges((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const handleUndoChange = useCallback(
    (id: string) => {
      phase2Undone.current = true;
      const file = activeFileRef.current;
      if (!file) return;
      const change = pendingChangesRef.current.find((c) => c.id === id);
      if (!change) return;
      reportPhase3Review([change], "undone");

      // Find where the applied text sits so we can swap it back for the original.
      // For a pure deletion (newText === "") indexOf("") returns 0 and would
      // prepend the original block to the TOP of the file, so use the recorded
      // offset where the deletion happened instead.
      // Prefer the recorded position when the applied text is still there
      // (exact, immune to repeated text); fall back to a search.
      const atOffset =
        file.content.slice(
          change.offset,
          change.offset + change.newText.length
        ) === change.newText;
      const idx =
        change.newText === "" || atOffset
          ? change.offset
          : file.content.indexOf(change.newText);
      if (idx < 0) return;

      const reverted =
        file.content.substring(0, idx) +
        change.originalText +
        file.content.substring(idx + change.newText.length);
      updateFileContent(file.uuid, reverted);

      // Reverting changed the file's length and line count; shift every pending
      // change that sits after this one so its offset and line markers stay valid.
      const charDiff = change.originalText.length - change.newText.length;
      const linesDiff =
        change.originalText.split("\n").length -
        change.newText.split("\n").length;

      setPendingChanges((prev) =>
        prev
          .filter((c) => c.id !== id)
          .map((c) =>
            c.offset > idx
              ? {
                  ...c,
                  offset: c.offset + charDiff,
                  startLine: c.startLine + linesDiff,
                  endLine: c.endLine + linesDiff,
                }
              : c
          )
      );
    },
    [updateFileContent]
  );

  const handleKeepAll = useCallback(() => {
    reportPhase3Review(pendingChangesRef.current, "kept");
    setPendingChanges([]);
    contentBeforeApply.current = "";
  }, []);

  const handleUndoAll = useCallback(() => {
    phase2Undone.current = true;
    const file = activeFileRef.current;
    const pending = [...pendingChangesRef.current].sort((a, b) => b.offset - a.offset);
    if (!file || pending.length === 0) return;
    reportPhase3Review(pending, "undone");
    // Revert every change still pending, highest offset first so the earlier
    // offsets stay valid. Changes already kept stay kept.
    let content = file.content;
    for (const change of pending) {
      const atOffset =
        content.slice(change.offset, change.offset + change.newText.length) === change.newText;
      const idx =
        change.newText === "" || atOffset ? change.offset : content.indexOf(change.newText);
      if (idx < 0) continue;
      content =
        content.substring(0, idx) +
        change.originalText +
        content.substring(idx + change.newText.length);
    }
    updateFileContent(file.uuid, content);
    activeFileRef.current = { ...file, content };
    pendingChangesRef.current = [];
    setPendingChanges([]);
    contentBeforeApply.current = "";
  }, [updateFileContent]);

  // A Phase 3 rewrite that is already in the text (landed by another tab, or
  // saved before a reload) but was never Kept/Undone gets its Keep/Undo
  // controls back, without touching the content.
  const handleRestorePending = (
    items: { originalText: string; newText: string; source: { runId: string; agentId: string } }[]
  ): number => {
    const file = activeFileRef.current;
    if (!file) return 0;
    const content = file.content;
    const restored: PendingChange[] = [];
    for (const it of items) {
      const idx = content.indexOf(it.newText);
      if (idx < 0) continue;
      const linesBefore = content.substring(0, idx).split("\n").length;
      const span = Math.max(1, it.newText.split("\n").length - (it.newText.endsWith("\n") ? 1 : 0));
      restored.push({
        id: crypto.randomUUID(),
        startLine: linesBefore,
        endLine: linesBefore + span - 1,
        originalText: it.originalText,
        newText: it.newText,
        offset: idx,
        source: it.source,
      });
    }
    if (restored.length > 0) {
      lastApplyMadeChanges.current = true;
      pendingChangesRef.current = [...pendingChangesRef.current, ...restored];
      setPendingChanges((prev) => [...prev, ...restored]);
    }
    return restored.length;
  };

  // --- Phase 1 loop ---
  // Start (or resume) Phase 1 at a decision point. Called with no argument by
  // the chat command ("/phase1") → from the heading.
  const startPhase1 = useCallback((from: number = 0) => {
    const idx = Math.max(0, Math.min(from, PHASE1_STEPS.length - 1));
    lastApplyMadeChanges.current = false;
    setPhase1({ active: true, stepIndex: idx, awaiting: false });
    chatRef.current?.runPhase1Step(PHASE1_STEPS[idx]);
  }, []);

  const startPhase2 = useCallback(() => {
    setPhase2Active(true);
    chatRef.current?.runPhase2Start();
  }, []);

  // Phase 3 kickoff: the main chat dispatches one sub-agent per bullet.
  const startPhase3 = useCallback(() => {
    chatRef.current?.runPhase3Start();
  }, []);

  // Phase 4 kickoff: the main chat does the final pass itself in one turn.
  const startPhase4 = useCallback(() => {
    chatRef.current?.runPhase4Start();
  }, []);

  // Phase 2 ended ("Phase 2 complete.") → roll straight into Phase 3.
  const handlePhase2Done = useCallback(() => {
    phase2Awaiting.current = false;
    setPhase2Active(false);
    startPhase3();
  }, [startPhase3]);

  // A Phase 2 turn landed a proposal as a pending change: wait for Keep/Undo.
  const handlePhase2StepResponded = useCallback(() => {
    if (lastApplyMadeChanges.current) {
      phase2Awaiting.current = true;
      phase2Undone.current = false;
    }
  }, []);

  // Keep/Undo resolved the Phase 2 item → that IS the answer; ask for the next.
  useEffect(() => {
    if (phase2Active && phase2Awaiting.current && pendingChanges.length === 0) {
      phase2Awaiting.current = false;
      chatRef.current?.runPhase2Next(phase2Undone.current ? "undo" : "keep");
    }
  }, [phase2Active, pendingChanges.length]);

  // Phase 3's rewrites landed (or there was nothing to reframe). Any failed
  // agent means Phase 3 did not finish: it is recorded as such (never as
  // complete) and Phase 4 does not start — "restart phase 3" or reopening the
  // editor runs it again.
  const handlePhase3Applied = useCallback(
    (changes: number, failed: number, total: number) => {
      if (changes > 0) {
        // Wait for Keep/Undo on the landed rewrites first.
        setPhase3Active({ failed, total });
      } else if (failed > 0) {
        chatRef.current?.notePhase3Incomplete(failed, total);
      } else {
        // Nothing to reframe: Phase 3 is done.
        chatRef.current?.notePhase3Done(); // asks "Start Phase 4?" — the user's yes starts it
      }
    },
    []
  );

  // Phase 3 ends once the last pending bullet is Kept or Undone → the thread
  // asks "Start Phase 4?", unless an agent failed (then it is recorded as not
  // finished instead).
  useEffect(() => {
    if (phase3Active && pendingChanges.length === 0) {
      const { failed, total } = phase3Active;
      setPhase3Active(null);
      if (failed > 0) {
        chatRef.current?.notePhase3Incomplete(failed, total);
      } else {
        chatRef.current?.notePhase3Done(); // asks "Start Phase 4?" — the user's yes starts it
      }
    }
  }, [phase3Active, pendingChanges.length]);

  const advancePhase1 = useCallback(() => {
    const cur = phase1Ref.current;
    if (!cur.active) return;
    const next = cur.stepIndex + 1;
    if (next < PHASE1_STEPS.length) {
      lastApplyMadeChanges.current = false;
      setPhase1({ active: true, stepIndex: next, awaiting: false });
      chatRef.current?.runPhase1Step(PHASE1_STEPS[next]);
    } else {
      // Phase 1 done → roll straight into Phase 2.
      setPhase1({ active: false, stepIndex: next, awaiting: false });
      startPhase2();
    }
  }, [startPhase2]);

  // After a step's proposal lands: wait for Keep/Undo if it made a change,
  // otherwise advance straight away (nothing to resolve).
  const handlePhase1StepResponded = useCallback(() => {
    if (lastApplyMadeChanges.current) {
      setPhase1((p) => ({ ...p, awaiting: true }));
    } else {
      advancePhase1();
    }
  }, [advancePhase1]);

  // When the pending change is resolved (Keep/Undo), advance to the next step.
  useEffect(() => {
    if (phase1.active && phase1.awaiting && pendingChanges.length === 0) {
      advancePhase1();
    }
  }, [pendingChanges.length, phase1.active, phase1.awaiting, advancePhase1]);

  // The run's position comes from the persisted chat history (its memory),
  // never from this page's state alone: reopening the editor must RESUME where
  // the run left off, not restart Phase 1 from the heading.
  const [historyInfo, setHistoryInfo] = useState<PhaseProgress | null>(null);
  const handleHistoryLoaded = useCallback(
    (p: PhaseProgress) => setHistoryInfo(p),
    []
  );

  // "+ New" stops the run (Dev's call): the loop goes inactive so no further
  // step fires. The resume's code and any pending Keep/Undo are left as is.
  const handleNewConversation = useCallback(() => {
    lastApplyMadeChanges.current = false;
    setPhase1({ active: false, stepIndex: 0, awaiting: false });
    setPhase2Active(false);
  }, []);

  useEffect(() => {
    if (phase1Started.current || !activeFile || !historyInfo) return;
    phase1Started.current = true;

    // "?phase1=1" is the JD page's one-shot "start now" intent. Consume it so a
    // reload or a restored tab can never re-trigger a start.
    const requested = searchParams.get("phase1") === "1";
    if (requested) router.replace(window.location.pathname, { scroll: false });

    const {
      lastPhase1Step,
      phase2Started,
      phase2Done,
      phase3Started,
      phase3Done,
      phase4Started,
    } = historyInfo;
    if (phase4Started) {
      // The final pass already ran (or is recorded): nothing to redo.
      return;
    }
    if (phase3Started) {
      // Phase 3 finished: the thread ends with "Start Phase 4?" — Phase 4 waits
      // for the user's yes. Phase 3 started but not finished: follow the run
      // recorded for the thread's last kickoff (it keeps going on the server;
      // this tab lands what it produced and what it still produces). It never
      // dispatches a second time.
      if (!phase3Done) chatRef.current?.resumePhase3Run();
      return;
    }
    if (phase2Started) {
      // Phase 2 under way: back into Phase 2 mode. Phase 2 finished but Phase 3
      // never started (closed right after): roll into Phase 3 as the loop would.
      if (!phase2Done) setPhase2Active(true);
      else startPhase3();
      return;
    }
    if (lastPhase1Step >= PHASE1_STEPS.length - 1) {
      // Phase 1 finished but Phase 2 never started (closed right after the
      // last step): roll into Phase 2 exactly as the loop would have.
      startPhase2();
      return;
    }
    if (lastPhase1Step >= 0) {
      // Mid-run: continue at the next decision point.
      startPhase1(lastPhase1Step + 1);
      return;
    }
    if (requested) startPhase1(0); // fresh run, explicitly requested
  }, [historyInfo, activeFile, searchParams, router, startPhase1, startPhase2]);

  const handleTextSelected = useCallback(
    (text: string) => {
      if (!activeFile?.content) return;
      const lines = activeFile.content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(text)) {
          setScrollToLine(i + 1);
          setTimeout(() => setScrollToLine(undefined), 100);
          return;
        }
      }
      const partial = text.slice(0, 20);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(partial)) {
          setScrollToLine(i + 1);
          setTimeout(() => setScrollToLine(undefined), 100);
          return;
        }
      }
    },
    [activeFile?.content]
  );

  useEffect(() => {
    if (saveVersion <= initialSaveVersion.current) return;
    pdfRef.current?.compile();
  }, [saveVersion]);

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-gray-500">
        Loading project...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 text-gray-500">
        <p>Resume not found</p>
        <Link href="/">
          <Button variant="outline" size="sm">
            <ArrowLeft size={16} />
            Back to Resumes
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#333] bg-[#1a1a1a] px-3 py-2">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1 text-gray-400 hover:text-white transition-colors"
          >
            <ArrowLeft size={18} />
          </Link>
          <h1 className="text-sm font-medium text-white">
            {project.title}
          </h1>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          {isSaving ? (
            <span className="flex items-center gap-1">
              <Loader2 size={12} className="animate-spin" />
              Saving...
            </span>
          ) : saveVersion > 0 ? (
            <span className="flex items-center gap-1 text-green-500">
              <Check size={12} />
              Saved
            </span>
          ) : null}
        </div>
      </div>

      {/* Main editor area */}
      <div ref={containerRef} className="flex flex-1 flex-col overflow-hidden">
        <div className="flex flex-1 overflow-hidden">
          {/* Code Editor */}
          <div
            className="flex flex-col overflow-hidden"
            style={{ width: `${editorWidthPct}%` }}
          >
            <div className="flex-1 overflow-hidden">
              {activeFile ? (
                <MonacoEditor
                  value={activeFile.content}
                  onChange={(val) =>
                    updateFileContent(activeFile.uuid, val)
                  }
                  editorRef={editorRef}
                  scrollToLine={scrollToLine}
                  pendingChanges={pendingChanges}
                  onKeepChange={handleKeepChange}
                  onUndoChange={handleUndoChange}
                  onKeepAll={handleKeepAll}
                  onUndoAll={handleUndoAll}
                />
              ) : (
                <div className="flex h-full items-center justify-center text-gray-500 text-sm">
                  Loading...
                </div>
              )}
            </div>
          </div>

          {/* Vertical resize handle */}
          <ResizeHandle
            direction="vertical"
            onResize={handleVerticalResize}
          />

          {/* PDF Preview */}
          <div
            className="flex-1 overflow-hidden"
            style={{ minWidth: 0 }}
          >
            <PdfPreview
              ref={pdfRef}
              projectId={projectId}
              onTextSelected={handleTextSelected}
            />
          </div>
        </div>

        {/* Horizontal resize handle — only show when chat is expanded */}
        {chatExpanded && (
          <ResizeHandle
            direction="horizontal"
            onResize={handleHorizontalResize}
          />
        )}

        {/* Chat Panel */}
        <div style={chatExpanded ? { height: `${chatHeightPx}px`, flexShrink: 0 } : { flexShrink: 0 }}>
          <ChatPanel
            ref={chatRef}
            projectId={projectId}
            onExpandedChange={setChatExpanded}
            onApplyCode={handleApplyCode}
            onApplyDiffs={handleApplyDiffs}
            onStartPhase1={startPhase1}
            onHistoryLoaded={handleHistoryLoaded}
            onNewConversation={handleNewConversation}
            onPhase1StepResponded={handlePhase1StepResponded}
            phase2Active={phase2Active}
            onStartPhase2={startPhase2}
            onPhase2Done={handlePhase2Done}
            onPhase2StepResponded={handlePhase2StepResponded}
            onStartPhase3={startPhase3}
            onPhase3Applied={handlePhase3Applied}
            onRestorePending={handleRestorePending}
            pendingChanges={
              phase2Active || phase1.active
                ? pendingChanges.map((c) => ({ originalText: c.originalText, newText: c.newText }))
                : undefined
            }
            onStartPhase4={startPhase4}
          />
        </div>
      </div>
    </div>
  );
}

function EditorPageInner({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = use(params);
  return (
    <ProjectProvider projectId={projectId}>
      <EditorContent projectId={projectId} />
    </ProjectProvider>
  );
}

export default function EditorPage(props: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-[#171717] text-gray-500">
          Loading editor...
        </div>
      }
    >
      <EditorPageInner params={props.params} />
    </Suspense>
  );
}
