// Phase 3 runs live on the server. The browser hands the kickoff's agents over
// once; a worker in this process runs them 4 at a time and persists every
// agent's outcome (Supabase: phase3_runs / phase3_agents), so a reload or a
// second tab follows the same run instead of dispatching again, and the thread
// stays the single memory of what happened.
import { v4 as uuidv4 } from "uuid";
import { supabase } from "@/lib/supabase";
import { callClaudeParallel, type FileHunk } from "@/lib/claude-cli";
import { prepareAgentCalls, type AgentSpec } from "@/lib/subagents";
import { phase3DoneNote, phase3IncompleteNote, phase3Summary } from "@/lib/phase3";

export const PHASE3_BATCH = 4;

export type Phase3RunStatus = "running" | "done";
export type Phase3AgentStatus = "queued" | "running" | "completed" | "error";

export interface Phase3Run {
  id: string;
  conversation_id: string;
  project_uuid: string;
  kickoff_message_id: string;
  user_id: string | null;
  model: string;
  app_url: string;
  status: Phase3RunStatus;
  total: number;
  created_at: string;
  finished_at: string | null;
  summary_message_id: string | null;
  completion_kind: string | null;
  completion_recorded_at: string | null;
}

/** What the client sees per agent (task/context stay server-side). */
export interface Phase3Agent {
  id: string;
  run_id: string;
  position: number;
  name: string;
  status: Phase3AgentStatus;
  result: string | null;
  hunks: { name: string; hunks: FileHunk[] }[] | null;
  input_tokens: number;
  output_tokens: number;
  review: "kept" | "undone" | null;
  started_at: string | null;
  finished_at: string | null;
  reviewed_at: string | null;
}

export interface Phase3RunView {
  run: Phase3Run;
  agents: Phase3Agent[];
}

const AGENT_VIEW =
  "id, run_id, position, name, status, result, hunks, input_tokens, output_tokens, review, started_at, finished_at, reviewed_at";

export async function getRun(runId: string): Promise<Phase3RunView | null> {
  const { data: run } = await supabase
    .from("phase3_runs")
    .select("*")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return null;
  const { data: agents } = await supabase
    .from("phase3_agents")
    .select(AGENT_VIEW)
    .eq("run_id", runId)
    .order("position");
  return { run: run as Phase3Run, agents: (agents ?? []) as Phase3Agent[] };
}

export async function getRunByKickoff(kickoffMessageId: string): Promise<Phase3RunView | null> {
  const { data: run } = await supabase
    .from("phase3_runs")
    .select("id")
    .eq("kickoff_message_id", kickoffMessageId)
    .maybeSingle();
  return run ? getRun(run.id as string) : null;
}

/**
 * Start the run for a kickoff message, or return the one that already exists
 * for it. Two tabs (or a reload) racing here get the same run: the kickoff
 * message id is unique on phase3_runs.
 */
export async function startOrGetRun(input: {
  conversationId: string;
  kickoffMessageId: string;
  projectUuid: string;
  userId: string;
  model: string;
  appUrl: string;
  agents: AgentSpec[];
}): Promise<Phase3RunView> {
  const existing = await getRunByKickoff(input.kickoffMessageId);
  if (existing) {
    if (existing.run.status === "running") ensureWorker(existing.run.id);
    return existing;
  }

  const runId = uuidv4();
  const { error } = await supabase.from("phase3_runs").insert({
    id: runId,
    conversation_id: input.conversationId,
    project_uuid: input.projectUuid,
    kickoff_message_id: input.kickoffMessageId,
    user_id: input.userId,
    model: input.model,
    app_url: input.appUrl,
    status: "running",
    total: input.agents.length,
  });
  if (error) {
    if (error.code === "23505") {
      // Another tab created it a moment ago.
      const again = await getRunByKickoff(input.kickoffMessageId);
      if (again) {
        if (again.run.status === "running") ensureWorker(again.run.id);
        return again;
      }
    }
    throw new Error(error.message);
  }

  const rows = input.agents.map((a, i) => ({
    id: uuidv4(),
    run_id: runId,
    position: i,
    name: a.name,
    task: a.task,
    context: a.context ?? null,
    system_prompt: a.systemPrompt ?? null,
    corpus: a.corpus ?? null,
    status: "queued",
  }));
  const { error: agentsError } = await supabase.from("phase3_agents").insert(rows);
  if (agentsError) throw new Error(agentsError.message);

  ensureWorker(runId);
  const view = await getRun(runId);
  if (!view) throw new Error("Run vanished right after it was created");
  return view;
}

type Workers = Map<string, Promise<void>>;
function workers(): Workers {
  const g = globalThis as { __ganeshPhase3Workers?: Workers };
  return (g.__ganeshPhase3Workers ??= new Map());
}

/**
 * Run this run's remaining agents in this process unless a worker already is.
 * A poll that arrives after a server restart calls this too, which is how a
 * run picks itself back up.
 */
export function ensureWorker(runId: string): void {
  const map = workers();
  if (map.has(runId)) return;
  map.set(
    runId,
    processRun(runId)
      .catch((e) => console.error(`[phase3 run ${runId}]`, e))
      .finally(() => map.delete(runId))
  );
}

