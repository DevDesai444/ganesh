export interface User {
  id: string;
  email: string;
  displayName: string;
  avatar: string | null;
  isAnonymous: boolean;
  createdAt: string;
}

export interface Project {
  uuid: string;
  title: string;
  description: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  lastEditedAt: string;
  mainDocument: string;
  ownerId: string;
  groupId: string | null;
  fileUuids: string[];
}

export interface ProjectFile {
  uuid: string;
  projectUuid: string;
  name: string;
  path: string;
  content: string;
  mimeType: string;
  size: number;
  createdAt: string;
  updatedAt: string;
}

export interface FileGroup {
  id: string;
  name: string;
  parentId: string | null;
  userId: string;
  createdAt: string;
}

export interface UserPreferences {
  userId: string;
  editorFontSize: number;
  vimMode: boolean;
  disableWordWrap: boolean;
  disableStickyScroll: boolean;
  editorSpellcheckEnabled: boolean;
  editorSpellcheckWords: string[];
  theme: 'dark' | 'light';
}

export interface Conversation {
  id: string;
  projectUuid: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  createdAt: string;
  diffs: AIDiff[] | null;
  /** What this reply cost (assistant turns run through claude -p): time, API share, model rounds, tokens. */
  agentMeta?: {
    durationMs: number;
    apiMs?: number;
    numTurns?: number;
    inputTokens?: number;
    outputTokens?: number;
  } | null;
}

export interface AIDiff {
  id: string;
  filePath: string;
  mergeMode: 'codex_delta' | 'codex_binary_merge';
  createFile: boolean;
  deleteFile: boolean;
  diff: {
    hunks: DiffHunk[];
  } | null;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

export interface AIModel {
  id: string;
  name: string;
  description: string;
}

export interface ChatRequest {
  input: string;
  previousResponseId: string | null;
  conversationId: string | null;
  projectUuid: string;
  model: string;
  fileContents: Record<string, string>;
}

export interface ChatResponse {
  status: 'completed' | 'error';
  requestId: string;
  conversationId: string;
  response: {
    text: string;
    diffs: AIDiff[];
  } | null;
  error?: string;
}

export interface SubAgentTask {
  name: string;
  task: string;
  systemPrompt?: string;
}

export interface SubAgentResult {
  name: string;
  status: 'completed' | 'error';
  result: string;
  inputTokens: number;
  outputTokens: number;
  /** Exact before/after diff of the resume file this agent edited in place. */
  fileChanges?: {
    name: string;
    hunks: { oldText: string; newText: string; newStart: number; anchorBefore?: string }[];
  }[];
}

export interface SubAgentMessage {
  id: string;
  parentMessageId: string;
  agents: SubAgentResult[];
  createdAt: string;
}
