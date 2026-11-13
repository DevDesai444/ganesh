import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { v4 as uuidv4 } from 'uuid';

// Records a message in a thread without calling the agent. Used for results
// that are produced client-side (the Phase 3 sub-agent pass) so they become
// part of the thread's memory and the resume-on-reopen logic sees them.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const { conversationId, role, content } = body;
  if (
    typeof conversationId !== 'string' ||
    (role !== 'assistant' && role !== 'user') ||
    typeof content !== 'string'
  ) {
    return NextResponse.json(
      { error: 'conversationId, role (user|assistant) and content are required' },
      { status: 400 }
    );
  }

  const id = uuidv4();
  const { error } = await supabase.from('messages').insert({
    id,
    conversation_id: conversationId,
    role,
    content,
    model: typeof body.model === 'string' ? body.model : null,
    diffs_json: Array.isArray(body.diffs_json) ? body.diffs_json : [],
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await supabase
    .from('conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', conversationId);

  return NextResponse.json({ id });
}
