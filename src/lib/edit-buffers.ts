import { randomUUID } from "crypto";
import { locateSearch } from "./diff-parser";

// ---------------------------------------------------------------------------
// In-memory edit buffers.
//
// While `claude -p` runs, the resume it is allowed to change lives HERE, in the
// app's memory, keyed by a random per-call id. The agent never sees a file:
// it gets two MCP tools, read_resume and edit_resume, served by a tiny stdio
// proxy that forwards every call to /api/llm/edit-buffer, which reads/edits
// this buffer. Nothing is written to disk. When the call ends the route takes
// the final text, diffs it against the original and shows the user Keep/Undo.
//
// The map is kept on globalThis so every route handler in the Next.js process
// shares ONE instance (route bundles can otherwise get separate module copies).
// ---------------------------------------------------------------------------

export interface EditBuffer {
  name: string;
  before: string;
  current: string;
  createdAt: number;
  edits: number;
}

const g = globalThis as unknown as { __ganeshEditBuffers?: Map<string, EditBuffer> };
const buffers: Map<string, EditBuffer> = (g.__ganeshEditBuffers ??= new Map());

const TTL_MS = 60 * 60 * 1000;

function sweep() {
  const now = Date.now();
  for (const [id, b] of buffers) {
    if (now - b.createdAt > TTL_MS) buffers.delete(id);
  }
}

export function createEditBuffer(name: string, content: string): string {
  sweep();
  const id = randomUUID();
  buffers.set(id, {
    name,
    before: content,
    current: content,
    createdAt: Date.now(),
    edits: 0,
  });
  return id;
}

export function getEditBuffer(id: string): EditBuffer | undefined {
  return buffers.get(id);
}

/** Remove the buffer and return it (final text in `current`). */
export function finishEditBuffer(id: string): EditBuffer | undefined {
  const b = buffers.get(id);
  buffers.delete(id);
  return b;
}

export interface EditOutcome {
  ok: boolean;
  /** Human-readable result the agent sees as the tool output. */
  message: string;
  line?: number;
}

const lineOf = (s: string, at: number) => s.slice(0, at).split("\n").length;

/**
 * Apply one edit_resume call. Semantics mirror Claude Code's Edit tool so the
 * agent's habits transfer: old_string must match exactly one place (or
 * replace_all); a miss returns a precise error so the agent re-reads and
 * retries. Small quoting drift (whitespace, one drifted character) is
 * tolerated only when the match is unique and confident — never a guess
 * between two similar bullets — and the agent is told what was really replaced.
 */
export function applyEditToBuffer(
  id: string,
  oldString: string,
  newString: string,
  replaceAll = false
): EditOutcome {
  const b = buffers.get(id);
  if (!b) return { ok: false, message: "Unknown or expired edit session." };
  if (oldString === "") {
    return {
      ok: false,
      message:
        "old_string must not be empty. To insert text, use the line you want to insert next to as old_string and include it (plus the new text) in new_string.",
    };
  }
  if (oldString === newString) {
    return { ok: false, message: "old_string and new_string are identical; nothing to change." };
  }

  // Exact occurrences.
  const occ: number[] = [];
  for (
    let p = b.current.indexOf(oldString);
    p !== -1 && occ.length < 1000;
    p = b.current.indexOf(oldString, p + 1)
  ) {
    occ.push(p);
  }

  if (occ.length > 1 && !replaceAll) {
    return {
      ok: false,
      message: `old_string matches ${occ.length} places in the resume. Include more surrounding lines to make it unique, or set replace_all: true.`,
    };
  }

  // Both are allowed: a replacement, or a deletion (empty new_string). Dev's
  // preference for commenting out rather than deleting is stated in the prompt;
  // the tool does not force either way.
  const deleting = newString === "";
  // The size change is reported with every edit so an agent asked to keep a
  // bullet the same length never has to count characters or re-read to check.
  const delta = newString.length - oldString.length;
  const sizeNote = `${oldString.length} → ${newString.length} chars (${delta >= 0 ? "+" : ""}${delta})`;
  const doneMsg = (line: number) =>
    deleting ? `Deleted at line ${line} (−${oldString.length} chars).` : `Edited line ${line}: ${sizeNote}.`;

  if (occ.length >= 1) {
    if (replaceAll) {
      b.current = b.current.split(oldString).join(newString);
      b.edits += 1;
      return {
        ok: true,
        message: deleting
          ? `Deleted ${occ.length} occurrence(s).`
          : `Replaced ${occ.length} occurrence(s), each ${sizeNote}.`,
      };
    }
    const at = occ[0];
    b.current =
      b.current.slice(0, at) + newString + b.current.slice(at + oldString.length);
    b.edits += 1;
    const line = lineOf(b.current, at);
    return { ok: true, message: doneMsg(line), line };
  }

  // Not found verbatim: tolerate drift only on a unique, confident match.
  const loc = locateSearch(b.current, oldString);
  if (loc) {
    const actual = b.current.slice(loc.start, loc.end);
    b.current = b.current.slice(0, loc.start) + newString + b.current.slice(loc.end);
    b.edits += 1;
    const line = lineOf(b.current, loc.start);
    return {
      ok: true,
      line,
      message: `${doneMsg(line)} Note: your old_string differed slightly from the resume; the resume's actual text was used:\n${actual.slice(0, 400)}`,
    };
  }

  // Help the agent retry: point at the nearest line.
  const first = oldString.split("\n").find((l) => l.trim()) ?? "";
  const key = first.trim().slice(0, 24);
  const near = key ? b.current.split("\n").find((l) => l.includes(key)) : undefined;
  return {
    ok: false,
    message: `old_string was not found in the resume. Call read_resume and copy the exact current text.${near ? `\nNearest line: ${near.slice(0, 240)}` : ""}`,
  };
}
