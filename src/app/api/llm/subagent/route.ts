import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase";
import { callClaudeParallel } from "@/lib/claude-cli";
import { prepareAgentCalls, type AgentSpec } from "@/lib/subagents";

// Generic sub-agents dispatched by the main chat and run while the browser
// waits. Phase 3 does not come through here any more: its agents run as a
// server-side job (src/lib/phase3-runs.ts) that survives reloads.
export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { agents, model, projectUuid } = body;
    // Phase 3 reframing agents get the Phase 3 system prompt (writing rules +
    // one-bullet hard limits) instead of the generic sub-agent prompt.
    const phase = body.phase;
    // Where the MCP proxy spawned by claude -p calls back into this app.
    const appUrl = `http://${request.headers.get("host") ?? "localhost:3000"}`;

    if (!agents || !Array.isArray(agents) || agents.length === 0) {
      return NextResponse.json(
        { error: "agents array is required" },
        { status: 400 }
      );
    }

    if (agents.length > 10) {
      return NextResponse.json(
        { error: "Maximum 10 sub-agents per request" },
        { status: 400 }
      );
    }

    const calls = await prepareAgentCalls({
      agents: agents as AgentSpec[],
      model: model || "claude-sonnet-4-5",
      projectUuid,
      userId: user.id,
      phase,
      appUrl,
      // Prefer the LIVE editor content the client sends (same reason as the
      // chat route: Storage can lag the editor by the auto-save debounce).
      fileContents: body.fileContents,
    });
    const results = await callClaudeParallel(calls);

    return NextResponse.json({
      status: "completed",
      agents: results,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Internal server error";
    console.error("Sub-agent API error:", e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
