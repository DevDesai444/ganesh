import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const body = await request.json();

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.bullets !== undefined) updates.bullets = body.bullets;
  if (body.additional_details !== undefined) updates.additional_details = body.additional_details;
  if (body.instruction !== undefined) updates.instruction = body.instruction;
  if (body.name !== undefined) updates.name = body.name;
  if (body.link !== undefined) updates.link = body.link;

  const { data, error } = await supabase
    .from('corpus_sections')
    .update(updates)
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ section: data });
}
