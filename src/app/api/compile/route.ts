import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';
import { downloadTex } from '@/lib/storage';
import { writeFile, mkdir, readFile, rm, access } from 'fs/promises';
import { join } from 'path';
import { tmpdir, homedir } from 'os';
import { randomUUID } from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

// TinyTeX binaries: override with TINYTEX_BIN; defaults to the per-user TinyTeX install on macOS.
const TINYTEX_BIN = process.env.TINYTEX_BIN ?? join(homedir(), 'Library', 'TinyTeX', 'bin', 'universal-darwin');

function detectEngine(texContent: string): string {
  const match = texContent.match(/^%\s*!TEX\s+program\s*=\s*(\S+)/im);
  if (match) {
    const engine = match[1].toLowerCase();
    if (['xelatex', 'lualatex', 'pdflatex', 'latex'].includes(engine)) {
      return engine;
    }
  }
  return 'pdflatex';
}

const COMPILE_TIMEOUT_MS = 60000;

async function describeLatexFailure(workDir: string, docPath: string, err: unknown): Promise<string> {
  const e = (err ?? {}) as { killed?: boolean; stdout?: string; stderr?: string; message?: string };
  if (e.killed) {
    return `LaTeX did not finish within ${COMPILE_TIMEOUT_MS / 1000}s and was stopped (the machine may be busy).`;
  }
  let log = '';
  try {
    log = await readFile(join(workDir, docPath.replace(/\.tex$/, '.log')), 'utf-8');
  } catch {
    /* no log: fall back to the process output */
  }
  const lines = log.split('\n');
  const blocks: string[] = [];
  for (let i = 0; i < lines.length && blocks.length < 3; i++) {
    const line = lines[i];
    if (!/^!/.test(line) && !/^[^:\n]+\.tex:\d+:/.test(line)) continue;
    // The message, then its context up to the "l.<n>" line that quotes the source.
    const block = [line];
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
      block.push(lines[j]);
      if (/^l\.\d+/.test(lines[j])) break;
    }
    blocks.push(block.filter((l) => l.trim()).join('\n'));
    i += block.length - 1;
  }
  if (blocks.length > 0) return blocks.join('\n\n');
  const tail = (e.stdout || '').trim().split('\n').slice(-15).join('\n').trim();
  return tail || (e.stderr || '').trim() || e.message || 'LaTeX compilation failed';
}

export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { projectUuid, mainDocument } = body;

    if (!projectUuid) {
      return NextResponse.json({ error: 'projectUuid is required' }, { status: 400 });
    }

    const { data: project } = await supabase
      .from('projects')
      .select('uuid, main_document, storage_folder')
      .eq('uuid', projectUuid)
      .eq('owner_id', user.id)
      .single();

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const { data: files } = await supabase
      .from('project_files')
      .select('path, content')
      .eq('project_uuid', projectUuid);

    const docPath = mainDocument || project.main_document;
    const folder = project.storage_folder as string | null;
    const storageTex = folder ? await downloadTex(folder) : null;

    // Files to write: auxiliary files from the DB, main .tex from Storage (source of truth).
    const toWrite = new Map<string, string>();
    for (const file of files || []) toWrite.set(file.path, file.content);
    if (storageTex != null) toWrite.set(docPath, storageTex);

    if (toWrite.size === 0) {
      return NextResponse.json({ error: 'No files in project' }, { status: 400 });
    }

    const workDir = join(tmpdir(), `ganesh-compile-${randomUUID()}`);
    await mkdir(workDir, { recursive: true });

    try {
      for (const [path, content] of toWrite) {
        const filePath = join(workDir, path);
        const fileDir = join(filePath, '..');
        await mkdir(fileDir, { recursive: true });
        await writeFile(filePath, content, 'utf-8');
      }

      const texFile = join(workDir, docPath);
      const texContent = await readFile(texFile, 'utf-8');
      const engine = detectEngine(texContent);

      const latexmkPath = join(TINYTEX_BIN, 'latexmk');
      const engineFlag = engine === 'xelatex' ? '-xelatex'
        : engine === 'lualatex' ? '-lualatex'
        : '-pdf';

      try {
        await execFileAsync(latexmkPath, [
          engineFlag,
          '-interaction=nonstopmode',
          '-halt-on-error',
          '-file-line-error',
          '-synctex=1',
          '-output-directory=' + workDir,
          texFile,
        ], {
        cwd: workDir,
        timeout: COMPILE_TIMEOUT_MS,
        env: {
          ...process.env,
          PATH: `${TINYTEX_BIN}:${process.env.PATH}`,
        },
      });
      } catch (err) {
        // latexmk's stderr is only its generic sign-off ("Sometimes, the -f
        // option can be used…"); the error that actually stopped the run is in
        // the .log, as file:line: message plus the offending line. Show that.
        const details = await describeLatexFailure(workDir, docPath, err);
        return NextResponse.json(
          { error: 'LaTeX compilation failed', details },
          { status: 422 }
        );
      }

      const pdfName = docPath.replace(/\.tex$/, '.pdf');
      const pdfPath = join(workDir, pdfName);
      const synctexName = docPath.replace(/\.tex$/, '.synctex.gz');
      const synctexPath = join(workDir, synctexName);

      const pdfBuffer = await readFile(pdfPath);
      const pdfBase64 = pdfBuffer.toString('base64');

      let synctexBase64 = '';
      try {
        await access(synctexPath);
        const synctexBuffer = await readFile(synctexPath);
        synctexBase64 = synctexBuffer.toString('base64');
      } catch {
        // synctex file may not exist if engine doesn't support it
      }

      return NextResponse.json({
        pdf: pdfBase64,
        synctex: synctexBase64,
      });
    } finally {
      rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
