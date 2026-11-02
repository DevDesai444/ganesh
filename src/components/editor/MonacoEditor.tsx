"use client";

import { useRef, useCallback, useEffect } from "react";
import Editor, { type OnMount, type BeforeMount } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import type { PendingChange } from "@/lib/diff-parser";
type Monaco = typeof import("monaco-editor");

interface MonacoEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: string;
  fontSize?: number;
  scrollToLine?: number;
  editorRef?: React.MutableRefObject<editor.IStandaloneCodeEditor | null>;
  pendingChanges?: PendingChange[];
  onKeepChange?: (id: string) => void;
  onUndoChange?: (id: string) => void;
  onKeepAll?: () => void;
  onUndoAll?: () => void;
}

export function MonacoEditor({
  value,
  onChange,
  language = "latex",
  fontSize = 14,
  scrollToLine,
  editorRef: externalEditorRef,
  pendingChanges,
  onKeepChange,
  onUndoChange,
  onKeepAll,
  onUndoAll,
}: MonacoEditorProps) {
  const internalEditorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationIds = useRef<string[]>([]);
  const viewZoneIds = useRef<string[]>([]);
  const onKeepRef = useRef(onKeepChange);
  const onUndoRef = useRef(onUndoChange);
  const mouseDisposableRef = useRef<{ dispose: () => void } | null>(null);

  useEffect(() => {
    onKeepRef.current = onKeepChange;
  }, [onKeepChange]);
  useEffect(() => {
    onUndoRef.current = onUndoChange;
  }, [onUndoChange]);

  const handleBeforeMount: BeforeMount = useCallback((monaco) => {
    monacoRef.current = monaco;

    monaco.languages.register({ id: "latex" });

    monaco.languages.setMonarchTokensProvider("latex", {
      tokenizer: {
        root: [
          [/%.*$/, "comment"],
          [
            /\\(?:begin|end)\b/,
            { token: "keyword", next: "@environment" },
          ],
          [
            /\\(?:documentclass|usepackage|newcommand|renewcommand|def|let|input|include|bibliography|bibliographystyle)\b/,
            "keyword",
          ],
          [
            /\\(?:section|subsection|subsubsection|paragraph|chapter|part|title|author|date|maketitle)\b/,
            "keyword",
          ],
          [
            /\\(?:textbf|textit|texttt|emph|underline|mbox|hbox|vbox|fbox)\b/,
            "keyword",
          ],
          [
            /\\(?:item|label|ref|cite|footnote|caption)\b/,
            "keyword",
          ],
          [
            /\\(?:vspace|hspace|vfill|hfill|quad|qquad|noindent|centering|raggedright|raggedleft)\b/,
            "keyword",
          ],
          [/\\(?:color|definecolor|href|url)\b/, "keyword"],
          [/\$\$/, "mathDelimiter"],
          [/\$/, "mathDelimiter"],
          [/\\[\(\)\[\]]/, "mathDelimiter"],
          [/\\[a-zA-Z@]+/, "command"],
          [/\\[^a-zA-Z]/, "command"],
          [/[{}]/, "delimiter.curly"],
          [/[\[\]]/, "delimiter.square"],
          [/&/, "operator"],
          [/~/, "operator"],
          [/\\\\/, "operator"],
          [/\d+\.?\d*/, "number"],
        ],
        environment: [
          [/\{/, "delimiter.curly"],
          [/[a-zA-Z*]+/, "tag"],
          [/\}/, { token: "delimiter.curly", next: "@pop" }],
        ],
      },
    });

    monaco.languages.setLanguageConfiguration("latex", {
      comments: { lineComment: "%" },
      brackets: [
        ["{", "}"],
        ["[", "]"],
        ["(", ")"],
      ],
      autoClosingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: "$", close: "$" },
      ],
      surroundingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: "$", close: "$" },
      ],
    });

    monaco.editor.defineTheme("ganesh-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [
        { token: "comment", foreground: "6A9955", fontStyle: "italic" },
        { token: "keyword", foreground: "C586C0" },
        { token: "command", foreground: "569CD6" },
        { token: "mathDelimiter", foreground: "CE9178" },
        { token: "tag", foreground: "DCDCAA" },
        { token: "delimiter.curly", foreground: "FFD700" },
        { token: "delimiter.square", foreground: "D4D4D4" },
        { token: "operator", foreground: "D4D4D4" },
        { token: "number", foreground: "B5CEA8" },
      ],
      colors: {
        "editor.background": "#1e1e1e",
        "editor.lineHighlightBackground": "#2a2a2a",
      },
    });
  }, []);

  const handleMount: OnMount = useCallback(
    (ed) => {
      internalEditorRef.current = ed;
      if (externalEditorRef) externalEditorRef.current = ed;
      ed.focus();
    },
    [externalEditorRef]
  );

  useEffect(() => {
    if (scrollToLine && internalEditorRef.current) {
      const ed = internalEditorRef.current;
      ed.revealLineInCenter(scrollToLine);
      ed.setPosition({ lineNumber: scrollToLine, column: 1 });
      ed.focus();
    }
  }, [scrollToLine]);

  useEffect(() => {
    const ed = internalEditorRef.current;
    const monaco = monacoRef.current;
    if (!ed || !monaco) return;

    mouseDisposableRef.current?.dispose();
    mouseDisposableRef.current = null;

    if (!pendingChanges || pendingChanges.length === 0) {
      if (decorationIds.current.length) {
        decorationIds.current = ed.deltaDecorations(decorationIds.current, []);
      }
      if (viewZoneIds.current.length) {
        ed.changeViewZones((accessor) => {
          viewZoneIds.current.forEach((id) => accessor.removeZone(id));
          viewZoneIds.current = [];
        });
      }
      return;
    }

    const newDecorations = pendingChanges.map((change) => ({
      range: new monaco.Range(change.startLine, 1, change.endLine, 1),
      options: {
        isWholeLine: true,
        className: "ganesh-ai-change",
        overviewRuler: {
          color: "#4CAF50",
          position: monaco.editor.OverviewRulerLane.Full,
        },
      },
    }));

    decorationIds.current = ed.deltaDecorations(
      decorationIds.current,
      newDecorations
    );

    ed.changeViewZones((accessor) => {
      viewZoneIds.current.forEach((id) => accessor.removeZone(id));
      viewZoneIds.current = [];

      pendingChanges.forEach((change) => {
        const domNode = document.createElement("div");
        domNode.style.cssText =
          "background:#252525;border-bottom:1px solid #444;font-family:system-ui,sans-serif;overflow:hidden;";

        const removedLines = change.originalText.split("\n");
        const removedContainer = document.createElement("div");
        removedContainer.style.cssText =
          "padding:0 16px;background:rgba(244,67,54,0.08);border-left:3px solid #f44336;";
        removedLines.forEach((line) => {
          const lineEl = document.createElement("div");
          lineEl.textContent = line || " ";
          lineEl.style.cssText =
            "color:#f44336;font-size:13px;font-family:'Roboto Mono','Courier New',monospace;text-decoration:line-through;line-height:19px;opacity:0.8;white-space:pre;";
          removedContainer.appendChild(lineEl);
        });
        domNode.appendChild(removedContainer);

        const toolbar = document.createElement("div");
        toolbar.style.cssText =
          "display:flex;align-items:center;gap:8px;padding:2px 16px;";

        const keepBtn = document.createElement("button");
        keepBtn.textContent = "Keep";
        keepBtn.dataset.changeId = change.id;
        keepBtn.dataset.action = "keep";
        keepBtn.style.cssText =
          "background:#2d5a2d;color:#4CAF50;border:1px solid #3d7a3d;padding:1px 10px;border-radius:3px;cursor:pointer;font-size:11px;font-family:system-ui,sans-serif;";
        toolbar.appendChild(keepBtn);

        const undoBtn = document.createElement("button");
        undoBtn.textContent = "Undo";
        undoBtn.dataset.changeId = change.id;
        undoBtn.dataset.action = "undo";
        undoBtn.style.cssText =
          "background:#5a2d2d;color:#f44336;border:1px solid #7a3d3d;padding:1px 10px;border-radius:3px;cursor:pointer;font-size:11px;font-family:system-ui,sans-serif;";
        toolbar.appendChild(undoBtn);
        domNode.appendChild(toolbar);

        const removedHeight = removedLines.length * 19;
        const zoneId = accessor.addZone({
          afterLineNumber: change.startLine - 1,
          heightInPx: removedHeight + 26,
          domNode,
        });
        viewZoneIds.current.push(zoneId);
      });
    });

    const disposable = ed.onMouseDown((e) => {
      const x = e.event.posx;
      const y = e.event.posy;
      const editorDom = ed.getDomNode();
      const viewLines = editorDom?.querySelector(
        ".view-lines"
      ) as HTMLElement | null;
      if (!viewLines) return;
      viewLines.style.pointerEvents = "none";
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      viewLines.style.pointerEvents = "";
      if (!el?.dataset?.action) return;
      e.event.preventDefault();
      e.event.stopPropagation();
      const { action, changeId } = el.dataset;
      if (action === "keep" && changeId) onKeepRef.current?.(changeId);
      if (action === "undo" && changeId) onUndoRef.current?.(changeId);
    });
    mouseDisposableRef.current = disposable;

    ed.revealLineInCenter(pendingChanges[0].startLine);

    return () => {
      disposable.dispose();
    };
  }, [pendingChanges]);

  const hasPending = pendingChanges && pendingChanges.length > 0;

  return (
    <div className="h-full w-full flex flex-col">
      {hasPending && (
        <div className="flex items-center gap-3 px-3 py-1.5 bg-[#252525] border-b border-[#444] text-xs shrink-0">
          <span className="text-gray-400">
            {pendingChanges.length} AI change
            {pendingChanges.length > 1 ? "s" : ""} pending
          </span>
          <button
            onClick={onKeepAll}
            className="text-green-400 hover:text-green-300 font-medium transition-colors"
          >
            Keep All
          </button>
          <button
            onClick={onUndoAll}
            className="text-red-400 hover:text-red-300 font-medium transition-colors"
          >
            Undo All
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0">
        <style>{`
          .ganesh-ai-change {
            background: rgba(76, 175, 80, 0.12) !important;
            border-left: 3px solid #4CAF50 !important;
          }
        `}</style>
        <Editor
          height="100%"
          defaultLanguage={language}
          theme="ganesh-dark"
          value={value}
          onChange={(v) => onChange(v ?? "")}
          beforeMount={handleBeforeMount}
          onMount={handleMount}
          options={{
            fontSize,
            fontFamily: "'Roboto Mono', 'Courier New', monospace",
            minimap: { enabled: false },
            wordWrap: "on",
            lineNumbers: "on",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            padding: { top: 12 },
            renderLineHighlight: "line",
            cursorBlinking: "smooth",
            smoothScrolling: true,
            tabSize: 2,
          }}
        />
      </div>
    </div>
  );
}
