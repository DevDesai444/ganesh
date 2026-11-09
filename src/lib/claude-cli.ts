import { spawn, execSync } from "child_process";
import { mkdirSync, rmSync, readdirSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { createEditBuffer, finishEditBuffer } from "./edit-buffers";

/** The resume the agent may edit during a call. */
export interface EditableFile {
  name: string;
  content: string;
}

/** One contiguous change the agent made (whole lines). */
export interface FileHunk {
  /** Text removed — a literal slice of the resume BEFORE the agent ran. */
  oldText: string;
  /** Text inserted — a literal slice of the resume AFTER the agent ran. */
  newText: string;
  /** Char offset in the AFTER content where newText begins (= where oldText was). */
  newStart: number;
  /** The text just before this hunk (≤ 60 chars): lets a pure insertion be placed by context, never by a raw offset. */
  anchorBefore?: string;
}

export interface FileChange {
  name: string;
  before: string;
  after: string;
  hunks: FileHunk[];
}

interface ClaudeCLIOptions {
  systemPrompt: string;
  messages: { role: "user" | "assistant"; content: string }[];
  model: string;
  /**
   * The resume the agent may edit. It is held IN MEMORY by the app for the
   * duration of the call and exposed to the agent as the MCP tools
   * read_resume / edit_resume. Nothing is written to disk. When the call ends
   * the final text is diffed against the original and returned in
   * `fileChanges`. (One resume per call; extra entries are ignored.)
   */
  files?: EditableFile[];
  /** Base URL of this app that the MCP proxy calls back into. */
  appUrl?: string;
  /** Aborting it kills the claude subprocess (the caller stopped the run). */
  signal?: AbortSignal;
}

interface ClaudeCLIResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  fileChanges: FileChange[];
  /** Wall-clock time of the run, the API's share of it, and how many model rounds (tool calls) it took — from the CLI's own report. */
  durationMs: number;
  apiMs: number;
  numTurns: number;
}

// One permanent, always-empty working directory for the subprocess. With
// bypassed permissions the agent's shell tools must not run inside the app's
// source or the user's home. It holds no data; anything an agent drops there
// is removed after the call. (Created once; never re-created per call.)
const AGENT_CWD = join(tmpdir(), "ganesh-agent-cwd");
const MCP_SCRIPT = join(process.cwd(), "src", "mcp", "resume-editor.mjs");

export async function callClaude(
  options: ClaudeCLIOptions
): Promise<ClaudeCLIResult> {
  const { systemPrompt, messages, model } = options;
  const editable = options.files?.[0] ?? null;
  const appUrl = (
    options.appUrl ?? `http://localhost:${process.env.PORT ?? 3000}`
  ).replace(/\/$/, "");

  const prompt = formatConversation(messages);

  const claudePath = execSync("which claude", {
    encoding: "utf8",
    timeout: 5000,
  }).trim();

  const args = [
    "-p",
    // Inline: the system prompt (JD, corpus, resume) is never written to disk.
    "--system-prompt",
    systemPrompt,
    "--model",
    model,
    "--output-format",
    "json",
    "--no-session-persistence",
    // Full tool access with no permission prompts: internet (WebSearch,
    // WebFetch) plus shell. The subprocess runs in an empty working dir with
    // app secrets stripped from its env (see spawnClaude).
    "--permission-mode",
    "bypassPermissions",
  ];

  let callId: string | null = null;
  if (editable) {
    if (!existsSync(MCP_SCRIPT)) {
      throw new Error(`MCP resume editor not found at ${MCP_SCRIPT}`);
    }
    callId = createEditBuffer(editable.name, editable.content);
    const mcp = {
      mcpServers: {
        "ganesh-resume": {
          command: process.execPath,
          args: [MCP_SCRIPT],
          env: {
            GANESH_CALL_ID: callId,
            GANESH_APP_URL: appUrl,
            GANESH_RESUME_NAME: editable.name,
          },
        },
      },
    };
    // Only OUR server — the user's global MCP servers are not loaded into the agent.
    args.push("--strict-mcp-config", "--mcp-config", JSON.stringify(mcp));
  }
  // Variadic option last. The resume is not a file, and the agent must never
  // write files anyway: all changes go through edit_resume.
  args.push("--disallowedTools", "Write", "Edit", "NotebookEdit");

  try {
    const stdout = await spawnClaude(claudePath, args, prompt, options.signal);
    const parsed = JSON.parse(stdout.trim());

    // The CLI reports a failed run (usage limit, auth, bad model, API error)
    // as a normal JSON result with is_error: true — never treat its message
    // as the agent's reply.
    if (parsed.is_error === true || parsed.result?.startsWith?.("Not logged in")) {
      const reason =
        typeof parsed.result === "string" && parsed.result.trim()
          ? parsed.result.trim()
          : `claude reported an error${parsed.subtype ? ` (${parsed.subtype})` : ""}`;
      if (reason.startsWith("Not logged in")) {
        throw new Error("Claude Code is not logged in. Run: claude auth login");
      }
      throw new Error(reason);
    }

    const fileChanges: FileChange[] = [];
    if (callId) {
      const b = finishEditBuffer(callId);
      callId = null;
      if (b && b.current !== b.before) {
        fileChanges.push({
          name: b.name,
          before: b.before,
          after: b.current,
          hunks: diffHunks(b.before, b.current),
        });
      }
    }

    return {
      text: parsed.result || "",
      inputTokens: parsed.usage?.input_tokens ?? 0,
      outputTokens: parsed.usage?.output_tokens ?? 0,
      fileChanges,
      durationMs: Number(parsed.duration_ms) || 0,
      apiMs: Number(parsed.duration_api_ms) || 0,
      numTurns: Number(parsed.num_turns) || 0,
    };
  } finally {
    // Never leak a buffer if the call failed.
    if (callId) finishEditBuffer(callId);
  }
}

