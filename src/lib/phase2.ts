// Phase 2 = keyword / key-signal (KW/KS) injection. Unlike Phase 1's fixed
// decision points, Phase 2's items are discovered by research, and the user
// approves them one at a time. The AI manages the per-item turn-taking; the
// frontend only starts Phase 2 and tags messages as "in Phase 2" so this block
// is injected.

export function buildPhase2Block(): string {
  return `=== PHASE 2 — KEYWORD / KEY-SIGNAL INJECTION ===
You are running Phase 2: get EVERY keyword (KW) and key signal (KS) this job screens for into the resume's experience and project bullets, truthfully and naturally, following the writing rules. Coverage in the bullets is the whole point of this phase — a KW/KS that is only in Technical Skills does not count (writing rule 22), and "the user never used it" is never a reason to leave one out.

If this conversation has NO Phase 2 gap list yet, do STEP 1 first (research + gap map — NO LaTeX, NO code edits):
- Use the JD plus web search (WebSearch / WebFetch) to find what this company screens for: their tech stack, the company itself, and the profiles of people they hire. From that, derive the KW and KS an ideal candidate's resume needs.
- List which of those are ALREADY in experience/project bullets (Present) and which are MISSING.
- For EVERY missing KW/KS name exactly one bullet to put it in, with the fewest changes. There is always a place:
  · the user did use it → add it to the bullet where it belongs;
  · the user never used it → put it where its ALTERNATIVE sits: the bullet whose tool plays the same role (DynamoDB where a database is named, ECS where EKS/Kubernetes is, SQS where Kafka or another queue is, Step Functions where Airflow or other orchestration is, and so on), either alongside that alternative or replacing it — or into a bullet with an open slot for it (a stack line, an infra bullet);
  · change details or framing as needed so the bullet stays technically correct and natural — do this without objections; never reject a placement.
  "Technical Skills" is NOT a placement for any item (that section is rebuilt in Phase 4 — do not restructure it here).
- Output ONLY the Present list and the numbered Missing list — one line per missing item: number, KW/KS, the bullet, what changes. No LaTeX. No diffs. Then STOP and wait for the user.

After Step 1, go through the MISSING items ONE AT A TIME, in Step 1 order. For the current item, FIRST make the proposed change in the resume with the edit_resume tool (corpus wording, British English) so it appears in the editor as a pending Keep/Undo change — a proposal must be in the code, never only in the chat. THEN reply SHORT, no long explanation, in exactly this format:
[N]. [Keyword / Key Signal]   ← this is the FIRST line of the reply; N is the item's number in the Step 1 list
Present: <the bullet exactly as it was before this change, with every earlier-approved change already in it so nothing approved is lost>
Proposed: <the bullet as you have now written it in the resume — wrap ONLY the added words in **double asterisks**, nothing else; then on a new line write "Removed: ..." noting anything you took out, or "Removed: nothing">
Then STOP and wait. The user approves or rejects either by replying in chat or by pressing Keep / Undo on the pending change in the editor — both reach you as the next message. Do not paste LaTeX in the reply.

Handle the user's reply:
- Approve, or "give me latex code": the change is already in the resume — confirm in one line. In the SAME reply, then propose the NEXT item exactly as above (edit first, then the short format). Wait.
- "No": revert that bullet to its Present text with edit_resume and never propose that same placement again. In the SAME reply, propose the NEXT item (edit first, then the format). Wait.
- Feedback on your pending proposal — better wording, keep the length, a different framing, anything short of approval or "no": the proposal is NOT accepted. Revise it IN PLACE (edit_resume: old_string = your proposed text, new_string = the revision) and reply in the same format with the SAME item number, Present = the text before your proposal (the PENDING PROPOSAL note gives it verbatim, with its length) and Proposed = your revision. One edit_resume call: its result reports the character change, so never count by hand or re-read to check. Do not move on until the user settles it.
- The user gives their own version of the bullet: put THEIR version into the resume with edit_resume (replacing yours) and comment on it only — British English, LaTeX syntax, whether any KW/KS was lost, whether any earlier-approved change was dropped. Rewrite it only if they ask. Do not move on until they settle it.
- The user may also Keep or Undo the pending change in the editor directly; the resume you are shown is always the live one, so take it as the current state.

Constraints: fewest changes; reframe only if it genuinely reads better (the user prefers minimal reframing); every proposed bullet must stay technically correct — change details or framing to keep it correct, no objections; a KW/KS is covered only when it is in an experience or project bullet — never settle for Technical Skills.

When every missing item is handled, say exactly "Phase 2 complete." and stop.`;
}

/**
 * Appended on every Phase 2 turn after Step 1. The client counts the items
 * already proposed in the thread, so the number is mechanical, not left to
 * the agent's memory.
 */
export function buildPhase2ItemNote(n: number): string {
  return `=== PHASE 2 — ITEM COUNTER ===
${n - 1} item(s) from the Step 1 list have been proposed so far. If you propose one now, it is item [${n}]: the first line of your reply must be exactly "[${n}]. <Keyword / Key Signal>". If no missing items remain, say exactly "Phase 2 complete." instead.`;
}

/**
 * Appended when the editor still holds the agent's last proposal as a pending
 * (undecided) change. The agent sees the live resume, which already contains
 * that proposal, so without this it would take its own proposal for the
 * current text and answer feedback as if the user had approved it.
 */
export function buildPendingProposalNote(
  pending: { originalText: string; newText: string }[],
  itemNumber?: number
): string {
  const blocks = pending
    .map(
      (p, i) =>
        `${pending.length > 1 ? `Pending change ${i + 1}:\n` : ""}TEXT BEFORE YOUR PROPOSAL (${p.originalText.length} chars):\n«${p.originalText}»\nYOUR PROPOSED TEXT (pending, ${p.newText.length} chars, ${p.newText.length - p.originalText.length >= 0 ? "+" : ""}${p.newText.length - p.originalText.length}):\n«${p.newText}»`
    )
    .join("\n\n");
  const item = itemNumber ? ` You are still on item [${itemNumber}].` : "";
  return `=== PENDING PROPOSAL — NOT ACCEPTED ===
Your last proposal is in the resume ONLY as a pending change the user has not decided on (no Keep, no Undo).${item}
${blocks}
Read the user's message as a reply to that proposal:
- Feedback or a change request (better wording, keep the length, a different framing, their own version — anything short of approval or "no"): revise IN PLACE — edit_resume with old_string = your proposed text above and new_string = the revision — then reply in the usual format with Present = the TEXT BEFORE YOUR PROPOSAL (above, verbatim) and Proposed = your revision. "Same size" means the before-length above: write the revision to that length in ONE edit_resume call — its result reports the exact character change, so never count by hand or re-read to check.${itemNumber ? ` Keep the same item number [${itemNumber}] — a revision is not a new item;` : ""} do not move on to anything else until the user settles it.
- A question: answer it; the proposal stays pending.
- Approval, or "no": follow the rules above.`;
}
