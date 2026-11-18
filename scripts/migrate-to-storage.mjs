// One-time migration: copy each existing resume's .tex + JD from the DB columns
// into Supabase Storage folders ({folder}/{folder}.tex, {folder}/{folder}JD.txt)
// and set projects.storage_folder. Idempotent — skips rows already migrated.
//
//   node --env-file=.env.local scripts/migrate-to-storage.mjs
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (run with --env-file=.env.local)");
  process.exit(1);
}
const supabase = createClient(url, key);
const BUCKET = "resumes";

function sanitize(title) {
  const c = (title || "").trim().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return c || "resume";
}

const { data: projects, error: pErr } = await supabase
  .from("projects")
  .select("uuid, title, job_description, main_document, storage_folder");
if (pErr) {
  console.error("Failed to load projects:", pErr.message);
  process.exit(1);
}

const taken = new Set(projects.filter((p) => p.storage_folder).map((p) => p.storage_folder));
function unique(base) {
  if (!taken.has(base)) { taken.add(base); return base; }
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  const f = `${base}-${n}`;
  taken.add(f);
  return f;
}

let migrated = 0, skipped = 0, failed = 0;
for (const p of projects) {
  if (p.storage_folder) { skipped++; continue; }

  const { data: files } = await supabase
    .from("project_files")
    .select("path, content")
    .eq("project_uuid", p.uuid);
  const main = (files || []).find((f) => f.path === p.main_document) || (files || [])[0];
  const content = main?.content || "";
  const folder = unique(sanitize(p.title));

  const up1 = await supabase.storage.from(BUCKET).upload(`${folder}/${folder}.tex`, content, {
    contentType: "text/x-latex", upsert: true, cacheControl: "0",
  });
  const up2 = await supabase.storage.from(BUCKET).upload(`${folder}/${folder}JD.txt`, p.job_description || "", {
    contentType: "text/plain", upsert: true, cacheControl: "0",
  });
  if (up1.error || up2.error) {
    console.error(`UPLOAD FAIL "${p.title}": ${up1.error?.message || ""} ${up2.error?.message || ""}`);
    failed++;
    continue;
  }

  const { error: uErr } = await supabase.from("projects").update({ storage_folder: folder }).eq("uuid", p.uuid);
  if (uErr) {
    console.error(`DB UPDATE FAIL "${p.title}": ${uErr.message}`);
    failed++;
    continue;
  }
  console.log(`migrated "${p.title}" -> ${folder}/ (${content.length} chars tex, ${(p.job_description || "").length} chars JD)`);
  migrated++;
}

console.log(`\nDone. migrated=${migrated} skipped=${skipped} failed=${failed}`);
