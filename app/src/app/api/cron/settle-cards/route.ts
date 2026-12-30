import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServiceClient, isServerSupabaseConfigured } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * D-108: 카드 하루 일괄 정산 라우트.
 * 07:00 UTC = 16:00 KST — 일반 리그 카드 하루(전날 16:00 ~ 오늘 16:00)가 끝나는 시각.
 * 정산 시각(일반 D+1 15:00 KST, 타임머신 하루의 1/3)이 지났고 아직 정산하지 않은 카드 하루를 모아 정산한다.
 */
function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return (req.headers.get('authorization') ?? '') === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  try {
    const sb = getSupabaseServiceClient();
    const { data, error } = await sb.rpc('settle_due_cards', { p_limit: 200 });
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, result: data ?? {} });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
