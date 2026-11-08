import { execSync } from "child_process";
import Anthropic from "@anthropic-ai/sdk";

interface ClaudeCredentials {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  subscriptionType: string;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

function readKeychainCredentials(): ClaudeCredentials | null {
  try {
    const raw = execSync(
      'security find-generic-password -s "Claude Code-credentials" -w',
      { encoding: "utf8", timeout: 5000 }
    ).trim();

    const parsed = JSON.parse(raw);
    return parsed.claudeAiOauth ?? null;
  } catch {
    return null;
  }
}

function getAuthToken(): string {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }

  const creds = readKeychainCredentials();
  if (!creds) {
    throw new Error(
      "No Claude Code credentials found. Make sure Claude Code is installed and you're logged in (run: claude auth login)"
    );
  }

  cachedToken = {
    token: creds.accessToken,
    expiresAt: creds.expiresAt,
  };

  return creds.accessToken;
}

export function getClient(): Anthropic {
  return new Anthropic({
    authToken: getAuthToken(),
    maxRetries: 4,
  });
}
