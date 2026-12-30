import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServiceClient, isServerSupabaseConfigured } from '@/lib/supabase/server';
import {
  ADMIN_COOKIE,
  ADMIN_COOKIE_BASE_OPTIONS,
  ADMIN_LOGIN_BLOCK_MINUTES,
  ADMIN_LOGIN_MAX_FAIL,
  ADMIN_SESSION_MAX_AGE_SEC,
  createAdminSessionToken,
  safeEqualString,
} from '@/lib/admin/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 100);
  }
  const real = req.headers.get('x-real-ip')?.trim();
  return (real || 'unknown').slice(0, 100);
}

export async function POST(req: NextRequest) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) {
    return NextResponse.json(
      {
        ok: false,
        error: 'not_configured',
        message: 'ADMIN_PASSWORD 환경 변수가 설정되지 않았어요. Vercel 환경 변수에 추가해 주세요.',
      },
      { status: 503 },
    );
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: 'not_configured',
        message: 'SUPABASE_SERVICE_ROLE_KEY 환경 변수가 설정되지 않았어요. Vercel 환경 변수에 추가해 주세요.',
      },
      { status: 503 },
    );
  }

  let body: { password?: unknown; actor?: unknown } = {};
  try {
    body = (await req.json()) as { password?: unknown; actor?: unknown };
  } catch {
    body = {};
  }
  const password = typeof body.password === 'string' ? body.password : '';
  const actorRaw = typeof body.actor === 'string' ? body.actor.trim() : '';
  const actor = (actorRaw || 'admin').slice(0, 30);

  const ip = clientIp(req);
  const sb = getSupabaseServiceClient();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const { data: row } = await sb
    .from('admin_login_attempts')
    .select('ip,fail_count,last_failed_at,blocked_until')
    .eq('ip', ip)
    .maybeSingle();

  const blockedUntilMs = row?.blocked_until ? Date.parse(row.blocked_until as string) : 0;
  if (blockedUntilMs > now) {
    // 차단 중에는 비밀번호를 확인하지 않는다(S6)
    return NextResponse.json(
      { ok: false, error: 'blocked', blockedUntil: blockedUntilMs },
      { status: 429 },
    );
  }

  const blockExpired = blockedUntilMs > 0 && blockedUntilMs <= now;
  const lastFailedMs = row?.last_failed_at ? Date.parse(row.last_failed_at as string) : 0;
  const withinWindow = now - lastFailedMs <= ADMIN_LOGIN_BLOCK_MINUTES * 60 * 1000;
  const prevFail = blockExpired || !withinWindow ? 0 : Number(row?.fail_count ?? 0);

  if (!safeEqualString(password, adminPassword)) {
    const failCount = prevFail + 1;
    if (failCount >= ADMIN_LOGIN_MAX_FAIL) {
      const until = now + ADMIN_LOGIN_BLOCK_MINUTES * 60 * 1000;
      await sb.from('admin_login_attempts').upsert({
        ip,
        fail_count: 0,
        last_failed_at: nowIso,
        blocked_until: new Date(until).toISOString(),
      });
      return NextResponse.json(
        { ok: false, error: 'blocked', blockedUntil: until },
        { status: 429 },
      );
    }
    await sb.from('admin_login_attempts').upsert({
      ip,
      fail_count: failCount,
      last_failed_at: nowIso,
      blocked_until: null,
    });
    return NextResponse.json(
      { ok: false, error: 'wrong', remaining: ADMIN_LOGIN_MAX_FAIL - failCount },
      { status: 401 },
    );
  }

  // 성공: 실패 기록 초기화 + 서명된 세션 쿠키(30분 만료, D-062·D-115)
  await sb.from('admin_login_attempts').upsert({
    ip,
    fail_count: 0,
    last_failed_at: null,
    blocked_until: null,
  });

  const session = { actor, loggedInAt: nowIso };
  const token = createAdminSessionToken(session);
  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        error: 'not_configured',
        message: 'ADMIN_SESSION_SECRET(또는 ADMIN_PASSWORD)이 없어 세션 쿠키를 만들 수 없어요.',
      },
      { status: 503 },
    );
  }
  const res = NextResponse.json({ ok: true, session });
  res.cookies.set(ADMIN_COOKIE, token, {
    ...ADMIN_COOKIE_BASE_OPTIONS,
    // D-115: 30분(1,800초) 뒤 브라우저에서도 쿠키가 자동 만료된다(서버도 loggedInAt 30분 검증)
    maxAge: ADMIN_SESSION_MAX_AGE_SEC,
  });
  return res;
}
