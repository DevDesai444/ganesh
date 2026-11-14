// Phase 1 = the selection phase. The workflow walks these decision points in
// order; for each, the AI reasons organically from the JD + corpus + current
// resume and proposes ONE decision as a diff. The instruction names the
// decision point and its corpus rule — it never prescribes the answer.
//
// Every experience decision point is a BULLET SELECTION: which corpus bullets
// belong in that entry for this JD. Removing the whole entry is only the edge
// case where nothing fits — it is never the question being asked.

export interface Phase1Step {
  key: string;
  label: string;
  instruction: string;
}

export const PHASE1_STEPS: Phase1Step[] = [
  {
    key: "heading",
    label: "Heading",
    instruction:
      "Decide the resume heading for this JD: Software Engineer, Machine Learning Engineer, or AI Engineer. Set the heading/title line to the one that fits the role best.",
  },
  {
    key: "google_emdash",
    label: "Google or Emdash",
    instruction:
      "Decide whether to use Google or Emdash — exactly one, never both. Keep the chosen one (corpus wording) and remove the other.",
  },
  {
    key: "amneal",
    label: "Amneal Pharmaceuticals",
    instruction:
      "Decide WHICH Amneal Pharmaceuticals bullets belong in the resume for this JD, chosen from the corpus (Amneal column). Corpus cell C6 is the combination of C4 and C5, so use C6 OR C4+C5, never both. Replace the entry's bullet list with exactly the chosen bullets in corpus wording. Only if nothing from Amneal serves this JD, remove the whole entry.",
  },
  {
    key: "buffalo",
    label: "University at Buffalo",
    instruction:
      "Decide WHICH University at Buffalo (SUNY) projects and bullets belong in the resume for this JD, chosen from the corpus. Projects are taken whole: keeping a project means all its bullets, and never mix bullets between projects. Replace the section's content with exactly the chosen projects. Only if nothing fits this JD, remove the section.",
  },
  {
    key: "arrow",
    label: "ARROW Electronics",
    instruction:
      "Decide WHICH ARROW Electronics bullets belong in the resume for this JD, chosen from the corpus: exactly one project, optionally with its 'additional bullet points', never mixing bullets between projects. Replace the entry's bullet list with exactly the chosen bullets. Only if nothing fits this JD, remove the entry.",
  },
  {
    key: "isro",
    label: "ISRO",
    instruction:
      "Decide WHICH Indian Space Research Organisation (ISRO) bullets belong in the resume for this JD, chosen from the corpus. Replace the entry's bullet list with exactly the chosen bullets in corpus wording. Only if nothing from ISRO serves this JD, remove the entry.",
  },
  {
    key: "iit_roorkee",
    label: "IIT Roorkee",
    instruction:
      "IIT Roorkee is optional. Decide WHICH of its bullets (if any) belong in the resume for this JD, from the corpus: take them all, or fold any you drop into the ones you keep. Replace the entry's bullet list accordingly, or remove the entry if none fit.",
  },
  {
    key: "projects",
    label: "Projects",
    instruction:
      "Decide which projects to include for this JD. Each project is taken whole (no mixing bullets between projects); some projects carry additional details you may use. For Aiper Space, pick set1 (cells N3,N4,N5,N6) OR set2 (cells N3,N4,N5,N7,N8) — N6 equals N7+N8, so never use N6 together with N7/N8.",
  },
  {
    key: "education",
    label: "Education",
    instruction:
      "Select the courses most relevant to this JD. All courses are available, so choose/trim the courses that best fit the role.",
  },
];

// Focused system-prompt block appended for a single Phase 1 step.
export function buildPhase1Block(step: { label: string; instruction: string }): string {
  return `=== PHASE 1 — DECISION POINT: ${step.label} ===
${step.instruction}
Decide from the JD + corpus + the current resume. Make ONLY this one decision: give a 1-2 line rationale, then make the change with the edit_resume tool for just this part — corpus wording, British English, following the writing rules. Do NOT touch other decision points. Do not paste LaTeX in your reply; the edit itself is shown to the user as Keep/Undo.
When the decision is which bullets to include, make ONE edit_resume call whose old_string is the entry's current bullet block (from \\resumeItemListStart to \\resumeItemListEnd) and whose new_string is that block with exactly the chosen bullets — so the selection lands as a single change. Copy old_string exactly from read_resume; do not fix typos or alter URLs inside it.
To drop an entry or a bullet, the user's preference is to comment it out (prefix its lines with %) rather than delete it, so it can be restored by uncommenting; delete only when that is clearly what's wanted.
If no change is needed for this point, say so briefly and edit nothing.`;
}

// ---------------------------------------------------------------------------
// Where is the run? The persisted chat history is the memory of a tailoring
// run — not just for the agent, but for the orchestration too. Each Phase 1
// step is sent as the user message "▶ Phase 1 · {label}", Phase 2 starts with
// "▶ Phase 2 · …", and the agent ends Phase 2 by saying "Phase 2 complete."
// Reading those back lets a reopened editor RESUME at the next decision point
// instead of restarting Phase 1 from the heading.
// ---------------------------------------------------------------------------

export interface PhaseProgress {
  /** Index of the furthest Phase 1 decision point already run (-1 = none). */
  lastPhase1Step: number;
  phase2Started: boolean;
  phase2Done: boolean;
  phase3Started: boolean;
  phase3Done: boolean;
  phase4Started: boolean;
  phase4Done: boolean;
}

const PHASE1_MARKER = /^▶ Phase 1 · (.+)$/;
const PHASE2_MARKER = /^▶ Phase 2\b/;
const PHASE3_MARKER = /^▶ Phase 3\b/;
const PHASE4_MARKER = /^▶ Phase 4\b/;

export function derivePhaseProgress(
  messages: { role: string; content: string }[]
): PhaseProgress {
  let lastPhase1Step = -1;
  let phase2Started = false;
  let phase2Done = false;
  let phase3Started = false;
  let phase3Done = false;
  let phase4Started = false;
  let phase4Done = false;
  for (const m of messages) {
    const text = (m.content ?? "").trim();
    if (m.role === "user") {
      const p1 = text.match(PHASE1_MARKER);
      if (p1) {
        const idx = PHASE1_STEPS.findIndex((s) => s.label === p1[1].trim());
        // Furthest point wins, so a stray re-run of an early step (the old
        // restart bug) never moves the run backwards.
        if (idx > lastPhase1Step) lastPhase1Step = idx;
        continue;
      }
      if (PHASE2_MARKER.test(text)) {
        phase2Started = true;
        phase2Done = false;
      } else if (PHASE3_MARKER.test(text)) {
        phase3Started = true;
        phase3Done = false;
      } else if (PHASE4_MARKER.test(text)) {
        phase4Started = true;
        phase4Done = false;
      }
    } else {
      if (phase2Started && /phase 2 complete/i.test(text)) phase2Done = true;
      if (phase3Started && /phase 3 complete/i.test(text)) phase3Done = true;
      if (phase4Started && /phase 4 complete/i.test(text)) phase4Done = true;
    }
  }
  return {
    lastPhase1Step,
    phase2Started,
    phase2Done,
    phase3Started,
    phase3Done,
    phase4Started,
    phase4Done,
  };
}

/** Next Phase 1 step to run, or null when Phase 1 is finished. */
export function nextPhase1Step(p: PhaseProgress): number | null {
  const next = p.lastPhase1Step + 1;
  return next < PHASE1_STEPS.length ? next : null;
}
