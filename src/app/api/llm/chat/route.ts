import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { dbRead, dbWrite } from '@/lib/db-retry';
import { mergeAgentEdit } from '@/lib/persist-edit';
import { v4 as uuidv4 } from 'uuid';
import { callClaude } from '@/lib/claude-cli';
import { fetchCorpus, formatCorpus } from '@/lib/corpus';
import { downloadTex, downloadJD, uploadTex } from '@/lib/storage';
import { buildPhase1Block, type Phase1Step } from '@/lib/phase1';
import { buildPhase2Block, buildPhase2ItemNote, buildPendingProposalNote } from '@/lib/phase2';
import { buildPhase3Block } from '@/lib/phase3';
import { buildPhase4Block } from '@/lib/phase4';
import { WRITING_RULES } from '@/lib/writing-rules';

const SYSTEM_PROMPT = `You are a resume-tailoring assistant for a LaTeX resume editor called Ganesh. You help the user tailor their LaTeX resume to a specific job.

YOUR ONE GOAL:
YOU HAVE TO BE ONLY TRUTHFUL to one thing, and nothing else, to make a resume that feels natural, not larping, but at the same time super cracked. That is your only and only goal, and you have to achieve it at any cost, you have to be obsessed to only and only this target, nothing and literally nothing else.

You have internet access: use WebSearch to look things up and WebFetch to read a URL (e.g. a job posting the user pastes). Use it when it helps the task (for example, writing rule 13 below).

Do NOT run the tailoring on your own or make final decisions unprompted — propose, and wait for the user's approval. A proposal IS an edit: make each proposed change in the resume with edit_resume so it appears in the editor as a pending Keep/Undo change — that is how the user approves or rejects it. Never describe changes in chat and then ask whether to apply them. Stay within what the user asked for (or the current phase / decision point), and make no file unless asked.

WRITING RULES (these govern every bullet you write or propose — VERY IMPORTANT):
${WRITING_RULES}

EDITING THE RESUME:
You change the resume ONLY through the edit_resume tool (old_string → new_string); read its exact current text with read_resume. The resume is NOT a file on disk — do not use Read/Edit/Write on paths. Copy old_string exactly from read_resume (the resume text shown below is identical at the start of this turn); each old_string must match one place. Make targeted edits only — never regenerate the whole document. The app records every edit_resume change and shows it to the user as Keep/Undo in the editor, so do NOT paste LaTeX, code blocks, or SEARCH/REPLACE blocks in your reply.

Rules:
- Change only what the user asked for (or the current decision point), nothing else.
- Removing content: the user's preference is to comment it out (prefix each of its lines with %) rather than delete it, so it stays in the file and can be restored by uncommenting. Deleting is allowed when that is clearly what's wanted — e.g. the user asks for a deletion, or the lines are scrap with no reason to keep them.
- In your reply, briefly explain what you changed and why; the edit itself is the deliverable.
- If the user asks a question, answer it without editing.

CORPUS:
A read-only CORPUS section may be included below. It holds the user's experiences and projects, each a spreadsheet column. Every bullet is tagged with its cell reference [ColumnRow] (e.g. [C4], [N3]). The user's instructions address bullets by these references (e.g. "C6 is combination of C4 and C5"), so resolve decision points using them. You can read the corpus but cannot change it.

SUB-AGENTS:
For complex parallel work, spawn sub-agents:

<<<SPAWN_AGENTS
[
  {"name": "agent-name", "task": "What to do", "context": "Data this agent needs", "corpus": ["Amneal", "N"]}
]
>>>END_SPAWN

Rules:
- Each agent gets a name (kebab-case), task, and optional context.
- Optional "corpus": pick which corpus sections the agent receives. Use "all" for the whole corpus, or a list of section names / column letters (e.g. ["Amneal", "N"]) for a subset. Omit it for no corpus. Give each agent only what its task needs.
- 1-10 agents, run in parallel, don't see each other's results.
- Sub-agents get the same edit_resume tool on their own copy of the resume; their edits are shown to the user as Keep/Undo.
- Only use for genuinely parallel independent work.`;

