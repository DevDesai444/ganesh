import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';

export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<'/api/file-management/groups/[groupId]'>
) {
  try {
    const { groupId } = await ctx.params;
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    if (!body.name) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('file_groups')
      .update({ name: body.name })
      .eq('id', groupId)
      .eq('user_id', user.id)
      .select('id');

    if (error) throw error;

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    const { data: group } = await supabase
      .from('file_groups')
      .select('id, name, parent_id, user_id, created_at')
      .eq('id', groupId)
      .single();

    return NextResponse.json({
      group: {
        id: group!.id,
        name: group!.name,
        parentId: group!.parent_id,
        userId: group!.user_id,
        createdAt: group!.created_at,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  ctx: RouteContext<'/api/file-management/groups/[groupId]'>
) {
  try {
    const { groupId } = await ctx.params;
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data, error } = await supabase
      .from('file_groups')
      .delete()
      .eq('id', groupId)
      .eq('user_id', user.id)
      .select('id');

    if (error) throw error;

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Group not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
