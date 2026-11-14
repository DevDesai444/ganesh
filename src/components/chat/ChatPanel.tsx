"use client";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  Send,
  ChevronUp,
  ChevronDown,
  Bot,
  User,
  Loader2,
  Check,
  Copy,
  Plus,
  GitBranch,
  CheckCircle,
  XCircle,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { hasDiffBlocks, parseDiffs } from "@/lib/diff-parser";
import { parseSubAgentBlocks, hasSubAgentBlocks } from "@/lib/subagent-parser";
import { phase3DoneNote, phase3IncompleteNote } from "@/lib/phase3";
import { renderMarkdown } from "@/lib/markdown";
import { useProject } from "@/contexts/ProjectContext";

// How many Phase 2 items have been proposed in this thread: assistant replies
// after the latest "▶ Phase 2" marker that carry a "Present:" line (each item
// proposal has exactly one; the Step 1 gap map has none).
// Items proposed so far in this Phase 2 run: the highest "[N]." an assistant
// reply opened with (a revision of item N repeats "[N]." and is not a new
// item); replies from before items were numbered count one each.
function countPhase2Items(msgs: { role: string; content: string }[]): number {
  let start = -1;
  msgs.forEach((m, i) => {
    if (m.role === "user" && /^▶ Phase 2\b/.test((m.content || "").trim())) start = i;
  });
  let maxNumbered = 0;
  let unnumbered = 0;
  for (let i = start + 1; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.role !== "assistant") continue;
    const text = m.content || "";
    const numbered = text.match(/^\s*(?:\*\*)?\[(\d+)\]/m);
    if (numbered) maxNumbered = Math.max(maxNumbered, Number(numbered[1]));
    else if (/^\s*\**Present\**:/m.test(text)) unnumbered++;
  }
  return Math.max(maxNumbered, unnumbered);
}
import {
  derivePhaseProgress,
  type Phase1Step,
  type PhaseProgress,
} from "@/lib/phase1";
import type { Message, AIModel, SubAgentResult } from "@/types";

// A Phase 3 agent as the server reports it (src/lib/phase3-runs.ts).
type Phase3AgentRow = {
  id: string;
  position: number;
  name: string;
  status: "queued" | "running" | "completed" | "error";
  result: string | null;
  hunks: { name: string; hunks: { oldText: string; newText: string; newStart: number; anchorBefore?: string }[] }[] | null;
  input_tokens: number;
  output_tokens: number;
  review: "kept" | "undone" | null;
};
type Phase3AgentSpec = {
  name: string;
  task: string;
  context?: string;
  systemPrompt?: string;
  corpus?: string | string[];
};
// Per tab: the Phase 3 run this editor is following (its closing note goes
// through the server, recorded once for every tab) and the runs being polled.
let activePhase3Run: { runId: string; msgId: string } | null = null;
const phase3Tracking = new Set<string>();
// A Keep/Undo pressed while a turn was still running: its answer is sent once
// that turn ends, instead of being dropped by the in-flight guard.
let queuedPhase2Advance: "keep" | "undo" | null = null;
// The editor's pending proposals as of the latest render — read at send time, so a
// send queued behind a long turn (Keep/Undo pressed meanwhile) never carries a stale one.
let pendingForAgent: { originalText: string; newText: string }[] | undefined;


interface ChatPanelProps {
  projectId: string;
  onExpandedChange?: (expanded: boolean) => void;
  onApplyCode?: (code: string) => void;
  onApplyDiffs?: (
    diffs: { search: string; replace: string; hint?: number; anchorBefore?: string; source?: { runId: string; agentId: string } }[]
  ) => { applied: number; errors: string[] } | void;
  onStartPhase1?: () => void;
  onPhase1StepResponded?: () => void;
  phase2Active?: boolean;
  onStartPhase2?: () => void;
  onPhase2Done?: () => void;
  /** A Phase 2 turn finished (its proposal, if any, is now a pending change). */
  onPhase2StepResponded?: () => void;
  /** "/phase3" , "start phase 3" or "restart phase 3" typed in chat. */
  onStartPhase3?: () => void;
  /** Phase 3's rewrites have landed as pending changes (count may be 0). */
  onPhase3Applied?: (changes: number, failed: number, total: number) => void;
  /** A Phase 3 rewrite already in the text but never Kept/Undone: give it its controls back (returns how many). */
  onRestorePending?: (
    items: { originalText: string; newText: string; source: { runId: string; agentId: string } }[]
  ) => number;
  /** Proposals still pending (undecided) in the editor, so the agent never takes them for accepted text. */
  pendingChanges?: { originalText: string; newText: string }[];
  /** "/phase4" , "start phase 4" or "restart phase 4" typed in chat. */
  onStartPhase4?: () => void;
  /** Fired once the persisted conversation is loaded, with the run's position read from it. */
  onHistoryLoaded?: (progress: PhaseProgress) => void;
  /** "+ New" was clicked: the thread is gone and any Phase run must stop. */
  onNewConversation?: () => void;
}

export interface ChatPanelHandle {
  runPhase1Step: (step: Phase1Step) => void;
  notePhase1Done: () => void;
  runPhase2Start: () => void;
  /** Keep/Undo resolved the current Phase 2 item: tell the agent and ask for the next. */
  runPhase2Next: (kind: "keep" | "undo") => void;
  runPhase3Start: () => void;
  notePhase3Done: () => void;
  /** Phase 3 ended with failed agents: record that it did not finish (no Phase 4). */
  notePhase3Incomplete: (failed: number, total: number) => void;
  /** Reopened mid-Phase 3: follow (or start) the run for the thread's last kickoff — never a second dispatch. */
  resumePhase3Run: () => void;
  runPhase4Start: () => void;
}

