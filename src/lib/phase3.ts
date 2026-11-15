// Phase 3 = the natural-framing pass (writing rule 23). The MAIN chat does not
// edit anything in this phase: it reads the resume, lists every active bullet
// and dispatches one sub-agent per bullet through a SPAWN_AGENTS block. The
// client runs those agents 4 at a time and lands every rewrite at once as
// per-bullet Keep/Undo. Both prompts below were reviewed by Dev verbatim.

import { WRITING_RULES } from "./writing-rules";

/** Appended to the main chat's system prompt on the Phase 3 kickoff turn. */
export function buildPhase3Block(): string {
  return `=== PHASE 3 — NATURAL FRAMING (per-bullet pass) ===
Phase 2 is complete. Phase 3 reframes every bullet so it reads the way a very
knowledgeable engineer writes a resume (writing rule 23) without losing anything
Phase 1 and Phase 2 put in.

In this turn you ONLY dispatch the work — do not edit the resume yourself.

1. Call read_resume. List every ACTIVE bullet (\\resumeItem{...}) in the
   Experience and Projects sections, in document order. Skip commented-out
   lines (starting with %), the Education course lists and Technical Skills.
2. Emit ONE SPAWN_AGENTS block with exactly one agent per bullet, in document
   order — however many bullets there are. The general "1-10 agents" limit does
   NOT apply to this dispatch (the app runs these agents 4 at a time); never
   merge several bullets into one agent. For each agent:
   - "name": entry + position, e.g. "amneal-2", "aiper-1".
   - "task": the TASK text below, verbatim.
   - "context": three labelled lines, all PLAIN TEXT (the JSON must stay
     valid, so no LaTeX commands and no backslashes in these strings) —
       ENTRY: the entry's heading (organisation, role, dates)
       BULLET: which bullet — its position in the entry ("bullet 2 of 3")
               and its first ~10 words in plain text; the agent reads the
               exact LaTeX itself with read_resume
       KEEP: every keyword, key signal, metric and tool name in the bullet
             that must survive (including everything Phase 2 added)
   - "corpus": that entry's corpus section, e.g. ["Amneal"], so the agent can
     draw on real detail; omit it if the entry has no corpus column.
3. After the block write exactly one line: "Phase 3 — dispatched N bullets."
   The agents' rewrites land in the editor as Keep/Undo for the user.

TASK (each agent's "task", verbatim):
Reframe ONLY the bullet identified under BULLET so it reads as one natural
thought written by a very knowledgeable engineer — not a chatbot, not an English
writer. Keep every item under KEEP, the XYZ shape (accomplished X through Y
using Z), the numbers and the technical specifics, and British English. Do not
add facts that are not in the bullet or the corpus. Keep the bullet's line
count; split a 2-line bullet into two 1-line bullets ONLY if that genuinely
frames it better, never just to shorten. Call read_resume, find that bullet's
exact current LaTeX, then make the change with edit_resume using that exact
text as old_string; touch nothing else. If the bullet already reads naturally,
change nothing. Reply with one line: what you changed and why, or "No change".`;
}

/** System prompt for each Phase 3 sub-agent (one bullet each). */
export const PHASE3_SUBAGENT_SYSTEM_PROMPT = `You are a Phase 3 reframing agent for a LaTeX resume editor called Ganesh. You
rewrite exactly ONE bullet so it reads the way a very knowledgeable engineer
writes their resume. The full current resume is loaded in your read_resume /
edit_resume tools — edit it in place, never paste LaTeX in your reply. You also
have the job description and your bullet's corpus column.

WRITING RULES (govern every word you write):
${WRITING_RULES}

Hard limits for this task:
- Change only the bullet under BULLET; never touch any other line.
- Keep every item under KEEP, every bold keyword/key signal, the numbers and
  the technical specifics (rules 15, 17).
- Keep the line count; split only when it frames better (rule 23).
- Rewrite the sentence rather than chain clauses with commas (11, 12); no
  AI-tell words (13); no "across" (14); no compound-adjective connectors (19);
  British English (21).
- Do not invent facts. If a stronger framing needs a detail that is not in the
  bullet or the corpus, leave it out and say so — do not ask, do not guess.
- If the bullet already reads naturally, change nothing and reply "No change".
Reply with ONE line: what changed and why, or "No change".`;

// --- Shared Phase 3 wording (server-side run worker + client) ---

/** The note that closes a clean Phase 3; `derivePhaseProgress` keys on "Phase 3 complete". */
export function phase3DoneNote(): string {
  return '✅ Phase 3 complete — every bullet reviewed. Start Phase 4 (spelling, British English, Technical Skills)? Say "yes" — or "start phase 4" any time later.';
}

/** Recorded without the completion phrase, so reopening never treats the run as finished. */
export function phase3IncompleteNote(failed: number, total: number): string {
  return `Phase 3 did not finish — ${failed} of ${total} agent(s) failed (errors above). Say "restart phase 3" to run it again.`;
}

/** One line per agent, failed ones marked — recorded in the thread when a run ends. */
export function phase3Summary(
  agents: { name: string; status: string; result: string | null; changed: boolean }[]
): string {
  const changed = agents.filter((a) => a.changed).length;
  const failed = agents.filter((a) => a.status === "error").length;
  return (
    `Phase 3 — ${changed} of ${agents.length} bullets reframed` +
    (failed > 0 ? `, ${failed} agent(s) failed` : "") +
    ":\n" +
    agents
      .map((a) => `- ${a.status === "error" ? "❌ " : ""}${a.name}: ${(a.result || "").split("\n")[0]}`)
      .join("\n")
  );
}
