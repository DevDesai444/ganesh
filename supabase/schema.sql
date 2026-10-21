-- Ganesh: Supabase Schema
-- Run this in Supabase Dashboard → SQL Editor

-- File groups (created first due to foreign key from projects)
CREATE TABLE IF NOT EXISTS file_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  parent_id UUID REFERENCES file_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT 'Anonymous',
  password_hash TEXT,
  avatar TEXT,
  is_anonymous BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Add foreign key to file_groups after users exists
ALTER TABLE file_groups ADD CONSTRAINT fk_file_groups_user FOREIGN KEY (user_id) REFERENCES users(id);

-- Sessions
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Projects
CREATE TABLE IF NOT EXISTS projects (
  uuid UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL DEFAULT 'Untitled',
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  main_document TEXT NOT NULL DEFAULT 'main.tex',
  owner_id UUID NOT NULL REFERENCES users(id),
  group_id UUID REFERENCES file_groups(id) ON DELETE SET NULL,
  job_description TEXT DEFAULT '',
  -- Storage folder for this resume: resumes/{storage_folder}/{storage_folder}.tex + …JD.txt
  storage_folder TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_edited_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Project files
CREATE TABLE IF NOT EXISTS project_files (
  uuid UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_uuid UUID NOT NULL REFERENCES projects(uuid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'text/x-latex',
  size INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_uuid UUID NOT NULL REFERENCES projects(uuid) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Messages
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT,
  diffs_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- User preferences
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id),
  editor_font_size INTEGER NOT NULL DEFAULT 14,
  vim_mode BOOLEAN NOT NULL DEFAULT false,
  disable_word_wrap BOOLEAN NOT NULL DEFAULT false,
  disable_sticky_scroll BOOLEAN NOT NULL DEFAULT false,
  editor_spellcheck_enabled BOOLEAN NOT NULL DEFAULT true,
  editor_spellcheck_words JSONB NOT NULL DEFAULT '[]'::jsonb,
  theme TEXT NOT NULL DEFAULT 'dark'
);

-- Collaborators
CREATE TABLE IF NOT EXISTS collaborators (
  project_uuid UUID NOT NULL REFERENCES projects(uuid) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'editor',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_uuid, user_id)
);

-- Disable RLS on all tables (single-user dev mode)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaborators ENABLE ROW LEVEL SECURITY;

-- Allow all operations via anon key (dev mode policies)
CREATE POLICY "Allow all for anon" ON users FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON sessions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON projects FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON project_files FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON file_groups FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON conversations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON messages FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON user_preferences FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON collaborators FOR ALL USING (true) WITH CHECK (true);

-- Seed default dev user
INSERT INTO users (id, email, display_name, is_anonymous)
VALUES ('00000000-0000-0000-0000-000000000001', 'dev@ganesh.local', 'Dev', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO user_preferences (user_id)
VALUES ('00000000-0000-0000-0000-000000000001')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO sessions (id, user_id, expires_at)
VALUES ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', now() + interval '1 year')
ON CONFLICT (id) DO NOTHING;

-- Storage: each resume is a folder in the "resumes" bucket holding
-- {folder}/{folder}.tex and {folder}/{folder}JD.txt. The anon/publishable key
-- needs an RLS policy on storage.objects to read/write within the bucket.
INSERT INTO storage.buckets (id, name, public)
VALUES ('resumes', 'resumes', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "resumes anon all" ON storage.objects;
CREATE POLICY "resumes anon all" ON storage.objects
  FOR ALL TO anon, authenticated
  USING (bucket_id = 'resumes') WITH CHECK (bucket_id = 'resumes');

-- ---------------------------------------------------------------------------
-- Later additions (idempotent: safe to run on an existing project)
-- ---------------------------------------------------------------------------

-- The user's corpus: one row per experience or project column of the bullet
-- spreadsheet; bullets and additional details are [{ref, text}] arrays.
CREATE TABLE IF NOT EXISTS corpus_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK (category IN ('experience', 'project')),
  name TEXT NOT NULL,
  link TEXT,
  instruction TEXT,
  column_letter TEXT,
  bullets JSONB NOT NULL DEFAULT '[]'::jsonb,
  additional_details JSONB NOT NULL DEFAULT '[]'::jsonb,
  column_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE corpus_sections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for anon" ON corpus_sections;
CREATE POLICY "Allow all for anon" ON corpus_sections FOR ALL USING (true) WITH CHECK (true);

-- Per-turn agent cost kept with each reply (duration, API share, rounds, tokens).
ALTER TABLE messages ADD COLUMN IF NOT EXISTS agent_meta JSONB;

-- Phase 3 runs are server-side jobs keyed by the kickoff message; every agent's
-- outcome and the user's Keep/Undo decision are persisted so a reload or a
-- second tab follows the same run instead of dispatching again.
CREATE TABLE IF NOT EXISTS phase3_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  project_uuid UUID NOT NULL,
  kickoff_message_id UUID NOT NULL UNIQUE,
  user_id TEXT,
  model TEXT NOT NULL,
  app_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  total INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  summary_message_id UUID,
  completion_kind TEXT,
  completion_recorded_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS phase3_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES phase3_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  task TEXT NOT NULL,
  context TEXT,
  system_prompt TEXT,
  corpus JSONB,
  status TEXT NOT NULL DEFAULT 'queued',
  result TEXT,
  hunks JSONB,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  review TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  UNIQUE (run_id, position)
);
CREATE INDEX IF NOT EXISTS phase3_agents_run_status_idx ON phase3_agents (run_id, status);
ALTER TABLE phase3_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE phase3_agents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for anon" ON phase3_runs;
DROP POLICY IF EXISTS "Allow all for anon" ON phase3_agents;
CREATE POLICY "Allow all for anon" ON phase3_runs FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all for anon" ON phase3_agents FOR ALL USING (true) WITH CHECK (true);
GRANT ALL ON corpus_sections, phase3_runs, phase3_agents TO anon, authenticated, service_role;