const REASONING_OPTIONS = ["Low", "Medium", "High"];

type ContentPart =
  | { type: "text"; content: string }
  | { type: "code"; content: string; lang?: string }
  | { type: "diff"; search: string; replace: string };

function extractCodeBlocks(text: string): ContentPart[] {
  const parts: ContentPart[] = [];
  const regex = /```(\w*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", content: text.slice(lastIndex, match.index) });
    }
    parts.push({ type: "code", content: match[2], lang: match[1] || undefined });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ type: "text", content: text.slice(lastIndex) });
  }

  return parts.length > 0 ? parts : [{ type: "text", content: text }];
}

function extractDiffParts(text: string): ContentPart[] {
  const parts: ContentPart[] = [];
  let remaining = text;

  while (true) {
    const startMarker = "<<<SEARCH\n";
    const startIdx = remaining.indexOf(startMarker);

    if (startIdx === -1) {
      const trimmed = remaining.trim();
      if (trimmed) parts.push({ type: "text", content: trimmed });
      break;
    }

    if (startIdx > 0) {
      const before = remaining.substring(0, startIdx).trim();
      if (before) parts.push({ type: "text", content: before });
    }

    const separator = "\n===\n";
    const endMarker = "\n>>>REPLACE";

    const afterStart = startIdx + startMarker.length;
    const sepIdx = remaining.indexOf(separator, afterStart);
    if (sepIdx === -1) {
      parts.push({ type: "text", content: remaining.substring(startIdx) });
      break;
    }

    const afterSep = sepIdx + separator.length;
    const endIdx = remaining.indexOf(endMarker, afterSep);
    if (endIdx === -1) {
      parts.push({ type: "text", content: remaining.substring(startIdx) });
      break;
    }

    parts.push({
      type: "diff",
      search: remaining.substring(afterStart, sepIdx),
      replace: remaining.substring(afterSep, endIdx),
    });

    remaining = remaining.substring(endIdx + endMarker.length);
  }

  return parts;
}

function extractParts(text: string): ContentPart[] {
  if (hasDiffBlocks(text)) {
    return extractDiffParts(text);
  }
  return extractCodeBlocks(text);
}

function DiffBlock({ search, replace }: { search: string; replace: string }) {
  return (
    <div className="my-2 rounded border border-[#444] bg-[#1e1e1e] overflow-hidden text-xs font-mono">
      <div className="px-2 py-1 bg-[#252525] border-b border-[#444]">
        <span className="text-[10px] text-gray-500 uppercase font-sans">Change</span>
      </div>
      <div className="bg-[#2d1515] px-2 py-1 border-b border-[#333]">
        <pre className="whitespace-pre-wrap text-red-300/80 line-through">{search}</pre>
      </div>
      <div className="bg-[#152d15] px-2 py-1">
        <pre className="whitespace-pre-wrap text-green-300">{replace}</pre>
      </div>
    </div>
  );
}

function CodeBlock({ code, lang, onApply }: { code: string; lang?: string; onApply?: (code: string) => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-2 rounded border border-[#444] bg-[#1e1e1e] overflow-hidden">
      <div className="flex items-center justify-between px-2 py-1 bg-[#252525] border-b border-[#444]">
        <span className="text-[10px] text-gray-500 uppercase">{lang || "code"}</span>
        <div className="flex items-center gap-1">
          <button
            onClick={handleCopy}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-gray-400 hover:bg-[#333] hover:text-white transition-colors"
          >
            {copied ? <Check size={10} /> : <Copy size={10} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre className="px-2 py-1.5 text-xs text-gray-300 overflow-x-auto max-h-48 overflow-y-auto">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function SubAgentDisplay({
  msgId,
  agents,
  isRunning,
  onApplyDiffs,
  appliedAgents,
  onMarkApplied,
}: {
  msgId: string;
  agents: SubAgentResult[];
  isRunning: boolean;
  onApplyDiffs?: (
    diffs: { search: string; replace: string; hint?: number; anchorBefore?: string }[]
  ) => { applied: number; errors: string[] } | void;
  appliedAgents: Set<string>;
  onMarkApplied: (agentName: string) => void;
}) {
  const [expandedAgent, setExpandedAgent] = useState<string | null>(null);

  return (
    <div className="my-2 space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs text-gray-400 mb-1">
        <GitBranch size={12} />
        <span>
          {isRunning
            ? `Running ${agents.length} sub-agent${agents.length > 1 ? "s" : ""}...`
            : `${agents.length} sub-agent${agents.length > 1 ? "s" : ""} completed`}
        </span>
      </div>
      {agents.map((agent) => {
        const parts = agent.result ? extractParts(agent.result) : [];
        const diffs = parts.filter(
          (p): p is ContentPart & { type: "diff" } => p.type === "diff"
        );
        // Edits the agent made to its own copy of the resume file (exact
        // backend diff). Preferred over any SEARCH/REPLACE text in its reply.
        const hunks = (agent.fileChanges ?? []).flatMap((fc) => fc.hunks ?? []);
        const changeCount = hunks.length > 0 ? hunks.length : diffs.length;
        const hasDiffs = changeCount > 0;
        const isApplied = appliedAgents.has(`${msgId}:${agent.name}`);

        return (
          <div
            key={agent.name}
            className="rounded border border-[#444] bg-[#1e1e1e] overflow-hidden"
          >
            <button
              onClick={() =>
                setExpandedAgent(
                  expandedAgent === agent.name ? null : agent.name
                )
              }
              className="w-full flex items-center gap-2 px-2 py-1.5 text-xs hover:bg-[#2a2a2a] transition-colors"
            >
              {agent.status === "completed" ? (
                <CheckCircle size={12} className="text-green-400 shrink-0" />
              ) : agent.status === "error" ? (
                <XCircle size={12} className="text-red-400 shrink-0" />
              ) : (
                <Loader2 size={12} className="animate-spin text-gray-400 shrink-0" />
              )}
              <span className="font-medium text-gray-300">{agent.name}</span>
              {hasDiffs && (
                <span className="text-[10px] text-[#d4a574] shrink-0">
                  {changeCount} change{changeCount > 1 ? "s" : ""}
                </span>
              )}
              <span className="text-gray-500 truncate flex-1 text-left">
                {agent.result
                  ? agent.result.substring(0, 60) +
                    (agent.result.length > 60 ? "..." : "")
                  : "Running..."}
              </span>
              <ChevronRight
                size={12}
                className={`text-gray-500 transition-transform shrink-0 ${
                  expandedAgent === agent.name ? "rotate-90" : ""
                }`}
              />
            </button>
            {expandedAgent === agent.name && agent.result && (
              <div className="px-2 py-2 border-t border-[#333] text-xs text-gray-300 max-h-64 overflow-y-auto">
                {parts.map((part, i) =>
                  part.type === "diff" ? (
                    <DiffBlock key={i} search={part.search} replace={part.replace} />
                  ) : part.type === "code" ? (
                    <CodeBlock key={i} code={part.content} lang={part.lang} />
                  ) : (
                    <div key={i} className="markdown-content">{renderMarkdown(part.content)}</div>
                  )
                )}
                {hasDiffs && onApplyDiffs && (
                  <button
                    onClick={() => {
                      if (isApplied) return;
                      onApplyDiffs(
                        hunks.length > 0
                          ? hunks.map((h) => ({
                              search: h.oldText,
                              replace: h.newText,
                              hint: h.newStart, anchorBefore: h.anchorBefore,
                            }))
                          : diffs.map((d) => ({
                              search: d.search,
                              replace: d.replace,
                            }))
                      );
                      onMarkApplied(agent.name);
                    }}
                    disabled={isApplied}
                    className="mt-2 flex items-center gap-1 rounded px-3 py-1.5 text-xs bg-[#d4a574] text-[#171717] font-medium hover:bg-[#e0b989] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isApplied ? <Check size={12} /> : null}
                    {isApplied
                      ? "Applied"
                      : `Apply ${changeCount} Change${changeCount > 1 ? "s" : ""}`}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MessageContent({
  content,
  applied,
  onApply,
  onApplyDiffs,
}: {
  content: string;
  applied: boolean;
  onApply?: (code: string) => void;
  onApplyDiffs?: (
    diffs: { search: string; replace: string; hint?: number; anchorBefore?: string }[]
  ) => { applied: number; errors: string[] } | void;
}) {
  const parts = extractParts(content);

  return (
    <div>
      {parts.map((part, i) =>
        part.type === "code" ? (
          <CodeBlock key={i} code={part.content} lang={part.lang} onApply={onApply} />
        ) : part.type === "diff" ? (
          <DiffBlock key={i} search={part.search} replace={part.replace} />
        ) : (
          <div key={i} className="markdown-content">
            {renderMarkdown(part.content)}
          </div>
        )
      )}
    </div>
  );
}

export const ChatPanel = forwardRef<ChatPanelHandle, ChatPanelProps>(function ChatPanel(
  {
    projectId,
    onExpandedChange,
    onApplyCode,
    onApplyDiffs,
    onStartPhase1,
    onPhase1StepResponded,
    phase2Active,
    onStartPhase2,
    onPhase2Done,
    onPhase2StepResponded,
    onHistoryLoaded,
    onNewConversation,
    onStartPhase3,
    onPhase3Applied,
    onRestorePending,
    pendingChanges,
    onStartPhase4,
  }: ChatPanelProps,
  ref
) {
  // Live editor content, read at send time. The agent must see exactly what the
  // editor has — not the debounced Storage copy — or its SEARCH text won't match
  // and the proposal silently fails to land.
  const { files: liveFiles } = useProject();
  const liveFilesRef = useRef(liveFiles);
  liveFilesRef.current = liveFiles;
  pendingForAgent = pendingChanges;
  const liveFileContents = useCallback(
    () =>
      Object.fromEntries(liveFilesRef.current.map((f) => [f.path, f.content])),
    []
  );

  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  // Synchronous mirror of isLoading, so the Phase 1 loop can chain the next
  // send right after one finishes (the state flag updates a tick too late).
  const isLoadingRef = useRef(false);
  // The in-flight chat request, so "+ New" can abort it (stop the run).
  const abortRef = useRef<AbortController | null>(null);
  const [isExpanded, setIsExpanded] = useState(true);
  const [models, setModels] = useState<AIModel[]>([]);
  const [selectedModel, setSelectedModel] = useState("claude-opus-4-6");
  const [reasoning, setReasoning] = useState("Medium");
  const [conversationId, setConversationId] = useState<string | null>(null);
  // Synchronous mirror of conversationId. The Phase loop chains the next step
  // from the previous one's completion, before React has re-rendered with the
  // id the server just returned; reading the state there sent `null`, which
  // made the server open a NEW conversation and split one run's memory across
  // several threads. The ref is always current.
  const conversationIdRef = useRef<string | null>(null);
  const onHistoryLoadedRef = useRef(onHistoryLoaded);
  onHistoryLoadedRef.current = onHistoryLoaded;
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [appliedMsgIds, setAppliedMsgIds] = useState<Set<string>>(new Set());
  const [subAgentResults, setSubAgentResults] = useState<
    Record<string, { agents: SubAgentResult[]; isRunning: boolean }>
  >({});
  const [appliedSubAgents, setAppliedSubAgents] = useState<Set<string>>(
    new Set()
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/inference/models")
      .then((r) => r.json())
      .then((data) => {
        if (data.models?.length) {
          setModels(data.models);
          setSelectedModel(data.models[0].id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    activePhase3Run = null;
    queuedPhase2Advance = null;
    fetch(`/api/llm/conversations?projectUuid=${projectId}`)
      .then((r) => r.json())
      .then((data) => {
        const msgs: Message[] = data.conversationId ? data.messages || [] : [];
        if (data.conversationId) {
          // Ref first: a step sent right after load must carry this id so it
          // lands in THIS conversation, never a freshly created one.
          conversationIdRef.current = data.conversationId;
          setConversationId(data.conversationId);
          setMessages(msgs);
        }
        // The run's position, read from the persisted history (its memory).
        onHistoryLoadedRef.current?.(derivePhaseProgress(msgs));
      })
      .catch(() => onHistoryLoadedRef.current?.(derivePhaseProgress([])))
      .finally(() => setHistoryLoaded(true));
  }, [projectId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Phase 3: the main chat dispatched one agent per bullet. Run them 4 at a
  // time (each is a claude process), land every rewrite at once as per-bullet
  // Keep/Undo, and record the results in the thread as memory.
  // --- Phase 3 runs live on the server (src/lib/phase3-runs.ts) ---
  // The kickoff reply's agents are handed over once; the server runs them 4 at
  // a time and persists every agent's result. Any tab — this one, a reload, a
  // second window — just follows the run: it lands finished rewrites in the
  // editor as Keep/Undo and never starts a second run for the same kickoff.
  const reconcilePhase3Agent = useCallback(
    (runId: string, agent: Phase3AgentRow): number => {
      const hunks = (agent.hunks ?? []).flatMap((fc) =>
        (fc.hunks ?? []).map((h) => ({ file: fc.name, ...h }))
      );
      if (hunks.length === 0) return 0;
      const files = liveFileContents();
      const source = { runId, agentId: agent.id };
      const toApply: { search: string; replace: string; hint?: number; anchorBefore?: string; source: typeof source }[] = [];
      const toRestore: { originalText: string; newText: string; source: typeof source }[] = [];
      for (const h of hunks) {
        const content = files[h.file] ?? "";
        if (h.oldText ? content.includes(h.oldText) : !content.includes(h.newText)) {
          // Not in this editor yet: land it as a pending change.
          toApply.push({ search: h.oldText, replace: h.newText, hint: h.newStart, anchorBefore: h.anchorBefore, source });
        } else if (h.newText && content.includes(h.newText) && !agent.review) {
          // Already in the text (landed by another tab, or saved before a
          // reload) but never Kept/Undone: give it its Keep/Undo controls back.
          toRestore.push({ originalText: h.oldText, newText: h.newText, source });
        }
        // Otherwise it was reviewed already, or the user has since edited that text.
      }
      let n = 0;
      if (toApply.length > 0 && onApplyDiffs) n += onApplyDiffs(toApply)?.applied ?? toApply.length;
      if (toRestore.length > 0 && onRestorePending) n += onRestorePending(toRestore);
      return n;
    },
    [liveFileContents, onApplyDiffs, onRestorePending]
  );

  const trackPhase3Run = useCallback(
    async (runId: string, msgId: string) => {
      if (phase3Tracking.has(runId)) return;
      phase3Tracking.add(runId);
      activePhase3Run = { runId, msgId };
      const reconciled = new Set<string>();
      let landed = 0;
      try {
        for (;;) {
          const res = await fetch("/api/llm/phase3", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ op: "get", runId }),
          });
          const data = await res.json();
          if (!res.ok || !data.run) throw new Error(data.error || `HTTP ${res.status}`);
          const run = data.run as { status: string };
          const agents = data.agents as Phase3AgentRow[];

          // The cards show every agent's current state.
          setSubAgentResults((prev) => ({
            ...prev,
            [msgId]: {
              agents: agents.map((a) => ({
                name: a.name,
                status: a.status === "error" ? ("error" as const) : ("completed" as const),
                result: a.status === "completed" || a.status === "error" ? a.result || "" : "",
                inputTokens: a.input_tokens,
                outputTokens: a.output_tokens,
                fileChanges: a.hunks ?? undefined,
              })),
              isRunning: run.status !== "done",
            },
          }));

          // Land what finished since the last poll.
          for (const a of agents) {
            if (reconciled.has(a.id) || (a.status !== "completed" && a.status !== "error")) continue;
            reconciled.add(a.id);
            landed += reconcilePhase3Agent(runId, a);
            setAppliedSubAgents((prev) => new Set(prev).add(`${msgId}:${a.name}`));
          }

          if (run.status === "done" && reconciled.size >= agents.length) {
            const failed = agents.filter((a) => a.status === "error").length;
            onPhase3Applied?.(landed, failed, agents.length);
            break;
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
      } catch (err) {
        const reason =
          (err as { message?: string } | null)?.message || "Lost contact with the Phase 3 run";
        setSubAgentResults((prev) => {
          const cur = prev[msgId];
          return {
            ...prev,
            [msgId]: {
              agents: [
                ...(cur?.agents ?? []),
                {
                  name: "phase-3-run",
                  status: "error" as const,
                  result: `${reason} — reopen the editor to pick the run back up.`,
                  inputTokens: 0,
                  outputTokens: 0,
                },
              ],
              isRunning: false,
            },
          };
        });
      } finally {
        phase3Tracking.delete(runId);
      }
    },
    [reconcilePhase3Agent, onPhase3Applied]
  );

  const startPhase3Run = useCallback(
    async (kickoffMessageId: string, agents: Phase3AgentSpec[]) => {
      const convId = conversationIdRef.current;
      if (!convId) return;
      try {
        const res = await fetch("/api/llm/phase3", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            op: "start",
            conversationId: convId,
            kickoffMessageId,
            projectUuid: projectId,
            model: selectedModel,
            agents,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.run) throw new Error(data.error || `HTTP ${res.status}`);
        void trackPhase3Run(data.run.id as string, kickoffMessageId);
      } catch (err) {
        const reason =
          (err as { message?: string } | null)?.message || "Could not start the Phase 3 run";
        setSubAgentResults((prev) => ({
          ...prev,
          [kickoffMessageId]: {
            agents: agents.map((a) => ({
              name: a.name,
              status: "error" as const,
              result: reason,
              inputTokens: 0,
              outputTokens: 0,
            })),
            isRunning: false,
          },
        }));
      }
    },
    [projectId, selectedModel, trackPhase3Run]
  );

  // Keep / Undo on the pending item IS the user's answer: pass it on and ask
  // for the next item, numbered mechanically. Pressed while a turn is still
  // running (the agent revising that very item), it waits for the turn to end
  // instead of being dropped by the in-flight guard.
  const advancePhase2 = (kind: "keep" | "undo") => {
    if (isLoadingRef.current) {
      queuedPhase2Advance = kind;
      return;
    }
    const n = countPhase2Items(messagesRef.current);
    const text =
      kind === "keep"
        ? `Approved [${n}] — propose item [${n + 1}].`
        : `No to [${n}] — the change was already undone in the editor; do not propose that placement again. Propose item [${n + 1}].`;
    void sendMessage({ text, phase2: true, phase2Item: n + 1 });
  };

  const sendMessage = useCallback(async (opts?: { text?: string; phase1Step?: Phase1Step; phase2?: boolean; phase2Item?: number; phase3?: boolean; phase4?: boolean }) => {
    const programmatic = opts?.text !== undefined;
    const text = (opts?.text ?? input).trim();
    if (!text || isLoadingRef.current) return;

    // The thread just asked "Start Phase 4?" (end of Phase 3): an affirmative
    // reply to it is the go-ahead. Anything else is a normal message, and
    // "start phase 4" / "/phase4" work at any time.
    if (!programmatic) {
      const last = messagesRef.current[messagesRef.current.length - 1];
      if (
        last?.role === "assistant" &&
        /phase 3 complete/i.test(last.content) &&
        /^(yes|yeah|yep|yup|ok|okay|sure|go( ahead)?|start|proceed|do it|begin)\b/i.test(text)
      ) {
        setInput("");
        onStartPhase4?.();
        return;
      }
    }

    // Chat commands: start / restart a phase (typed only, not programmatic steps).
    if (!programmatic && (/^\/phase1\b/i.test(text) || /^(re-?start|re-?run|start) phase 1\b/i.test(text))) {
      setInput("");
      onStartPhase1?.();
      return;
    }
    if (!programmatic && (/^\/phase2\b/i.test(text) || /^(re-?start|re-?run|start) phase 2\b/i.test(text))) {
      setInput("");
      onStartPhase2?.();
      return;
    }
    if (!programmatic && (/^\/phase3\b/i.test(text) || /^(re-?start|re-?run|start) phase 3\b/i.test(text))) {
      setInput("");
      onStartPhase3?.();
      return;
    }
    if (!programmatic && (/^\/phase4\b/i.test(text) || /^(re-?start|re-?run|start) phase 4\b/i.test(text))) {
      setInput("");
      onStartPhase4?.();
      return;
    }

    const phase1Step = opts?.phase1Step;
    const isPhase3Turn = opts?.phase3 === true;
    const isPhase4Turn = opts?.phase4 === true;
    // A turn tagged for another phase is never a Phase 2 turn. The Phase 3
    // kickoff is sent from inside the Phase 2 turn that just ended, before the
    // editor has re-rendered its Phase 2 flag to false — without this it would
    // carry the Phase 2 block and item counter into the Phase 3 prompt.
    const inPhase2 =
      !phase1Step && !isPhase3Turn && !isPhase4Turn &&
      (phase2Active === true || opts?.phase2 === true);

    const userMsg: Message = {
      id: crypto.randomUUID(),
      conversationId: conversationId || "",
      role: "user",
      content: text,
      model: null,
      createdAt: new Date().toISOString(),
      diffs: null,
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!programmatic) setInput("");
    setIsLoading(true);
    isLoadingRef.current = true;
    let stepOk = false;
    // Phase hand-offs detected in this turn. They run in `finally`, after the
    // in-flight guard is cleared: each one sends the next phase's kickoff
    // through sendMessage, which the guard would otherwise drop silently.
    let phase2Finished = false;
    let phase3NothingToDispatch = false;

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/llm/chat", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: text,
          previousResponseId: null,
          conversationId: conversationIdRef.current,
          projectUuid: projectId,
          model: selectedModel,
          fileContents: liveFileContents(),
          phase1Step,
          phase2: inPhase2,
          // Mechanical item numbering: items proposed so far + 1.
          phase2Item: inPhase2
            ? (opts?.phase2Item ?? countPhase2Items(messagesRef.current) + 1)
            : undefined,
          phase3: isPhase3Turn,
          phase4: isPhase4Turn,
          // Undecided proposals in the editor: the agent must not read them as accepted.
          pendingChanges: pendingForAgent && pendingForAgent.length > 0 ? pendingForAgent : undefined,
        }),
      });
      const data = await res.json();
      // The server discarded this reply (its thread was deleted by "+ New"
      // while the agent ran): nothing to show, nothing to apply.
      if (data.status === "discarded") return;
      if (data.conversationId) {
        conversationIdRef.current = data.conversationId;
        setConversationId(data.conversationId);
      }

      // A failed agent call (usage limit, CLI error, server error) comes back
      // as { error }: show the real reason, and don't count the step as done.
      const callFailed = !res.ok || !!data.error || !data.response;
      const responseText =
        data.response?.text ||
        (data.error
          ? `The agent call failed: ${data.error}`
          : "I couldn't process that request.");
      const msgId = data.requestId || crypto.randomUUID();

      const assistantMsg: Message = {
        id: msgId,
        conversationId: data.conversationId || "",
        role: "assistant",
        content: responseText,
        model: selectedModel,
        createdAt: new Date().toISOString(),
        diffs: data.response?.diffs || null,
        agentMeta: data.agentMeta ?? null,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      // Auto-apply proposed diffs to the editor as pending changes, so the
      // change shows in the code immediately with inline Keep/Undo — no "Apply"
      // step in the chat.
      // Changes come from the backend's exact diff of the resume file the agent
      // edited in place (position-hinted, never a guess). Only if the agent
      // edited nothing do we fall back to parsing SEARCH/REPLACE text out of
      // the reply (legacy).
      const fileChanges = (data.response?.fileChanges ?? []) as {
        hunks: { oldText: string; newText: string; newStart: number; anchorBefore?: string }[];
      }[];
      const hunks = fileChanges.flatMap((fc) => fc.hunks ?? []);
      if (hunks.length > 0 && onApplyDiffs) {
        onApplyDiffs(
          hunks.map((h) => ({
            search: h.oldText,
            replace: h.newText,
            hint: h.newStart, anchorBefore: h.anchorBefore,
          }))
        );
      } else if (hasDiffBlocks(responseText) && onApplyDiffs) {
        const diffs = parseDiffs(responseText);
        if (diffs.length > 0) {
          onApplyDiffs(
            diffs.map((d) => ({ search: d.search, replace: d.replace }))
          );
        }
      }

      stepOk = !callFailed;

      // The agent reports Phase 2 is finished → hand off to Phase 3 (in `finally`).
      if (inPhase2 && /phase 2 complete/i.test(responseText)) {
        phase2Finished = true;
      }

      if (hasSubAgentBlocks(responseText)) {
        const { agents } = parseSubAgentBlocks(responseText);
        if (agents.length > 0) {
          const placeholders: SubAgentResult[] = agents.map((a) => ({
            name: a.name,
            status: "completed" as const,
            result: "",
            inputTokens: 0,
            outputTokens: 0,
          }));
          setSubAgentResults((prev) => ({
            ...prev,
            [msgId]: { agents: placeholders, isRunning: true },
          }));

          const agentPayload = agents.map((a) => ({
            name: a.name,
            task: a.task,
            context: a.context,
            systemPrompt: a.systemPrompt,
            corpus: a.corpus,
          }));

          if (isPhase3Turn) {
            // Phase 3: one agent per bullet, run 4 at a time on the server;
            // rewrites land as per-bullet Keep/Undo as each batch returns.
            void startPhase3Run(msgId, agentPayload);
          } else {
            fetch("/api/llm/subagent", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                agents: agentPayload,
                model: selectedModel,
                projectUuid: projectId,
                fileContents: liveFileContents(),
              }),
            })
              .then((r) => r.json())
              .then((result) => {
                setSubAgentResults((prev) => ({
                  ...prev,
                  [msgId]: {
                    agents: result.agents || [],
                    isRunning: false,
                  },
                }));
              })
              .catch(() => {
                setSubAgentResults((prev) => ({
                  ...prev,
                  [msgId]: {
                    agents: agents.map((a) => ({
                      name: a.name,
                      status: "error" as const,
                      result: "Failed to run sub-agent",
                      inputTokens: 0,
                      outputTokens: 0,
                    })),
                    isRunning: false,
                  },
                }));
              });
          }
        }
      } else if (isPhase3Turn && !callFailed) {
        // The main chat dispatched nothing (no bullets to reframe): Phase 3 is
        // done → hand off to Phase 4 (in `finally`). A failed kickoff is not
        // "nothing to dispatch".
        phase3NothingToDispatch = true;
      }
    } catch (err) {
      // Aborted by "+ New": the run was stopped on purpose — show nothing.
      if ((err as { name?: string } | null)?.name === "AbortError") return;
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        conversationId: conversationId || "",
        role: "assistant",
        content: "Sorry, there was an error processing your request.",
        model: null,
        createdAt: new Date().toISOString(),
        diffs: null,
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
      isLoadingRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
      // Every phase advance happens here, after the loading flag is cleared, so
      // the next send isn't blocked by the in-flight guard.
      if (phase1Step && stepOk) onPhase1StepResponded?.();
      if (inPhase2 && stepOk) onPhase2StepResponded?.();
      // Phase 2 → 3: after the step handler above, so the editor leaves Phase 2
      // mode with nothing left armed, then sends the Phase 3 kickoff.
      if (phase2Finished) onPhase2Done?.();
      // Phase 3 → 4 when there was nothing to reframe.
      if (phase3NothingToDispatch) onPhase3Applied?.(0, 0, 0);
      // A Keep/Undo pressed while this turn ran: answer it now that the guard
      // is clear — after the reply has rendered, so the item count includes it.
      if (queuedPhase2Advance) {
        const kind = queuedPhase2Advance;
        queuedPhase2Advance = null;
        setTimeout(() => advancePhase2(kind), 0);
      }
    }
  }, [input, conversationId, projectId, selectedModel, liveFileContents, onApplyDiffs, onStartPhase1, onPhase1StepResponded, phase2Active, onStartPhase2, onPhase2Done, onPhase2StepResponded, onStartPhase3, onPhase3Applied, startPhase3Run, onStartPhase4]);

  // Show a system note in this tab.
  const showNote = (content: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        conversationId: conversationIdRef.current || "",
        role: "assistant",
        content,
        model: null,
        createdAt: new Date().toISOString(),
        diffs: null,
      },
    ]);
  };

  // Record a system note in the thread (memory + resume-on-reopen) and show it.
  const recordNote = (content: string) => {
    const convId = conversationIdRef.current;
    if (convId) {
      fetch("/api/llm/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: convId, role: "assistant", content }),
      }).catch(() => {});
    }
    showNote(content);
  };

  // How Phase 3 ended is recorded by the server once, whichever tab gets there
  // first; every tab shows the same note.
  const recordPhase3Completion = async (kind: "done" | "incomplete", failed: number, total: number) => {
    const run = activePhase3Run;
    if (run) {
      try {
        const res = await fetch("/api/llm/phase3", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op: "complete", runId: run.runId, kind, failed, total }),
        });
        const data = await res.json();
        if (res.ok && typeof data.content === "string") {
          showNote(data.content);
          return;
        }
      } catch {
        /* fall back to a locally recorded note */
      }
    }
    recordNote(kind === "done" ? phase3DoneNote() : phase3IncompleteNote(failed, total));
  };

  useImperativeHandle(
    ref,
    () => ({
      runPhase1Step: (step: Phase1Step) => {
        sendMessage({ text: `▶ Phase 1 · ${step.label}`, phase1Step: step });
      },
      runPhase2Start: () => {
        sendMessage({
          text: "▶ Phase 2 · keyword & key-signal injection",
          phase2: true,
        });
      },
      runPhase2Next: (kind) => {
        advancePhase2(kind);
      },
      runPhase3Start: () => {
        sendMessage({ text: "▶ Phase 3 · natural framing", phase3: true });
      },
      runPhase4Start: () => {
        sendMessage({
          text: "▶ Phase 4 · spelling, British English, Technical Skills",
          phase4: true,
        });
      },
      notePhase3Done: () => {
        void recordPhase3Completion("done", 0, 0);
      },
      notePhase3Incomplete: (failed, total) => {
        void recordPhase3Completion("incomplete", failed, total);
      },
      resumePhase3Run: () => {
        // Reopened with a Phase 3 that never finished: follow (or start) the
        // run for the thread's last kickoff — never a second dispatch.
        const msgs = messagesRef.current;
        let markerIdx = -1;
        for (let i = msgs.length - 1; i >= 0; i--) {
          if (msgs[i].role === "user" && /^▶ Phase 3 ·/.test(msgs[i].content.trim())) {
            markerIdx = i;
            break;
          }
        }
        if (markerIdx < 0) return;
        const kickoff = msgs
          .slice(markerIdx + 1)
          .find((m) => m.role === "assistant" && hasSubAgentBlocks(m.content));
        if (!kickoff) return;
        const { agents } = parseSubAgentBlocks(kickoff.content);
        if (agents.length === 0) return;
        void startPhase3Run(
          kickoff.id,
          agents.map((a) => ({
            name: a.name,
            task: a.task,
            context: a.context,
            systemPrompt: a.systemPrompt,
            corpus: a.corpus,
          }))
        );
      },
      notePhase1Done: () => {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            conversationId: conversationId || "",
            role: "assistant",
            content:
              "✅ Phase 1 complete — all decision points proposed. Review the resume, then we can move to Phase 2.",
            model: null,
            createdAt: new Date().toISOString(),
            diffs: null,
          },
        ]);
      },
    }),
    [sendMessage, conversationId, startPhase3Run]
  );

  return (
    <div className="flex flex-col h-full border-t border-[#333] bg-[#1a1a1a]">
      <button
        onClick={() => {
          const next = !isExpanded;
          setIsExpanded(next);
          onExpandedChange?.(next);
        }}
        className="flex items-center justify-between px-3 py-2 text-xs font-medium text-gray-400 hover:text-white transition-colors"
      >
        <div className="flex items-center gap-2">
          <Bot size={14} />
          <span>AI Chat</span>
        </div>
        <div className="flex items-center gap-2">
          {isExpanded && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                // Stop the run: abort the in-flight step and halt the loop.
                abortRef.current?.abort();
                abortRef.current = null;
                onNewConversation?.();
                setMessages([]);
                setAppliedMsgIds(new Set());
                setSubAgentResults({});
                activePhase3Run = null;
                queuedPhase2Advance = null;
                setAppliedSubAgents(new Set());
                fetch("/api/llm/conversations", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ projectUuid: projectId, reset: true }),
                })
                  .then((r) => r.json())
                  .then((data) => {
                    conversationIdRef.current = data.conversationId;
                    setConversationId(data.conversationId);
                  })
                  .catch(() => {
                    conversationIdRef.current = null;
                    setConversationId(null);
                  });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.stopPropagation();
                  // Stop the run: abort the in-flight step and halt the loop.
                  abortRef.current?.abort();
                  abortRef.current = null;
                  onNewConversation?.();
                  setMessages([]);
                  setAppliedMsgIds(new Set());
                  setSubAgentResults({});
                  activePhase3Run = null;
                  queuedPhase2Advance = null;
                  setAppliedSubAgents(new Set());
                  fetch("/api/llm/conversations", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ projectUuid: projectId, reset: true }),
                  })
                    .then((r) => r.json())
                    .then((data) => {
                    conversationIdRef.current = data.conversationId;
                    setConversationId(data.conversationId);
                  })
                    .catch(() => {
                    conversationIdRef.current = null;
                    setConversationId(null);
                  });
                }
              }}
              className="flex items-center gap-1 text-[10px] text-gray-500 hover:text-white cursor-pointer"
              title="New Chat"
            >
              <Plus size={12} />
              New
            </span>
          )}
          {isExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </div>
      </button>

      {isExpanded && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-3 py-2 space-y-3"
          >
            {messages.length === 0 && historyLoaded && (
              <div className="flex flex-col items-center justify-center py-8 text-gray-500">
                <Bot size={32} className="mb-2 text-gray-600" />
                <p className="text-sm">Welcome to Ganesh!</p>
                <p className="text-xs">
                  Ask me to help with your LaTeX documents.
                </p>
              </div>
            )}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#d4a574] text-[10px] font-bold text-[#171717]">
                    G
                  </div>
                )}
                <div
                  className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                    msg.role === "user"
                      ? "bg-[#333] text-white"
                      : "bg-[#252525] text-gray-200"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <>
                      <MessageContent
                        content={
                          hasSubAgentBlocks(msg.content)
                            ? parseSubAgentBlocks(msg.content).preamble
                            : msg.content
                        }
                        applied={appliedMsgIds.has(msg.id)}
                        onApply={onApplyCode}
                        onApplyDiffs={(diffs) => {
                          onApplyDiffs?.(diffs);
                          setAppliedMsgIds((prev) => new Set([...prev, msg.id]));
                        }}
                      />
                      {subAgentResults[msg.id] && (
                        <SubAgentDisplay
                          msgId={msg.id}
                          agents={subAgentResults[msg.id].agents}
                          isRunning={subAgentResults[msg.id].isRunning}
                          onApplyDiffs={onApplyDiffs}
                          appliedAgents={appliedSubAgents}
                          onMarkApplied={(agentName) =>
                            setAppliedSubAgents(
                              (prev) => new Set([...prev, `${msg.id}:${agentName}`])
                            )
                          }
                        />
                      )}
                    </>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  )}
                </div>
                {msg.role === "user" && (
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#444] text-[10px] text-white">
                    <User size={12} />
                  </div>
                )}
              </div>
            ))}
            {isLoading && (
              <div className="flex items-center gap-2 text-gray-500">
                <Loader2 size={14} className="animate-spin" />
                <span className="text-xs">Thinking...</span>
              </div>
            )}
          </div>

          <div className="border-t border-[#333] px-3 py-2">
            <div className="flex items-center gap-2 mb-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-400 hover:bg-[#2a2a2a] hover:text-white transition-colors">
                    Model: {selectedModel}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {models.map((m) => (
                    <DropdownMenuItem
                      key={m.id}
                      onClick={() => setSelectedModel(m.id)}
                    >
                      {m.name || m.id}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-400 hover:bg-[#2a2a2a] hover:text-white transition-colors">
                    Thinking: {reasoning}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {REASONING_OPTIONS.map((opt) => (
                    <DropdownMenuItem
                      key={opt}
                      onClick={() => setReasoning(opt)}
                    >
                      {opt}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="flex items-center gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && !e.shiftKey && sendMessage()
                }
                placeholder="Ask about your LaTeX document..."
                className="flex-1 rounded-lg border border-[#444] bg-[#1e1e1e] px-3 py-2 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:ring-1 focus:ring-[#d4a574]"
              />
              <Button
                size="sm"
                onClick={() => sendMessage()}
                disabled={!input.trim() || isLoading}
                className="h-9 w-9 p-0"
              >
                <Send size={16} />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
