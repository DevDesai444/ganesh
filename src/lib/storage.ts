import { supabase } from "@/lib/supabase";

// Each resume is a literal folder in this Storage bucket:
//   {folder}/{folder}.tex    -> the resume LaTeX
//   {folder}/{folder}JD.txt  -> the job description
export const BUCKET = "resumes";

export function texPath(folder: string): string {
  return `${folder}/${folder}.tex`;
}

export function jdPath(folder: string): string {
  return `${folder}/${folder}JD.txt`;
}

async function uploadText(
  path: string,
  content: string,
  contentType: string
): Promise<void> {
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, content, {
      contentType,
      upsert: true, // autosave overwrites the same key
      cacheControl: "0", // avoid stale reads right after a write
    });
  if (error) throw new Error(`Storage upload failed (${path}): ${error.message}`);
}

async function downloadText(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return await data.text();
}

export function uploadTex(folder: string, content: string): Promise<void> {
  return uploadText(texPath(folder), content, "text/x-latex");
}

export function downloadTex(folder: string): Promise<string | null> {
  return downloadText(texPath(folder));
}

export function uploadJD(folder: string, text: string): Promise<void> {
  return uploadText(jdPath(folder), text, "text/plain");
}

export function downloadJD(folder: string): Promise<string | null> {
  return downloadText(jdPath(folder));
}

// Turn a resume title into a safe Storage path segment.
export function sanitizeFolder(title: string): string {
  const cleaned = (title || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "resume";
}

// Make the folder name unique against existing projects.storage_folder.
export async function uniqueFolder(base: string): Promise<string> {
  const { data } = await supabase
    .from("projects")
    .select("storage_folder");
  const taken = new Set(
    (data || [])
      .map((r) => (r.storage_folder as string | null) || "")
      .filter(Boolean)
  );
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

// --- stubs for the later rename/delete menu ---

export async function moveFolder(oldFolder: string, newFolder: string): Promise<void> {
  const moves: [string, string][] = [
    [texPath(oldFolder), texPath(newFolder)],
    [jdPath(oldFolder), jdPath(newFolder)],
  ];
  for (const [from, to] of moves) {
    const { error } = await supabase.storage.from(BUCKET).move(from, to);
    // ignore "not found" so a missing JD/tex doesn't block the rename
    if (error && !/not found/i.test(error.message)) {
      throw new Error(`Storage move failed (${from} -> ${to}): ${error.message}`);
    }
  }
}

export async function deleteFolder(folder: string): Promise<void> {
  await supabase.storage.from(BUCKET).remove([texPath(folder), jdPath(folder)]);
}
