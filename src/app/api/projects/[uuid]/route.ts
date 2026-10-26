import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import {
  uploadTex,
  downloadTex,
  uploadJD,
  downloadJD,
  sanitizeFolder,
  uniqueFolder,
  moveFolder,
  deleteFolder,
} from '@/lib/storage';

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<'/api/projects/[uuid]'>
) {
  try {
    const { uuid } = await ctx.params;
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: project } = await supabase
      .from('projects')
      .select('*')
      .eq('uuid', uuid)
      .eq('owner_id', user.id)
      .single();

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const { data: files } = await supabase
      .from('project_files')
      .select('*')
      .eq('project_uuid', uuid);

    // Source content from Storage (source of truth); fall back to the column.
    const folder = project.storage_folder as string | null;
    const texContent = folder ? await downloadTex(folder) : null;
    const jd = folder ? await downloadJD(folder) : null;

    return NextResponse.json({
      project: {
        uuid: project.uuid,
        title: project.title,
        description: project.description,
        status: project.status,
        mainDocument: project.main_document,
        jobDescription: jd ?? project.job_description,
        ownerId: project.owner_id,
        groupId: project.group_id,
        fileUuids: (files || []).map((f) => f.uuid),
        createdAt: project.created_at,
        updatedAt: project.updated_at,
        lastEditedAt: project.last_edited_at,
      },
      files: (files || []).map((f) => ({
        uuid: f.uuid,
        projectUuid: f.project_uuid,
        name: f.name,
        path: f.path,
        content:
          texContent != null && f.path === project.main_document
            ? texContent
            : f.content,
        mimeType: f.mime_type,
        size: f.size,
        createdAt: f.created_at,
        updatedAt: f.updated_at,
      })),
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<'/api/projects/[uuid]'>
) {
  try {
    const { uuid } = await ctx.params;
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();

    const { data: existing } = await supabase
      .from('projects')
      .select('uuid, storage_folder, main_document')
      .eq('uuid', uuid)
      .eq('owner_id', user.id)
      .single();

    if (!existing) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const folder = existing.storage_folder as string | null;

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = { updated_at: now };
    if (body.title !== undefined) updates.title = body.title;
    if (body.description !== undefined) updates.description = body.description;
    if (body.main_document !== undefined) updates.main_document = body.main_document;
    if (body.group_id !== undefined) updates.group_id = body.group_id;
    if (body.job_description !== undefined) updates.job_description = body.job_description;

    // Rename: when the title changes, rename the Storage folder + both files to
    // match, and update the pointer row. Writes below use the new folder.
    let effectiveFolder = folder;
    if (body.title !== undefined && folder) {
      const newBase = sanitizeFolder(String(body.title));
      if (newBase && newBase !== folder) {
        const newFolder = await uniqueFolder(newBase);
        await moveFolder(folder, newFolder);
        updates.storage_folder = newFolder;
        updates.main_document = `${newFolder}.tex`;
        await supabase
          .from('project_files')
          .update({ name: `${newFolder}.tex`, path: `${newFolder}.tex` })
          .eq('project_uuid', uuid)
          .eq('path', existing.main_document);
        effectiveFolder = newFolder;
      }
    }

    // JD → Storage (source of truth), mirrored to the column above as backup.
    if (body.job_description !== undefined && effectiveFolder) {
      await uploadJD(effectiveFolder, String(body.job_description ?? ''));
    }

    if (body.files && Array.isArray(body.files)) {
      updates.last_edited_at = now;
      // Mirror to the content column (backup).
      await Promise.all(
        body.files.map((f: { uuid: string; content: string }) =>
          supabase
            .from('project_files')
            .update({ content: f.content, size: Buffer.byteLength(f.content), updated_at: now })
            .eq('uuid', f.uuid)
            .eq('project_uuid', uuid)
        )
      );
      // Write the main .tex to Storage (source of truth).
      if (effectiveFolder) {
        const { data: rows } = await supabase
          .from('project_files')
          .select('uuid, path')
          .eq('project_uuid', uuid);
        const mainRow = (rows || []).find(
          (r) => r.path === existing.main_document
        );
        const mainFile = mainRow
          ? body.files.find(
              (f: { uuid: string }) => f.uuid === mainRow.uuid
            )
          : body.files[0];
        if (mainFile) await uploadTex(effectiveFolder, mainFile.content);
      }
    }

    await supabase
      .from('projects')
      .update(updates)
      .eq('uuid', uuid)
      .eq('owner_id', user.id);

    const { data: project } = await supabase
      .from('projects')
      .select('*')
      .eq('uuid', uuid)
      .single();

    return NextResponse.json({
      project: {
        uuid: project!.uuid,
        title: project!.title,
        description: project!.description,
        status: project!.status,
        mainDocument: project!.main_document,
        jobDescription: project!.job_description,
        ownerId: project!.owner_id,
        groupId: project!.group_id,
        createdAt: project!.created_at,
        updatedAt: project!.updated_at,
        lastEditedAt: project!.last_edited_at,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  ctx: RouteContext<'/api/projects/[uuid]'>
) {
  try {
    const { uuid } = await ctx.params;
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Grab the Storage folder before the row is gone.
    const { data: proj } = await supabase
      .from('projects')
      .select('storage_folder')
      .eq('uuid', uuid)
      .eq('owner_id', user.id)
      .single();

    const { data } = await supabase
      .from('projects')
      .delete()
      .eq('uuid', uuid)
      .eq('owner_id', user.id)
      .select('uuid');

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // Remove the resume's Storage folder (both files) so nothing is orphaned.
    if (proj?.storage_folder) {
      await deleteFolder(proj.storage_folder as string);
    }

    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
