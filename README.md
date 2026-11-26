# Ganesh

A personal resume-tailoring workbench: a LaTeX editor with a live PDF preview and
an AI chat that tailors one resume per job description in four phases, driven by
the user's own corpus of bullet points. The agent is the Claude Code CLI on the
same machine (a Max subscription, no API key); all data lives in Supabase.

## What runs where

- **Next.js 16 app** (this repo): editor, PDF preview, chat, corpus editor, API routes.
- **Claude Code CLI** (`claude -p`): every agent turn is a subprocess. It edits the
  resume only through an in-memory copy exposed as MCP tools (`read_resume`,
  `edit_resume`) by `src/mcp/resume-editor.mjs`; nothing is written to disk.
- **Supabase**: Postgres tables (projects, files, conversations, messages, corpus,
  Phase 3 runs) and a Storage bucket `resumes` holding each project's `.tex` and
  job description. The chat history is the single memory of a tailoring run.
- **TinyTeX** (`latexmk` + `pdflatex`): compiles the PDF preview.

## Restore on a new machine

1. Install Node.js 20+, [TinyTeX](https://yihui.org/tinytex/) (with `latexmk`), and
   the [Claude Code CLI](https://docs.claude.com/en/docs/claude-code); log the CLI in
   with the subscription you want the agent to use (`claude auth login`).
2. Clone and install:
   ```bash
   git clone https://github.com/DevDesai444/ganesh.git
   cd ganesh && npm install
   ```
3. Create `.env.local` from `.env.example` with your Supabase project's URL and
   publishable key (Supabase dashboard → Project Settings → API).
4. Database: if the Supabase project already exists, nothing to do. For a fresh
   project, run `supabase/schema.sql` in the SQL editor: it creates every table,
   the permissive single-user RLS policies, the `resumes` Storage bucket and its
   policy, and the default user row the app signs in as.
5. If TinyTeX is not at `~/Library/TinyTeX/bin/universal-darwin`, set `TINYTEX_BIN`
   in `.env.local`.
6. `npm run dev` and open http://localhost:3000. The chat's agent calls back into
   this origin (the MCP proxy posts to `/api/llm/edit-buffer`), so keep it on the
   port you run.

Only source code is in this repository. Resumes, job descriptions, chat threads and
the corpus are Supabase rows and Storage objects; back those up from Supabase.

## The tailoring phases

- **Phase 1** — decision points in order (heading, each experience, projects,
  education): the agent proposes a selection from the corpus; every proposal lands
  in the editor as a pending Keep/Undo change.
- **Phase 2** — keyword and key-signal injection: a research step maps what the job
  screens for, then one item at a time is written into a bullet (never only into
  Technical Skills), Present/Proposed, approved by Keep/Undo or by chat. A reply
  typed while a proposal is pending is feedback on it: the agent revises in place.
- **Phase 3** — natural framing: one sub-agent per bullet, run four at a time as a
  server-side job that a reload or a second tab simply follows. Rewrites land as
  Keep/Undo as each batch returns; the phase ends by asking whether to start Phase 4.
- **Phase 4** — spelling, British English, Technical Skills to at most five lines.

Reopening a project resumes from its recorded history. "+ New" deletes the
project's conversation and starts a fresh one; the LaTeX stays.

## Development notes

- `npm run dev` (or the `ganesh-dev` launch config in `.claude/launch.json`).
- `npx tsc --noEmit` for types. Two pre-existing type errors live in
  `PdfPreview.tsx` (pdf.js types) and `AuthContext.tsx`.
- The agent's working directory is an always-empty folder under the OS temp dir;
  the app never keeps data on the machine.
- `scripts/migrate-to-storage.mjs` was the one-time move of resumes from table
  columns into Storage; the columns remain as a mirror.
