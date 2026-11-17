// Phase 3 runs: start (or join) the run for a kickoff message, read its state,
// record Keep/Undo decisions per agent, and record how it ended — once.
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase";
import {
  ensureWorker,
  getRun,
  getRunByKickoff,
  recordCompletion,
  setReview,
  startOrGetRun,
} from "@/lib/phase3-runs";
import type { AgentSpec } from "@/lib/subagents";

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const op = body.op as string;

    if (op === "start") {
      const { conversationId, kickoffMessageId, projectUuid, model, agents } = body;
      if (!conversationId || !kickoffMessageId || !projectUuid || !Array.isArray(agents) || agents.length === 0) {
        return NextResponse.json(
          { error: "conversationId, kickoffMessageId, projectUuid and agents are required" },
          { status: 400 }
        );
      }
      // Where the MCP proxy spawned by claude -p calls back into this app.
      const appUrl = `http://${request.headers.get("host") ?? "localhost:3000"}`;
      const view = await startOrGetRun({
        conversationId,
        kickoffMessageId,
        projectUuid,
        userId: user.id,
        model: model || "claude-sonnet-4-5",
        appUrl,
        agents: agents as AgentSpec[],
      });
      return NextResponse.json(view);
    }

    if (op === "get") {
      const view = body.runId
        ? await getRun(body.runId)
        : body.kickoffMessageId
          ? await getRunByKickoff(body.kickoffMessageId)
          : null;
      if (!view) {
        return NextResponse.json({ error: "Run not found" }, { status: 404 });
      }
      // Still open: make sure a worker in this process is on it (after a
      // server restart there is none until someone asks).
      if (view.run.status === "running") ensureWorker(view.run.id);
      return NextResponse.json(view);
    }

    if (op === "review") {
      const { agentId, review } = body;
      if (!agentId || (review !== "kept" && review !== "undone")) {
        return NextResponse.json(
          { error: "agentId and review (kept | undone) are required" },
          { status: 400 }
        );
      }
      await setReview(agentId, review);
      return NextResponse.json({ ok: true });
    }

    if (op === "complete") {
      const { runId, kind, failed, total } = body;
      if (!runId || (kind !== "done" && kind !== "incomplete")) {
        return NextResponse.json(
          { error: "runId and kind (done | incomplete) are required" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        await recordCompletion(runId, kind, Number(failed) || 0, Number(total) || 0)
      );
    }

    return NextResponse.json({ error: `Unknown op: ${op}` }, { status: 400 });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Internal server error";
    console.error("Phase 3 run API error:", e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
