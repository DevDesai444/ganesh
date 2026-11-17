// Server-side persistence of an agent's edit. The agent worked on a private
// copy of the resume taken when the turn started; by the time it finishes,
// the editor may have moved on (a Keep/Undo, a typed fix). So the saved
// resume is never overwritten with the agent's whole copy: each hunk lands
// only where its old text still exists, exactly; the rest is left to the
// client, which lands or drops it against the live editor.
import type { FileHunk } from "@/lib/claude-cli";
import { findExact } from "./diff-parser";

export function mergeAgentEdit(
  saved: string,
  hunks: FileHunk[]
): { content: string; applied: number; skipped: number } {
  let content = saved;
  let applied = 0;
  let skipped = 0;
  for (const h of hunks) {
    if (h.oldText === "") {
      // Pure insertion: only by context — right after the text that preceded
      // it when the agent wrote it, nearest its recorded position. Already
      // present, or no anchor to find: leave it to the client.
      if (content.includes(h.newText) || !h.anchorBefore) { skipped++; continue; }
      const a = findExact(content, h.anchorBefore, Math.max(0, h.newStart - h.anchorBefore.length));
      if (a === null) { skipped++; continue; }
      const at = a + h.anchorBefore.length;
      content = content.slice(0, at) + h.newText + content.slice(at);
      applied++;
      continue;
    }
    // Exact only; several occurrences → the one nearest the recorded position
    // (a lone newline standing in for "insert here" must sit within a few
    // lines of it). Gone, or still ambiguous: not ours to guess.
    const at = findExact(content, h.oldText, h.newStart);
    if (at === null) {
      skipped++;
      continue;
    }
    content = content.slice(0, at) + h.newText + content.slice(at + h.oldText.length);
    applied++;
  }
  return { content, applied, skipped };
}
