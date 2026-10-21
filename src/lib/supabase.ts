import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export const supabase = createClient(supabaseUrl, supabaseKey);

const DEFAULT_USER_ID = '00000000-0000-0000-0000-000000000001';

export async function getSessionUser() {
  return {
    id: DEFAULT_USER_ID,
    email: '',
    displayName: 'Dev',
    avatar: null,
    isAnonymous: false,
  };
}
