import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServiceClient, isServerSupabaseConfigured } from '@/lib/supabase/server';
import { runPriceSync } from '@/lib/cron/sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** 05:00 UTC = 14:00 KST (T+1 시세 반영 이후, 16:00 KST 카드 교체 전) */
const SCHEDULE_NOTE = '0 5 * * *';

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get('authorization') ?? '';
  return auth === `Bearer ${secret}`;
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function writeErrorLog(message: string) {
  try {
    const sb = getSupabaseServiceClient();
    await sb.from('price_sync_logs').insert({
      bas_dt: null,
      status: 'error',
      row_count: 0,
      run_by: 'cron',
      message,
    });
  } catch {
    // 기록 실패가 응답을 덮지 않게 한다
  }
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }

  // D-109: 특정 기준일(YYYY-MM-DD)만 실행하는 수동 배치
  const dateParam = req.nextUrl.searchParams.get('date');
  if (dateParam != null) {
    const date = dateParam.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      return NextResponse.json({ ok: false, error: 'bad_date' }, { status: 400 });
    }
    if (`${new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10)}` !== date) {
      return NextResponse.json({ ok: false, error: 'bad_date' }, { status: 400 });
    }
    try {
      const result = await runPriceSync({ date });
      return NextResponse.json({ ...result, schedule: SCHEDULE_NOTE }, { status: result.ok ? 200 : 500 });
    } catch (e) {
      const message = errMessage(e);
      await writeErrorLog(message);
      return NextResponse.json({ ok: false, error: message }, { status: 500 });
    }
  }

  try {
    const result = await runPriceSync({ date: null });
    return NextResponse.json({ ...result, schedule: SCHEDULE_NOTE }, { status: result.ok ? 200 : 500 });
  } catch (e) {
    const message = errMessage(e);
    await writeErrorLog(message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
