import { NextResponse } from 'next/server';
import { runtimeSql } from '@/db/client';
import { getAppEnv } from '@/shared/env';

export const runtime = 'nodejs';

export async function GET() {
  try {
    await runtimeSql`select 1`;
    return NextResponse.json({
      ok: true,
      db: 'ok',
      appEnv: getAppEnv(),
      llm: process.env.DEEPSEEK_API_KEY ? 'configured' : 'local-demo',
    });
  } catch (error) {
    console.error('[health]', error);
    return NextResponse.json({ ok: false, db: 'error' }, { status: 503 });
  }
}
