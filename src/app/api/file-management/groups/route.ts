import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { v4 as uuidv4 } from 'uuid';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: groups, error } = await supabase
      .from('file_groups')
      .select('id, name, parent_id, user_id, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return NextResponse.json({
      groups: (groups ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        parentId: g.parent_id,
        userId: g.user_id,
        createdAt: g.created_at,
      })),
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const name = body.name;
    if (!name) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const id = uuidv4();
    const { error: insertError } = await supabase
      .from('file_groups')
      .insert({ id, name, parent_id: body.parent_id || null, user_id: user.id });

    if (insertError) throw insertError;

    const { data: group } = await supabase
      .from('file_groups')
      .select('id, name, parent_id, user_id, created_at')
      .eq('id', id)
      .single();

    return NextResponse.json({
      group: {
        id: group!.id,
        name: group!.name,
        parentId: group!.parent_id,
        userId: group!.user_id,
        createdAt: group!.created_at,
      },
    }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
