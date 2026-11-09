#!/usr/bin/env node
// Ganesh resume editor — a minimal MCP server (stdio, JSON-RPC 2.0, one JSON
// message per line) that `claude -p` spawns for a single call.
//
// It holds NO data and touches NO files: every tool call is forwarded to the
// Ganesh app, which keeps the resume for this call id in memory and applies
// edits there (src/lib/edit-buffers.ts via /api/llm/edit-buffer).
// No dependencies — Node 18+ (global fetch).

const CALL = process.env.GANESH_CALL_ID || "";
const APP = (process.env.GANESH_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const NAME = process.env.GANESH_RESUME_NAME || "the resume";

const TOOLS = [
  {
    name: "read_resume",
    description: `Return the current full LaTeX text of ${NAME} (the resume being edited). Call this to copy exact text before editing.`,
    inputSchema: {
      type: "object",
      properties: {
        with_line_numbers: { type: "boolean", description: "Prefix each line with its line number." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "edit_resume",
    description: `Edit ${NAME} in place: replace old_string (exact current text, copied from read_resume) with new_string. old_string must match exactly one place unless replace_all is true. Use this for EVERY change to the resume; never paste LaTeX in your reply.`,
    inputSchema: {
      type: "object",
      properties: {
        old_string: { type: "string", description: "Exact text currently in the resume." },
        new_string: { type: "string", description: "Replacement text (empty string deletes old_string)." },
        replace_all: { type: "boolean", description: "Replace every occurrence (default false)." },
      },
      required: ["old_string", "new_string"],
      additionalProperties: false,
    },
  },
];

async function app(op, args) {
  const res = await fetch(`${APP}/api/llm/edit-buffer`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ call: CALL, op, ...args }),
  });
  return res.json();
}

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });
const text = (t, isError = false) => ({ content: [{ type: "text", text: String(t ?? "") }], isError });

async function handle(msg) {
  if (!msg || typeof msg !== "object") return;
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;

  if (method === "initialize") {
    return reply(id, {
      protocolVersion: (params && params.protocolVersion) || "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "ganesh-resume", version: "1.0.0" },
    });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: TOOLS });

  if (method === "tools/call") {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    try {
      if (name === "read_resume") {
        const r = await app("read", { with_line_numbers: !!args.with_line_numbers });
        return reply(id, r.error ? text(r.error, true) : text(r.content));
      }
      if (name === "edit_resume") {
        const r = await app("edit", {
          old_string: args.old_string,
          new_string: args.new_string,
          replace_all: !!args.replace_all,
        });
        return reply(id, text(r.message || r.error || "", !r.ok));
      }
      return reply(id, text(`Unknown tool: ${name}`, true));
    } catch (e) {
      return reply(id, text(`Tool error: ${e && e.message ? e.message : e}`, true));
    }
  }

  if (isRequest) return fail(id, -32601, `Method not found: ${method}`);
  // Notifications (e.g. notifications/initialized) need no reply.
}

// Track in-flight tool calls so closing stdin never cuts off a reply.
let pending = 0;
const run = (m) => {
  pending += 1;
  Promise.resolve()
    .then(() => handle(m))
    .catch(() => {})
    .finally(() => {
      pending -= 1;
    });
};

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (Array.isArray(msg)) msg.forEach(run);
    else run(msg);
  }
});
process.stdin.on("end", () => {
  const tick = () => (pending === 0 ? process.exit(0) : setTimeout(tick, 20));
  tick();
});
