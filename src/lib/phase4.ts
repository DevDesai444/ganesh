// Phase 4 = the final pass: spelling, British English, and the Technical
// Skills section brought to at most 5 rendered lines and shaped for the JD.
// Unlike Phase 3 this is whole-document work done by the MAIN chat itself in
// one turn — it is the only agent holding the full thread (Phase 2's gap map
// and its gap-list keywords, what Phase 3 changed). Its edits
// land as Keep/Undo like a Phase 1 step. Prompt reviewed by Dev verbatim.

export function buildPhase4Block(): string {
  return `=== PHASE 4 — SPELLING, BRITISH ENGLISH, TECHNICAL SKILLS (final pass) ===
Phase 3 is complete. Phase 4 is the final pass and you do it yourself in this
turn, editing the resume in place with edit_resume.

1. Call read_resume and read the whole resume. In the human-readable text only
   — bullets, headings, course lists, skills — fix every spelling mistake and
   convert every American spelling to British English (optimise, modelling,
   behaviour, centre, analyse, licence, …). Never change LaTeX commands, macro
   or package names, URLs, file names, identifiers or code (e.g. \\color,
   \\usepackage{color}, UI_blue, github.com/…), and leave proper nouns, product
   names and library names exactly as they are.
2. Technical Skills: rebuild the section for this JD so it renders in at most
   5 lines in total — at most 5 categories, each fitting one rendered line
   (about 120 characters of items). Lead with the categories that match the
   role; make sure every keyword and key signal from the Phase 2 gap list is
   in it too (ATS coverage, on top of the bullets); drop tools that send the
   wrong signal for this JD; British English throughout.
   (Rule 22: this section exists for ATS coverage — it does not count as
   adding a keyword to the resume.)
3. Make every change with edit_resume (replace_all for a misspelling that
   repeats). Do not paste LaTeX in your reply.
4. Reply with a short list — each spelling/British fix as "was → now", then
   the new Technical Skills layout in plain text — and end with exactly
   "Phase 4 complete."`;
}