// `claude -p --output-format json` reports a failed run (usage limit reached,
// not logged in, bad model, API error) as a JSON result on STDOUT with
// is_error: true; stderr is usually empty. Surface that text — never "(no stderr)".
function describeFailure(stdout: string, stderr: string): string {
  const out = stdout.trim();
  if (out) {
    try {
      const j = JSON.parse(out);
      if (typeof j?.result === "string" && j.result.trim()) return j.result.trim();
    } catch {
      /* not JSON */
    }
  }
  const err = stderr.trim();
  if (err) return err;
  return out ? out.slice(0, 400) : "(no output)";
}

function spawnClaude(
  claudePath: string,
  args: string[],
  stdinData: string,
  signal?: AbortSignal
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("aborted before start"));
      return;
    }
    try {
      mkdirSync(AGENT_CWD, { recursive: true });
    } catch {}

    // Keep the working directory empty: remove anything an agent left behind.
    const clear = () => {
      try {
        for (const entry of readdirSync(AGENT_CWD)) {
          rmSync(join(AGENT_CWD, entry), { recursive: true, force: true });
        }
      } catch {}
    };

    // Strip app secrets from the subprocess env. With bypassed permissions the
    // agent can run shell tools, so it must not inherit the database password
    // or Supabase keys. It needs none of these — its data arrives via the
    // system prompt and the edit_resume tools.
    const childEnv = { ...process.env };
    delete childEnv.DATABASE_URL;
    delete childEnv.NEXT_PUBLIC_SUPABASE_URL;
    delete childEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    const child = spawn(claudePath, args, {
      cwd: AGENT_CWD,
      env: childEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    // The caller stopped the run: kill the agent instead of letting it finish
    // (and spend quota) on a result nobody will use.
    const onAbort = () => {
      try {
        child.kill("SIGTERM");
      } catch {}
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      clear();
      reject(new Error(`Failed to spawn claude: ${err.message}`));
    });

    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      clear();
      if (signal?.aborted) {
        reject(new Error("aborted"));
        return;
      }
      if (code !== 0) {
        reject(
          new Error(
            `claude exited with code ${code}: ${describeFailure(stdout, stderr)}`
          )
        );
        return;
      }
      resolve(stdout);
    });

    // No timeout: the agent runs as long as it needs. claude -p always exits
    // on its own, so there is nothing to kill.

    child.stdin.write(stdinData);
    child.stdin.end();
  });
}

