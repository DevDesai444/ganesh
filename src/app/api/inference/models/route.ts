import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    models: [
      {
        id: 'claude-opus-4-6',
        name: 'Claude Opus 4.6',
        description: 'Latest and most capable',
      },
      {
        id: 'claude-opus-4-7',
        name: 'Claude Opus 4.7',
        description: 'Most capable',
      },
    ],
  });
}
