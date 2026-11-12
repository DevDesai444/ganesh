// Everything a batch of sub-agents needs — the resume, the target JD and the
// corpus subset each agent asked for — built the same way for the sub-agent
// route (called by the browser) and the server-side Phase 3 run worker.
import { supabase } from "@/lib/supabase";
import { dbRead } from "@/lib/db-retry";
import type { SubAgentCallOptions, EditableFile } from "@/lib/claude-cli";
import { fetchCorpus, formatCorpus, type CorpusSectionRow } from "@/lib/corpus";
import { downloadTex, downloadJD } from "@/lib/storage";
import { PHASE3_SUBAGENT_SYSTEM_PROMPT } from "@/lib/phase3";

export const DEFAULT_SUBAGENT_SYSTEM_PROMPT = `You are a focused sub-agent working on a specific task for a LaTeX resume editor called Ganesh.

You have internet access: use WebSearch to look things up and WebFetch to read a URL. Use it when the task needs it (e.g. researching a company or reading a job posting).

Complete the task thoroughly and return your findings concisely. Do not ask follow-up questions — just deliver results.

If your task requires modifying the resume, change it ONLY through the edit_resume tool (old_string → new_string) and read its exact current text with read_resume. The resume is NOT a file on disk — do not use Read/Edit/Write on paths. Copy old_string exactly from read_resume; each old_string must match one place. Make targeted edits only — never regenerate the whole document. When removing content, the user's preference is to comment it out (prefix each line with %) rather than delete it, so it can be restored by uncommenting; delete only when that is clearly what's wanted. The app records every edit_resume change and shows it to the user as Keep/Undo, so do NOT paste LaTeX or SEARCH/REPLACE blocks in your reply; just state briefly what you changed.`;

/** One sub-agent as the main chat dispatches it (a SPAWN_AGENTS entry). */
export interface AgentSpec {
  name: string;
  task: string;
  context?: string | null;
  systemPrompt?: string | null;
  corpus?: string | string[] | null;
}

export async function prepareAgentCalls(opts: {
  agents: AgentSpec[];
  model: string;
  projectUuid?: string | null;
  userId: string;
  phase?: number | null;
  /** Where the MCP proxy spawned by `claude -p` calls back into this app. */
  appUrl: string;
  /** The live editor content, when the browser is the caller (Storage can lag it by the auto-save debounce). */
  fileContents?: Record<string, unknown> | null;
}): Promise<SubAgentCallOptions[]> {
  const { agents, model, projectUuid, userId, phase, appUrl } = opts;

  let fileContext = "";
  let jdContext = "";
  // The resume each sub-agent edits via its edit_resume tool — held in the
  // app's memory per agent (no files); the backend diffs each copy after.
  let editable: EditableFile[] = [];
  let resumeFileNote = "";

  const liveEntries = Object.entries(opts.fileContents ?? {}).filter(
    (e): e is [string, string] => typeof e[1] === "string"
  );
  if (liveEntries.length > 0) {
    fileContext = liveEntries
      .map(([path, content]) => `--- ${path} ---\n${content}`)
      .join("\n\n");
  }

  if (projectUuid) {
    // An agent must never run without its resume because a lookup failed.
    const project = await dbRead("project", () =>
      supabase
        .from("projects")
        .select("main_document, storage_folder, job_description")
        .eq("uuid", projectUuid)
        .maybeSingle()
    );
    if (!project) throw new Error("Project not found");

    const folder = (project?.storage_folder as string | null) ?? null;
    const mainDoc = (project?.main_document as string | null) ?? null;
    let mainContent: string | null = null;

    if (liveEntries.length > 0) {
      mainContent = liveEntries.find(([p]) => p === mainDoc)?.[1] ?? null;
    } else {
      const files = await dbRead("project files", () =>
        supabase.from("project_files").select("path, content").eq("project_uuid", projectUuid)
      );

      // Main .tex comes from Storage (source of truth); fall back to the column.
      const storageTex = folder ? await downloadTex(folder) : null;

      fileContext = (files || [])
        .map((f) => {
          const content =
            storageTex != null && f.path === mainDoc ? storageTex : f.content;
          return `--- ${f.path} ---\n${content}`;
        })
        .join("\n\n");
      mainContent =
        storageTex ??
        (files || []).find((f) => f.path === mainDoc)?.content ??
        null;
    }

    if (mainDoc && mainContent != null) {
      editable = [{ name: mainDoc, content: mainContent }];
      resumeFileNote = `RESUME: "${mainDoc}" is loaded into your read_resume / edit_resume tools — make every change through edit_resume.`;
    }

    // Target job description the user is tailoring to.
    const jdText =
      (folder ? await downloadJD(folder) : null) ??
      (project?.job_description as string | null) ??
      "";
    if (jdText.trim()) {
      jdContext = `=== TARGET JOB DESCRIPTION (the user is tailoring the resume to this) ===\n${jdText.trim()}`;
    }
  }

  // Fetch the corpus once, only if at least one agent asked for it. Each agent
  // receives only the subset it requested — there is no write path here.
  const anyCorpusRequested = agents.some(
    (a) => a.corpus != null && a.corpus !== "none"
  );
  let corpusSections: CorpusSectionRow[] = [];
  if (anyCorpusRequested) {
    corpusSections = await fetchCorpus(userId);
  }

  return agents.map((agent) => {
    const parts: string[] = [];
    if (fileContext) parts.push(`Current document:\n${fileContext}`);
    if (resumeFileNote) parts.push(resumeFileNote);
    if (jdContext) parts.push(jdContext);
    if (agent.corpus != null && agent.corpus !== "none" && corpusSections.length > 0) {
      const corpusText =
        agent.corpus === "all"
          ? formatCorpus(corpusSections)
          : formatCorpus(corpusSections, {
              select: Array.isArray(agent.corpus) ? agent.corpus : [agent.corpus],
            });
      if (corpusText) parts.push(corpusText);
    }
    if (agent.context) parts.push(`Context provided by orchestrator:\n${agent.context}`);
    parts.push(`Your task:\n${agent.task}`);

    return {
      name: agent.name,
      task: parts.join("\n\n"),
      systemPrompt:
        agent.systemPrompt ||
        (phase === 3 ? PHASE3_SUBAGENT_SYSTEM_PROMPT : DEFAULT_SUBAGENT_SYSTEM_PROMPT),
      model,
      files: editable,
      appUrl,
    };
  });
}
