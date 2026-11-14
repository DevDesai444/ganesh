import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('corpus_sections')
    .select('id, category, name, link, instruction, column_letter, bullets, additional_details, column_order')
    .eq('user_id', user.id)
    .order('column_order', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ sections: data || [] });
}