async function processRun(runId: string): Promise<void> {
  const { data: runRow } = await supabase
    .from("phase3_runs")
    .select("*")
    .eq("id", runId)
    .maybeSingle();
  const run = runRow as Phase3Run | null;
  if (!run || run.status !== "running") return;

  // Agents left "running" belong to a worker that no longer exists (the server
  // restarted under them): queue them again.
  await supabase
    .from("phase3_agents")
    .update({ status: "queued", started_at: null })
    .eq("run_id", runId)
    .eq("status", "running");

  for (;;) {
    const { data: batchRows } = await supabase
      .from("phase3_agents")
      .select("id, position, name, task, context, system_prompt, corpus")
      .eq("run_id", runId)
      .eq("status", "queued")
      .order("position")
      .limit(PHASE3_BATCH);
    const batch = (batchRows ?? []) as {
      id: string;
      position: number;
      name: string;
      task: string;
      context: string | null;
      system_prompt: string | null;
      corpus: string | string[] | null;
    }[];
    if (batch.length === 0) break;

    await supabase
      .from("phase3_agents")
      .update({ status: "running", started_at: new Date().toISOString() })
      .in("id", batch.map((b) => b.id));

    // Each batch reads the resume as last saved, so later agents see the
    // rewrites earlier ones landed (the editor auto-saves them).
    const calls = await prepareAgentCalls({
      agents: batch.map((b) => ({
        name: b.name,
        task: b.task,
        context: b.context,
        systemPrompt: b.system_prompt,
        corpus: b.corpus,
      })),
      model: run.model,
      projectUuid: run.project_uuid,
      userId: run.user_id ?? "",
      phase: 3,
      appUrl: run.app_url,
    });
    const results = await callClaudeParallel(calls);

    const finished = new Date().toISOString();
    for (let i = 0; i < batch.length; i++) {
      const r = results[i];
      const { error } = await supabase
        .from("phase3_agents")
        .update({
          status: r.status,
          result: r.result,
          hunks: r.fileChanges.map((fc) => ({ name: fc.name, hunks: fc.hunks })),
          input_tokens: r.inputTokens,
          output_tokens: r.outputTokens,
          finished_at: finished,
        })
        .eq("id", batch[i].id);
      if (error) console.error(`[phase3 run ${runId}] could not save agent ${batch[i].name}:`, error.message);
    }
  }

  // Every agent finished: record the summary in the thread and close the run.
  const { data: fresh } = await supabase
    .from("phase3_runs")
    .select("summary_message_id, status")
    .eq("id", runId)
    .maybeSingle();
  if (fresh?.status === "done") return;

  const { data: allRows } = await supabase
    .from("phase3_agents")
    .select(AGENT_VIEW)
    .eq("run_id", runId)
    .order("position");
  const agents = (allRows ?? []) as Phase3Agent[];

  let summaryId = (fresh?.summary_message_id as string | null) ?? null;
  if (!summaryId) {
    summaryId = uuidv4();
    const summary = phase3Summary(
      agents.map((a) => ({
        name: a.name,
        status: a.status,
        result: a.result,
        changed: (a.hunks ?? []).some((fc) => (fc.hunks ?? []).length > 0),
      }))
    );
    const { error } = await supabase.from("messages").insert({
      id: summaryId,
      conversation_id: run.conversation_id,
      role: "assistant",
      content: summary,
      model: run.model,
      diffs_json: agents.flatMap((a) => a.hunks ?? []),
    });
    if (error) throw new Error(`could not record the Phase 3 summary: ${error.message}`);
    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", run.conversation_id);
  }
  await supabase
    .from("phase3_runs")
    .update({ status: "done", finished_at: new Date().toISOString(), summary_message_id: summaryId })
    .eq("id", runId);
}

/** The user Kept or Undid an agent's rewrite — remembered so a reopen (or another tab) does not offer it again. */
export async function setReview(agentId: string, review: "kept" | "undone"): Promise<void> {
  await supabase
    .from("phase3_agents")
    .update({ review, reviewed_at: new Date().toISOString() })
    .eq("id", agentId);
}

/**
 * Record how the run ended, once across every tab: the first caller inserts
 * the note into the thread, later callers get the same text back.
 */
export async function recordCompletion(
  runId: string,
  kind: "done" | "incomplete",
  failed: number,
  total: number
): Promise<{ recorded: boolean; content: string }> {
  const content = kind === "done" ? phase3DoneNote() : phase3IncompleteNote(failed, total);
  const { data: claimed } = await supabase
    .from("phase3_runs")
    .update({ completion_kind: kind, completion_recorded_at: new Date().toISOString() })
    .eq("id", runId)
    .is("completion_recorded_at", null)
    .select("conversation_id");
  const row = (claimed ?? [])[0] as { conversation_id: string } | undefined;
  if (!row) return { recorded: false, content };

  await supabase.from("messages").insert({
    id: uuidv4(),
    conversation_id: row.conversation_id,
    role: "assistant",
    content,
  });
  await supabase
    .from("conversations")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", row.conversation_id);
  return { recorded: true, content };
}
