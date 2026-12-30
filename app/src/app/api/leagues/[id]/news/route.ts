import { NextRequest, NextResponse } from 'next/server';
import {
  getSupabaseServiceClient,
  getUserIdFromAccessToken,
  isServerSupabaseConfigured,
} from '@/lib/supabase/server';
import { ensureNewsForDate } from '@/lib/news/ondemand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * D-116 타임머신 리그 과거 뉴스 온디맨드 조회·수집.
 *
 * GET /api/leagues/[id]/news[?date=YYYY-MM-DD]
 * - 인증: 참가자 Bearer 토큰(무토큰·무효 401, 비참가자 403, 미설정 503, 없는 리그 404).
 * - 타임머신 리그만(400 not_time_machine), 시작 전 400 not_started.
 * - 대상 날짜(bas_dt)는 해당 리그의 현재 가상 시세 기준일(tm_days 기준). 마감 리그는 마지막 가상일로 클램프한다.
 * - `?date=`가 있으면 그 리그 tm_days에 있는 날짜이면서 현재 가상일과 같거나 이전이어야 한다
 *   (없는 날짜 400 bad_date, 현재 가상일보다 뒤 400 future_date — 미래 날짜 스포일러 차단).
 * - 대상 종목은 리그 테마 종목 중 league_excluded_stocks를 뺀 최대 10종목.
 */
interface TmDayRow {
  seq: number;
  bas_dt: string;
}

interface LeagueRow {
  id: string;
  league_type: string;
  theme_id: string;
  started_at: string | null;
  closed_at: string | null;
  tm_trading_days: number | null;
  tm_day_minutes: number | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  const uid = await getUserIdFromAccessToken(token);
  if (!uid) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  const sb = getSupabaseServiceClient();

  const { data: league, error: leagueErr } = await sb
    .from('leagues')
    .select('id,league_type,theme_id,started_at,closed_at,tm_trading_days,tm_day_minutes')
    .eq('id', id)
    .maybeSingle();
  if (leagueErr) return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  if (!league) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  const l = league as LeagueRow;

  const { data: member } = await sb
    .from('league_members')
    .select('id')
    .eq('league_id', id)
    .eq('user_id', uid)
    .maybeSingle();
  if (!member) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });

  if (l.league_type !== 'time_machine') {
    return NextResponse.json({ ok: false, error: 'not_time_machine' }, { status: 400 });
  }
  if (!l.started_at) {
    return NextResponse.json({ ok: false, error: 'not_started' }, { status: 400 });
  }

  const { data: dayRows, error: dayErr } = await sb
    .from('tm_days')
    .select('seq,bas_dt')
    .eq('league_id', id)
    .order('seq', { ascending: true });
  if (dayErr) return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  const days = (dayRows ?? []) as TmDayRow[];
  if (days.length === 0) {
    return NextResponse.json({ ok: false, error: 'not_ready' }, { status: 400 });
  }

  // 현재 가상일 seq: 시작 시각부터 흐른 시간 ÷ 하루 길이 + 1. 마감 뒤에는 마지막 가상일로 클램프.
  const mins = l.tm_day_minutes ?? 5;
  const rawSeq = Math.floor((Date.now() - Date.parse(l.started_at)) / (mins * 60 * 1000)) + 1;
  const maxSeq = Math.min(l.tm_trading_days ?? days.length, days.length);
  const curSeq = Math.min(Math.max(rawSeq, 1), maxSeq);
  const currentDay = days.find((d) => d.seq === curSeq) ?? days[days.length - 1];

  const dateParam = req.nextUrl.searchParams.get('date');
  let targetDay: TmDayRow;
  if (dateParam != null && dateParam !== '') {
    if (!DATE_RE.test(dateParam)) {
      return NextResponse.json({ ok: false, error: 'bad_date' }, { status: 400 });
    }
    const found = days.find((d) => d.bas_dt === dateParam);
    if (!found) {
      return NextResponse.json({ ok: false, error: 'bad_date' }, { status: 400 });
    }
    if (found.seq > curSeq) {
      // 미래 날짜 스포일러 절대 차단
      return NextResponse.json({ ok: false, error: 'future_date' }, { status: 400 });
    }
    targetDay = found;
  } else {
    targetDay = currentDay;
  }

  // 대상 종목: 리그 테마 소속(최대 10종목) − 제외 종목
  const [stocksRes, excludedRes] = await Promise.all([
    sb.from('stocks').select('id,code,name').eq('theme_id', l.theme_id).order('code', { ascending: true }),
    sb.from('league_excluded_stocks').select('stock_id').eq('league_id', id),
  ]);
  if (stocksRes.error) return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  const excluded = new Set(
    ((excludedRes.data ?? []) as Array<{ stock_id: string }>).map((r) => r.stock_id),
  );
  const stocks = ((stocksRes.data ?? []) as Array<{ id: string; code: string; name: string }>)
    .filter((s) => !excluded.has(s.id))
    .slice(0, 10);

  try {
    const result = await ensureNewsForDate(sb, stocks, targetDay.bas_dt);
    return NextResponse.json(
      {
        ok: true,
        basDt: targetDay.bas_dt,
        seq: targetDay.seq,
        currentBasDt: currentDay.bas_dt,
        currentSeq: curSeq,
        isCurrent: targetDay.bas_dt === currentDay.bas_dt,
        cached: result.cached,
        tried: result.tried,
        collected: result.collected,
        zero: result.zero,
        failed: result.failed,
        skippedByBudget: result.skippedByBudget,
        stockCount: stocks.length,
        news: result.news,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: 'collect_failed', message: e instanceof Error ? e.message : 'unknown' },
      { status: 500 },
    );
  }
}
