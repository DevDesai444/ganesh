export interface SubAgentTask {
  name: string;
  task: string;
  context?: string;
  systemPrompt?: string;
  corpus?: string | string[];
}

export interface SubAgentResult {
  name: string;
  task: string;
  status: "completed" | "error";
  result: string;
  inputTokens: number;
  outputTokens: number;
}

// Agents sometimes leave a stray LaTeX backslash in a JSON string (e.g. "\&",
// "\section"), which makes JSON.parse throw and silently drops every agent.
// Retry once with lone backslashes (not followed by a valid JSON escape
// character) doubled. Sequences that happen to be valid escapes (\n, \t, \r,
// \b, \f) cannot be repaired here — that is why the prompts keep LaTeX out of
// these strings in the first place.
function parseJsonLenient(block: string): unknown {
  try {
    return JSON.parse(block);
  } catch (first) {
    const repaired = block.replace(/\\(?!["\\/bfnrtu])/g, "\\\\");
    try {
      return JSON.parse(repaired);
    } catch {
      throw first;
    }
  }
}

export function parseSubAgentBlocks(text: string): {
  preamble: string;
  agents: SubAgentTask[];
  hasAgents: boolean;
} {
  const startMarker = "<<<SPAWN_AGENTS\n";
  const endMarker = "\n>>>END_SPAWN";

  const startIdx = text.indexOf(startMarker);
  if (startIdx === -1) {
    return { preamble: text, agents: [], hasAgents: false };
  }

  const preamble = text.substring(0, startIdx).trim();
  const afterStart = startIdx + startMarker.length;
  const endIdx = text.indexOf(endMarker, afterStart);

  if (endIdx === -1) {
    return { preamble: text, agents: [], hasAgents: false };
  }

  const jsonBlock = text.substring(afterStart, endIdx).trim();

  try {
    const parsed = parseJsonLenient(jsonBlock);
    if (!Array.isArray(parsed)) {
      return { preamble: text, agents: [], hasAgents: false };
    }

    const agents: SubAgentTask[] = parsed
      .filter(
        (item: Record<string, unknown>) =>
          typeof item.name === "string" && typeof item.task === "string"
      )
      .map((item: Record<string, unknown>) => ({
        name: item.name as string,
        task: item.task as string,
        context:
          typeof item.context === "string"
            ? (item.context as string)
            : undefined,
        systemPrompt:
          typeof item.systemPrompt === "string"
            ? (item.systemPrompt as string)
            : undefined,
        corpus:
          typeof item.corpus === "string"
            ? (item.corpus as string)
            : Array.isArray(item.corpus)
            ? (item.corpus.filter((c) => typeof c === "string") as string[])
            : undefined,
      }));

    return { preamble, agents, hasAgents: agents.length > 0 };
  } catch {
    return { preamble: text, agents: [], hasAgents: false };
  }
}

export function hasSubAgentBlocks(text: string): boolean {
  return (
    text.includes("<<<SPAWN_AGENTS\n") && text.includes("\n>>>END_SPAWN")
  );
}
