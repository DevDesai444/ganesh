import { NextResponse } from "next/server";
import { getEditBuffer, applyEditToBuffer } from "@/lib/edit-buffers";

// Internal, loopback-only endpoint used by the MCP proxy that `claude -p`
// spawns (src/mcp/resume-editor.mjs). It has no session cookie; the random
// per-call id is the capability, and it only exists while that call runs.

function isLoopback(req: Request): boolean {
  const host = req.headers.get("host") || "";
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
}

export async function POST(request: Request) {
  if (!isLoopback(request)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const call = body.call;
  const op = body.op;
  if (typeof call !== "string") {
    return NextResponse.json({ error: "call required" }, { status: 400 });
  }

  if (op === "read") {
    const b = getEditBuffer(call);
    if (!b) return NextResponse.json({ error: "Unknown or expired edit session." }, { status: 404 });
    const content =
      body.with_line_numbers === true
        ? b.current
            .split("\n")
            .map((l, i) => `${String(i + 1).padStart(4)}| ${l}`)
            .join("\n")
        : b.current;
    return NextResponse.json({ name: b.name, content });
  }

  if (op === "edit") {
    const r = applyEditToBuffer(
      call,
      String(body.old_string ?? ""),
      String(body.new_string ?? ""),
      body.replace_all === true
    );
    return NextResponse.json(r, { status: r.ok ? 200 : 200 });
  }

  return NextResponse.json({ error: "unknown op" }, { status: 400 });
}
