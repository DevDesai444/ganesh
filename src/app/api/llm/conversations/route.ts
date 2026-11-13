import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { v4 as uuidv4 } from 'uuid';

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { projectUuid, reset } = await request.json();
  if (!projectUuid) {
    return NextResponse.json({ error: 'projectUuid is required' }, { status: 400 });
  }

  // "+ New" means: forget this resume's chat memory entirely. Delete every
  // thread for the project (messages go with them — ON DELETE CASCADE), then
  // start one fresh thread. The resume's LaTeX is untouched.
  if (reset === true) {
    await supabase.from('conversations').delete().eq('project_uuid', projectUuid);
  }

  const conversationId = uuidv4();
  await supabase.from('conversations').insert({
    id: conversationId,
    project_uuid: projectUuid,
    user_id: user.id,
  });

  return NextResponse.json({ conversationId, messages: [] });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectUuid = searchParams.get('projectUuid');

  if (!projectUuid) {
    return NextResponse.json({ error: 'projectUuid is required' }, { status: 400 });
  }

  const { data: conversation } = await supabase
    .from('conversations')
    .select('id')
    .eq('project_uuid', projectUuid)
    .order('updated_at', { ascending: false })
    .limit(1)
    .single();

  if (!conversation) {
    return NextResponse.json({ conversationId: null, messages: [] });
  }

  const { data: messages } = await supabase
    .from('messages')
    .select('id, conversation_id, role, content, model, created_at, agent_meta')
    .eq('conversation_id', conversation.id)
    .order('created_at', { ascending: true });

  return NextResponse.json({
    conversationId: conversation.id,
    messages: (messages || []).map((m) => ({
      id: m.id,
      conversationId: m.conversation_id,
      role: m.role,
      content: m.content,
      model: m.model,
      createdAt: m.created_at,
      agentMeta: m.agent_meta ?? null,
      diffs: null,
    })),
  });
}
