import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, verifyAdminSessionToken } from '@/lib/admin/session';
import { adminUnauthorizedResponse } from '@/lib/admin/http';
import { isServerSupabaseConfigured } from '@/lib/supabase/server';
import { runPriceSync } from '@/lib/cron/sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * D-109: BO에서 지정한 기준일(YYYY-MM-DD)의 배치를 수동으로 1회 실행한다.
 * - CRON_SECRET은 서버에서만 쓰고 브라우저로 내보내지 않는다.
 * - 이미 적재된 날짜는 중복 적재하지 않고 status = skipped_duplicate 로 돌려준다.
 */
export async function POST(req: NextRequest) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_COOKIE)?.value);
  if (!session) {
    // D-115: 쿠키 없음·30분 만료·위조 → 401 + Max-Age=0 만료 쿠키 정리
    return adminUnauthorizedResponse();
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const raw = typeof body.date === 'string' ? body.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return NextResponse.json({ ok: false, error: 'bad_date' }, { status: 400 });
  }
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    return NextResponse.json({ ok: false, error: 'bad_date' }, { status: 400 });
  }

  try {
    const result = await runPriceSync({ date: raw });
    return NextResponse.json({ ok: result.ok, result });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
