import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { v4 as uuidv4 } from 'uuid';

export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const fileId = request.headers.get('x-prism-file-id') || uuidv4();
    const fileName = request.headers.get('x-prism-file-name');
    const projectId = request.headers.get('x-prism-project-id');
    const contentType = request.headers.get('content-type') || 'application/octet-stream';

    if (!fileName || !projectId) {
      return NextResponse.json(
        { error: 'Missing required headers: x-prism-file-name, x-prism-project-id' },
        { status: 400 }
      );
    }

    const decodedName = decodeURIComponent(fileName);

    const { data: project } = await supabase
      .from('projects')
      .select('uuid')
      .eq('uuid', projectId)
      .eq('owner_id', user.id)
      .single();

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const body = await request.text();
    const size = Buffer.byteLength(body);

    const { error: upsertError } = await supabase
      .from('project_files')
      .upsert(
        {
          uuid: fileId,
          project_uuid: projectId,
          name: decodedName,
          path: decodedName,
          content: body,
          mime_type: contentType,
          size,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'uuid' }
      );

    if (upsertError) throw upsertError;

    await supabase
      .from('projects')
      .update({ last_edited_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('uuid', projectId);

    return NextResponse.json({
      file: {
        uuid: fileId,
        projectUuid: projectId,
        name: decodedName,
        path: decodedName,
        mimeType: contentType,
        size,
      },
    }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