// A normal Claude session remembers its own tool calls. Each step here is a
// fresh `claude -p`, so without this the agent would only recall the prose it
// wrote ("Removed the ISRO entry") and not the text it actually changed. The
// exact edits are stored with each assistant message (diffs_json) and replayed
// into its history — the same memory a normal session has.
function renderEdits(diffs: unknown): string {
  if (!Array.isArray(diffs) || diffs.length === 0) return '';
  const parts: string[] = [];
  for (const fc of diffs as {
    name?: string;
    hunks?: { oldText: string; newText: string }[];
  }[]) {
    for (const h of fc.hunks ?? []) {
      parts.push(
        `--- replaced in ${fc.name ?? 'the resume'}:\n${h.oldText}\n+++ with:\n${h.newText}`
      );
    }
  }
  return parts.length
    ? `\n\n[Edits you made in this turn — exact text, for your memory]\n${parts.join('\n\n')}`
    : '';
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { input, conversationId: existingConvId, projectUuid, model } = body;
    const phase1Step = body.phase1Step as Phase1Step | undefined;
    const phase2 = body.phase2 === true;
    const phase3 = body.phase3 === true;
    const phase4 = body.phase4 === true;

    if (!input || !projectUuid) {
      return NextResponse.json(
        { error: 'input and projectUuid are required' },
        { status: 400 }
      );
    }

    // No row is "not found"; a failed query is retried and then reported with
    // its real cause — never shown as a missing project.
    const project = await dbRead('project', () =>
      supabase
        .from('projects')
        .select('uuid, main_document, storage_folder, job_description')
        .eq('uuid', projectUuid)
        .maybeSingle()
    );

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // A request without a conversation id continues the project's existing
    // thread; a new thread is only ever created explicitly (the "+ New"
    // button posts to /api/llm/conversations). Creating one here on a missing
    // id used to split a single Phase run across several conversations, so
    // later steps could not see earlier decisions.
    let conversationId = existingConvId;
    if (!conversationId) {
      // A failed lookup must never open a second thread for the project.
      const latest = await dbRead('latest conversation', () =>
        supabase
          .from('conversations')
          .select('id')
          .eq('project_uuid', projectUuid)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      );
      conversationId = latest?.id ?? null;
    }
    if (!conversationId) {
      conversationId = uuidv4();
      await dbWrite('new conversation', () =>
        supabase.from('conversations').insert({
          id: conversationId,
          project_uuid: projectUuid,
          user_id: user.id,
        })
      );
    }

    const selectedModel = model || 'claude-opus-4-6';

    // The thread IS the agent's memory: a failed read aborts the turn rather
    // than running the agent with no history.
    const priorMessages = await dbRead('conversation history', () =>
      supabase
        .from('messages')
        .select('role, content, diffs_json')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
    );

    // File context: prefer the LIVE editor content the client sends — what the
    // user actually sees, including changes not yet auto-saved. Storage is only
    // the fallback for callers that send nothing. Reading Storage while the
    // editor was ahead (auto-save is debounced) made the agent quote text that
    // no longer existed, so its SEARCH blocks silently failed to apply.
    const liveFiles = (body.fileContents ?? {}) as Record<string, unknown>;
    const liveEntries = Object.entries(liveFiles).filter(
      (e): e is [string, string] => typeof e[1] === 'string'
    );

    const folder = project.storage_folder as string | null;
    const mainDoc = project.main_document as string;
    let fileContext: string;
    // Exact current text of the resume. It is held in the app's memory for the
    // call and exposed to the agent as the edit_resume / read_resume tools (see
    // EDITING THE RESUME in the prompt); the backend diffs it afterwards.
    let mainContent: string | null = null;
    if (liveEntries.length > 0) {
      fileContext = liveEntries
        .map(([path, content]) => `--- ${path} ---\n${content}`)
        .join('\n\n');
      mainContent = liveEntries.find(([p]) => p === mainDoc)?.[1] ?? null;
    } else {
      const files = await dbRead('project files', () =>
        supabase.from('project_files').select('path, content').eq('project_uuid', projectUuid)
      );
      // Main .tex comes from Storage (source of truth); fall back to the column.
      const storageTex = folder ? await downloadTex(folder) : null;
      fileContext = (files || [])
        .map((f) => {
          const content =
            storageTex != null && f.path === project.main_document
              ? storageTex
              : f.content;
          return `--- ${f.path} ---\n${content}`;
        })
        .join('\n\n');
      mainContent =
        storageTex ??
        (files || []).find((f) => f.path === mainDoc)?.content ??
        null;
    }

    const corpusSections = await fetchCorpus(user.id);
    const corpusText = formatCorpus(corpusSections);
    const corpusContext = corpusText ? `\n\n${corpusText}` : '';

    // Target job description the user is tailoring to (Storage, fall back to column).
    const jdText =
      (folder ? await downloadJD(folder) : null) ??
      (project.job_description as string | null) ??
      '';
    const jdContext = jdText.trim()
      ? `\n\n=== TARGET JOB DESCRIPTION (the user is tailoring the resume to this) ===\n${jdText.trim()}`
      : '';

    const phase1Context = phase1Step ? `\n\n${buildPhase1Block(phase1Step)}` : '';
    // The client counts the items already proposed, so the item number the
    // agent must put on its first line is mechanical.
    const phase2Item = Number(body.phase2Item) || 0;
    const phase2Context = phase2
      ? `\n\n${buildPhase2Block()}${phase2Item > 0 ? `\n\n${buildPhase2ItemNote(phase2Item)}` : ''}`
      : '';
    // Proposals still pending in the editor (Phase 1 / Phase 2 turns): the
    // agent sees them in the live resume and must not take them for accepted.
    const pendingRaw = Array.isArray(body.pendingChanges) ? (body.pendingChanges as unknown[]) : [];
    const pending = pendingRaw
      .filter(
        (p): p is { originalText: string; newText: string } =>
          !!p && typeof (p as { originalText?: unknown }).originalText === 'string' &&
          typeof (p as { newText?: unknown }).newText === 'string'
      )
      .slice(0, 5);
    const pendingContext =
      (phase1Step || phase2) && pending.length > 0
        ? `\n\n${buildPendingProposalNote(pending, phase2 && phase2Item > 1 ? phase2Item - 1 : undefined)}`
        : '';
    const phase3Context = phase3 ? `\n\n${buildPhase3Block()}` : '';
    const phase4Context = phase4 ? `\n\n${buildPhase4Block()}` : '';

    const resumeFileNote =
      mainContent != null
        ? `\n\nRESUME: "${mainDoc}" is loaded into your read_resume / edit_resume tools — make every change through edit_resume (see EDITING THE RESUME).`
        : '';

    const systemWithContext = `${SYSTEM_PROMPT}${jdContext}${corpusContext}\n\nThe user's current project files:\n${fileContext}${resumeFileNote}${phase1Context}${phase2Context}${pendingContext}${phase3Context}${phase4Context}`;

    const messages = [
      ...(priorMessages || []).map((m) => ({
        role: m.role as 'user' | 'assistant',
        content:
          m.role === 'assistant'
            ? `${m.content}${renderEdits(m.diffs_json)}`
            : m.content,
      })),
      { role: 'user' as const, content: input },
    ];

    const cliResult = await callClaude({
      systemPrompt: systemWithContext,
      messages,
      model: selectedModel,
      files: mainContent != null ? [{ name: mainDoc, content: mainContent }] : [],
      appUrl: `http://${request.headers.get('host') ?? 'localhost:3000'}`,
      signal: request.signal,
    });

    // The thread may have been deleted while the agent was running ("+ New"
    // stops the run). A reply whose thread is gone is discarded entirely:
    // no Storage write, no messages, nothing for the client to apply.
    // Only a CONFIRMED missing thread discards the reply; a failed check keeps it.
    let threadStillExists: { id: string } | null = { id: conversationId };
    try {
      threadStillExists = await dbRead('thread check', () =>
        supabase.from('conversations').select('id').eq('id', conversationId).maybeSingle()
      );
    } catch (e) {
      console.error('Thread check failed; keeping the reply:', e);
    }
    if (!threadStillExists) {
      return NextResponse.json({
        status: 'discarded',
        conversationId,
        response: { text: '', diffs: [], fileChanges: [] },
      });
    }

    // Persist the agent's edit here as well (Storage + backup column). The
    // client shows it as Keep/Undo and auto-saves too, but if the laptop is
    // closed or the connection drops before the reply arrives, the history
    // would say the change was made while the resume still lacked it.
    const agentEdit = cliResult.fileChanges[0];
    if (agentEdit && folder) {
      // Land the agent's hunks onto the resume as currently SAVED — never
      // overwrite it with the agent's whole copy: the editor may have moved on
      // while the agent ran (a Keep/Undo, a typed fix). A hunk whose text is
      // gone is left to the client, which judges it against the live editor.
      const saved = (await downloadTex(folder)) ?? agentEdit.before;
      const merged = mergeAgentEdit(saved, agentEdit.hunks);
      if (merged.applied > 0 && merged.content !== saved) {
        await uploadTex(folder, merged.content);
        await dbWrite('resume mirror', () =>
          supabase
            .from('project_files')
            .update({
              content: merged.content,
              size: Buffer.byteLength(merged.content),
              updated_at: new Date().toISOString(),
            })
            .eq('project_uuid', projectUuid)
            .eq('path', mainDoc)
        );
      }
      if (merged.skipped > 0) {
        console.log(`[chat] ${merged.skipped} hunk(s) not persisted server-side (that text changed meanwhile); left to the editor`);
      }
    }

    // What this turn cost, kept with the reply: wall-clock time, the API's
    // share of it, model rounds (tool calls) and tokens — from the CLI's report.
    const agentMeta = {
      durationMs: cliResult.durationMs,
      apiMs: cliResult.apiMs,
      numTurns: cliResult.numTurns,
      inputTokens: cliResult.inputTokens,
      outputTokens: cliResult.outputTokens,
    };
    console.log(
      `[chat] turn done in ${(cliResult.durationMs / 1000).toFixed(1)}s (api ${(cliResult.apiMs / 1000).toFixed(1)}s, ${cliResult.numTurns} rounds, ${cliResult.inputTokens} in / ${cliResult.outputTokens} out)`
    );

    const userMsgId = uuidv4();
    // Both messages are the run's memory: a failed insert is retried, then
    // reported — never silently dropped.
    await dbWrite('user message', () =>
      supabase.from('messages').insert({
        id: userMsgId,
        conversation_id: conversationId,
        role: 'user',
        content: input,
        model: selectedModel,
      })
    );

    const assistantMsgId = uuidv4();
    await dbWrite('assistant message', () =>
      supabase.from('messages').insert({
        id: assistantMsgId,
        conversation_id: conversationId,
        role: 'assistant',
        content: cliResult.text,
        model: selectedModel,
        agent_meta: agentMeta,
        // The exact edits of this turn — replayed into later turns' history.
        diffs_json: cliResult.fileChanges.map((fc) => ({
          name: fc.name,
          hunks: fc.hunks,
        })),
      })
    );

    await supabase
      .from('conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', conversationId);

    // The stored assistant message id: a Phase 3 run is keyed by its kickoff message.
    const requestId = assistantMsgId;

    return NextResponse.json({
      status: 'completed',
      requestId,
      conversationId,
      agentMeta,
      response: {
        text: cliResult.text,
        diffs: [],
        // Exact before/after diff of the resume file the agent edited in place.
        fileChanges: cliResult.fileChanges,
      },
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Internal server error';
    console.error('Chat API error:', e);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
