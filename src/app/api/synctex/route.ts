import { NextResponse } from 'next/server';
import { writeFile, mkdir, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir, homedir } from 'os';
import { randomUUID } from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
// TinyTeX binaries: override with TINYTEX_BIN; defaults to the per-user TinyTeX install on macOS.
const TINYTEX_BIN = process.env.TINYTEX_BIN ?? join(homedir(), 'Library', 'TinyTeX', 'bin', 'universal-darwin');

export async function POST(request: Request) {
  const body = await request.json();
  const { synctexData, page, x, y, pdfName } = body;

  if (!synctexData || page == null || x == null || y == null) {
    return NextResponse.json(
      { error: 'synctexData, page, x, and y are required' },
      { status: 400 }
    );
  }

  const workDir = join(tmpdir(), `ganesh-synctex-${randomUUID()}`);
  await mkdir(workDir, { recursive: true });

  try {
    const baseName = (pdfName || 'main').replace(/\.pdf$/, '');
    const synctexBuffer = Buffer.from(synctexData, 'base64');
    await writeFile(join(workDir, `${baseName}.synctex.gz`), synctexBuffer);
    await writeFile(join(workDir, `${baseName}.pdf`), '');

    const synctexBin = join(TINYTEX_BIN, 'synctex');
    const roundedX = Math.round(Number(x));
    const roundedY = Math.round(Number(y));

    const { stdout, stderr } = await execFileAsync(synctexBin, [
      'edit',
      '-o',
      `${page}:${roundedX}:${roundedY}:${join(workDir, `${baseName}.pdf`)}`,
    ], {
      cwd: workDir,
      timeout: 5000,
    });

    if (stderr) {
      console.error('[synctex stderr]', stderr);
    }

    const lineMatch = stdout.match(/Line:(\d+)/);
    const inputMatch = stdout.match(/Input:(.+)/);
    const columnMatch = stdout.match(/Column:(-?\d+)/);

    let file = '';
    if (inputMatch) {
      const raw = inputMatch[1].trim();
      const base = raw.split('/').pop() || raw;
      file = base;
    }

    return NextResponse.json({
      file,
      line: lineMatch ? parseInt(lineMatch[1]) : 1,
      column: columnMatch ? Math.max(0, parseInt(columnMatch[1])) : 0,
    });
  } catch (err) {
    console.error('[synctex error]', err);
    return NextResponse.json({ file: '', line: 1, column: 0 });
  } finally {
    rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
