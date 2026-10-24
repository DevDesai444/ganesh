import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/supabase';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'No active session' }, { status: 401 });
    }
    return NextResponse.json({
      user,
      workspace: 'personal',
      plan: 'free',
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
