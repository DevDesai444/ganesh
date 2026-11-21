# Ganesh — deferred TODO

## Low priority (do last)
- [x] ~~Render Markdown in chat messages.~~ DONE (user-added `src/lib/markdown.tsx`, used by `ChatPanel.tsx`; fixed a `JSX.IntrinsicElements` build error).

## Known deferred (bigger pieces)
- [x] ~~Phase 1 orchestration — stepwise auto-advancing workflow.~~ DONE (`src/lib/phase1.ts`, chat route `phase1Step`, ChatPanel `runPhase1Step`, editor-page loop driver).
- [x] ~~Phase 2 orchestration — research + gap map + per-item KW/KS injection.~~ DONE (`src/lib/phase2.ts`, chat route `phase2`, ChatPanel Phase 2 mode, auto-starts after Phase 1).
- [x] ~~Phase 3 orchestration.~~ DONE (`src/lib/phase3.ts`: main chat dispatches one sub-agent per bullet via SPAWN_AGENTS; ChatPanel runs them 4 at a time with the Phase 3 sub-agent prompt, lands every rewrite as per-bullet Keep/Undo, records results in the thread; auto-starts after "Phase 2 complete."; `/phase3` or "start phase 3" re-runs it).
- [x] ~~Phase 4 orchestration.~~ DONE (`src/lib/phase4.ts`: the main chat's single final pass — spelling, British English in prose only (LaTeX untouched), Technical Skills rebuilt to ≤5 lines — landing as Keep/Undo; starts when the user answers "yes" to the "Start Phase 4?" question recorded at the end of Phase 3 (or "start phase 4" / "/phase4" any time); ends on "Phase 4 complete."; `/phase4` or "start phase 4" re-runs it).
- [x] ~~Server-side resumable Phase 3 runs.~~ DONE (`src/lib/phase3-runs.ts` + `/api/llm/phase3`, tables `phase3_runs`/`phase3_agents`: the kickoff's agents run as a server job keyed by the kickoff message id, 4 at a time, every agent's result persisted; any tab follows the run and lands rewrites as Keep/Undo as they return, a reload or second tab restores Keep/Undo for rewrites not yet reviewed, Keep/Undo is recorded per agent, the summary and the closing "Start Phase 4?" note are recorded once).
- [x] ~~180s subprocess timeout.~~ REMOVED (`claude-cli.ts` no longer kills the process; stepwise Phase 1 keeps each call focused).
- [x] ~~`start-word.txt` (writing rule 20).~~ DROPPED 2026-11-16: the user removed rule 20 (start-word list) from the writing rules; rules 21–24 became 20–23.
- [ ] **Drop backup columns.** After Storage is confirmed solid, drop `project_files.content` and `projects.job_description` (kept as dual-write backups during the Storage migration).
