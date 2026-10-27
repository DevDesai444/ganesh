import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { downloadTex } from '@/lib/storage';

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<'/api/projects/[uuid]/export'>
) {
  try {
    const { uuid } = await ctx.params;
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: project } = await supabase
      .from('projects')
      .select('title, main_document, storage_folder')
      .eq('uuid', uuid)
      .eq('owner_id', user.id)
      .single();

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const { data: files } = await supabase
      .from('project_files')
      .select('name, path, content, mime_type')
      .eq('project_uuid', uuid);

    if (!files || files.length === 0) {
      return NextResponse.json({ status: 'empty-project' });
    }

    // Main .tex content comes from Storage (source of truth); fall back to the column.
    const folder = project.storage_folder as string | null;
    const storageTex = folder ? await downloadTex(folder) : null;

    return NextResponse.json({
      projectTitle: project.title,
      files: files.map((f) => ({
        name: f.name,
        path: f.path,
        content:
          storageTex != null && f.path === project.main_document
            ? storageTex
            : f.content,
        mimeType: f.mime_type,
      })),
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