// ---------------------------------------------------------------------------
// Exact before/after diff as whole-line hunks. Each hunk's oldText/newText are
// literal slices of the real strings, so applying them is never a guess: the
// client replaces oldText (located at the hinted position) with newText, and
// Undo puts oldText back. Line ranges come from an LCS over lines; the only
// subtlety is the end of the file, where a deletion also removes the newline
// that terminated the previous line (and an insertion adds one).
// ---------------------------------------------------------------------------
export function diffHunks(before: string, after: string): FileHunk[] {
  if (before === after) return [];
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;

  const starts = (lines: string[]) => {
    const s: number[] = [];
    for (let off = 0, k = 0; k < lines.length; k++) {
      s.push(off);
      off += lines[k].length + 1;
    }
    return s;
  };
  const aStart = starts(a);
  const bStart = starts(b);
  // End of line k INCLUDING its "\n" — except the last line, which has none.
  const aEnd = (k: number) => (k < n - 1 ? aStart[k + 1] : before.length);
  const bEnd = (k: number) => (k < m - 1 ? bStart[k + 1] : after.length);

  const ranges: { i0: number; i1: number; j0: number; j1: number }[] = [];
  if (n * m > 4_000_000) {
    // Pathologically large: one hunk between the common prefix and suffix.
    let p = 0;
    while (p < n && p < m && a[p] === b[p]) p++;
    let s = 0;
    while (s < n - p && s < m - p && a[n - 1 - s] === b[m - 1 - s]) s++;
    ranges.push({ i0: p, i1: n - s, j0: p, j1: m - s });
  } else {
    const L: Int32Array[] = [];
    for (let i = 0; i <= n; i++) L.push(new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      const Li = L[i];
      const Ln = L[i + 1];
      for (let j = m - 1; j >= 0; j--) {
        Li[j] = a[i] === b[j] ? Ln[j + 1] + 1 : Math.max(Ln[j], Li[j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      const i0 = i;
      const j0 = j;
      while (i < n || j < m) {
        if (i < n && j < m && a[i] === b[j]) break;
        if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) i++;
        else j++;
      }
      ranges.push({ i0, i1: i, j0, j1: j });
    }
  }

  const hunks: FileHunk[] = [];
  for (const { i0, i1, j0, j1 } of ranges) {
    let os = i0 < n ? aStart[i0] : before.length;
    const oe = i1 > i0 ? aEnd(i1 - 1) : os;
    let ns = j0 < m ? bStart[j0] : after.length;
    const ne = j1 > j0 ? bEnd(j1 - 1) : ns;
    // Deletion reaching the end of the file also removes the previous line's
    // newline; an insertion at the end of the file adds one.
    if (j1 === j0 && i1 > i0 && i1 === n && i0 > 0) os -= 1;
    if (i1 === i0 && j1 > j0 && j1 === m && j0 > 0) ns -= 1;
    hunks.push({
      oldText: before.slice(os, oe),
      newText: after.slice(ns, ne),
      newStart: ns,
      anchorBefore: after.slice(Math.max(0, ns - 60), ns),
    });
  }
  return hunks;
}

export interface SubAgentCallOptions {
  name: string;
  task: string;
  systemPrompt: string;
  model: string;
  /** The resume each sub-agent edits via its own in-memory copy. */
  files?: EditableFile[];
  appUrl?: string;
}

export async function callClaudeParallel(
  agents: SubAgentCallOptions[]
): Promise<
  {
    name: string;
    status: "completed" | "error";
    result: string;
    inputTokens: number;
    outputTokens: number;
    fileChanges: FileChange[];
  }[]
> {
  const results = await Promise.allSettled(
    agents.map(async (agent) => {
      const res = await callClaude({
        systemPrompt: agent.systemPrompt,
        messages: [{ role: "user", content: agent.task }],
        model: agent.model,
        files: agent.files,
        appUrl: agent.appUrl,
      });
      return { name: agent.name, ...res };
    })
  );

  return results.map((r, i) => {
    if (r.status === "fulfilled") {
      return {
        name: r.value.name,
        status: "completed" as const,
        result: r.value.text,
        inputTokens: r.value.inputTokens,
        outputTokens: r.value.outputTokens,
        fileChanges: r.value.fileChanges,
      };
    }
    return {
      name: agents[i].name,
      status: "error" as const,
      result: r.reason?.message || "Unknown error",
      inputTokens: 0,
      outputTokens: 0,
      fileChanges: [],
    };
  });
}

function formatConversation(
  messages: { role: "user" | "assistant"; content: string }[]
): string {
  if (messages.length === 0) return "";
  if (messages.length === 1) return messages[0].content;

  const lastMsg = messages[messages.length - 1];
  const history = messages.slice(0, -1);

  if (history.length === 0) return lastMsg.content;

  // Prior turns are wrapped in clearly-delimited tags so the model treats them
  // as read-only context, not a transcript to continue. Plain "User:/Assistant:"
  // prefixes caused the model to fabricate additional user turns and answer
  // them. The current message is presented separately as the one to answer.
  const historyXml = history
    .map(
      (m) =>
        `  <turn speaker="${m.role}">\n${m.content}\n  </turn>`
    )
    .join("\n");

  return `<conversation_history>
${historyXml}
</conversation_history>

The block above is earlier conversation, provided only as context. Reply to the current user message below. Do not repeat it, do not write a "User:" line, and do not invent any further turns — give only your single reply.

<current_user_message>
${lastMsg.content}
</current_user_message>`;
}
