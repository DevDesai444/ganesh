-- Run this in the Supabase SQL Editor (Dashboard > SQL Editor > New Query)
-- This creates permissive RLS policies so the app can read/write all tables.
-- For production, replace these with proper user-scoped policies.

CREATE POLICY "allow_all" ON users FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON sessions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON projects FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON project_files FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON conversations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON messages FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON file_groups FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON user_preferences FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON collaborators FOR ALL USING (true) WITH CHECK (true);
