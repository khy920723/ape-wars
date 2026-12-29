import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServiceClient, getUserIdFromAccessToken, isServerSupabaseConfigured } from '@/lib/supabase/server';
import { getDataGoServiceKey } from '@/lib/prices/collect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ENDPOINT =
  'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3';

interface ApiItem {
  basDt?: string;
  srtnCd?: string;
  clpr?: string;
  fltRt?: string;
}

interface HistoryRow {
  bas_dt: string;
  close: number;
  rate: number;
}

function ymdToIso(s: string): string {
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function isoToYmd(s: string): string {
  return s.replace(/-/g, '');
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function kstTodayIso(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function parseRate(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.max(-9999.99, Math.min(9999.99, n)) * 100) / 100;
}

function pickItems(body: unknown): ApiItem[] {
  const b = body as { items?: unknown } | null | undefined;
  const items = b?.items;
  if (!items) return [];
  const item = (items as { item?: unknown }).item ?? items;
  if (Array.isArray(item)) return item as ApiItem[];
  if (item && typeof item === 'object') return [item as ApiItem];
  return [];
}

async function fetchStockHistory(
  serviceKey: string,
  code: string,
  beginIso: string,
  endIso: string,
): Promise<{ ok: true; rows: HistoryRow[] } | { ok: false; error: string }> {
  const params = new URLSearchParams({
    serviceKey,
    resultType: 'json',
    numOfRows: '300',
    pageNo: '1',
    mrktCls: 'KOSPI',
    srtnCd: code,
    beginBasDt: isoToYmd(beginIso),
    endBasDt: isoToYmd(endIso),
  });
  const url = `${ENDPOINT}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ApeWarsBot/1.0; +https://ape-wars.vercel.app)' },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const json = (await res.json()) as {
      response?: { header?: { resultCode?: string; resultMsg?: string }; body?: unknown };
    };
    const header = json?.response?.header;
    if (header?.resultCode != null && String(header.resultCode) !== '00') {
      return { ok: false, error: `${header.resultCode} ${header.resultMsg ?? ''}`.trim() };
    }
    const items = pickItems(json?.response?.body);
    const rows: HistoryRow[] = [];
    for (const it of items) {
      const rawDt = String(it.basDt ?? '');
      if (!/^\d{8}$/.test(rawDt)) continue;
      const iso = ymdToIso(rawDt);
      if (iso < beginIso || iso > endIso) continue;
      if (String(it.srtnCd ?? '').trim() !== code) continue;
      const close = Math.round(Number(String(it.clpr ?? '').replace(/,/g, '')));
      if (!Number.isFinite(close) || close <= 0) continue;
      rows.push({ bas_dt: iso, close, rate: parseRate(it.fltRt) ?? 0 });
    }
    rows.sort((a, b) => (a.bas_dt < b.bas_dt ? -1 : 1));
    // 같은 날짜 중복 제거
    const dedup: HistoryRow[] = [];
    for (const r of rows) {
      if (dedup.length === 0 || dedup[dedup.length - 1].bas_dt !== r.bas_dt) dedup.push(r);
    }
    return { ok: true, rows: dedup };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 타임머신 리그 과거 종가 준비(03 §12):
 * 테마 종목의 과거 종가를 금융위원회 API로 받아 stock_prices에 저장하고
 * tm_days(거래일 순서)와 league_excluded_stocks(빠진 종목)를 다시 만든다.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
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
    .select('id,owner_id,league_type,tm_start_date,tm_trading_days,started_at,closed_at,theme_id')
    .eq('id', id)
    .maybeSingle();
  if (leagueErr) return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  if (!league) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  const l = league as {
    id: string;
    owner_id: string;
    league_type: string;
    tm_start_date: string | null;
    tm_trading_days: number | null;
    started_at: string | null;
    closed_at: string | null;
    theme_id: string;
  };
  if (l.owner_id !== uid) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  if (l.league_type !== 'time_machine') {
    return NextResponse.json({ ok: false, error: 'not_time_machine' }, { status: 400 });
  }
  if (l.started_at || l.closed_at) {
    return NextResponse.json({ ok: false, error: 'already_started' }, { status: 409 });
  }
  if (!l.tm_start_date) return NextResponse.json({ ok: false, error: 'bad_tm_settings' }, { status: 400 });

  const apiKey = getDataGoServiceKey();
  if (!apiKey) return NextResponse.json({ ok: false, error: 'api_key_missing' }, { status: 500 });

  const needDays = Math.max(5, Math.min(60, Number(l.tm_trading_days ?? 20)));
  const beginIso = l.tm_start_date;
  const today = kstTodayIso();
  const rangeEnd = addDaysIso(beginIso, 150);
  const endIso = rangeEnd > today ? today : rangeEnd;

  const { data: stocksRaw, error: stocksErr } = await sb
    .from('stocks')
    .select('id,code,name')
    .eq('theme_id', l.theme_id)
    .order('code', { ascending: true });
  if (stocksErr) return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  const stocks = (stocksRaw ?? []) as Array<{ id: string; code: string; name: string }>;
  if (stocks.length === 0) return NextResponse.json({ ok: false, error: 'no_theme_stocks' }, { status: 400 });

  // 종목별 과거 종가 조회 (동시 5개 제한)
  const histories = new Map<string, HistoryRow[]>();
  const failures: string[] = [];
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= stocks.length) break;
      const s = stocks[i];
      const res = await fetchStockHistory(apiKey, s.code, beginIso, endIso);
      if (res.ok) histories.set(s.id, res.rows);
      else failures.push(`${s.name}: ${res.error}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, stocks.length) }, () => worker()));

  // 전체 거래일 후보(테마 종목 응답 날짜의 합집합) 중 시작 시점부터 needDays개
  const dateSet = new Set<string>();
  for (const rows of histories.values()) for (const r of rows) dateSet.add(r.bas_dt);
  const allDates = Array.from(dateSet).sort();
  const dates = allDates.slice(0, needDays);
  if (dates.length < needDays) {
    return NextResponse.json(
      {
        ok: false,
        error: 'not_enough_history',
        availableDays: dates.length,
        needDays,
        failures: failures.slice(0, 5),
      },
      { status: 422 },
    );
  }

  const priceRows: Array<{ stock_id: string; bas_dt: string; close_price: number; change_rate: number }> = [];
  const excluded: Array<{ id: string; name: string }> = [];
  const included: Array<{ id: string; name: string }> = [];
  for (const s of stocks) {
    const rows = histories.get(s.id) ?? [];
    const byDate = new Map(rows.map((r) => [r.bas_dt, r]));
    const complete = dates.every((d) => byDate.has(d));
    if (!complete) {
      excluded.push({ id: s.id, name: s.name });
      continue;
    }
    included.push({ id: s.id, name: s.name });
    for (const d of dates) {
      const r = byDate.get(d)!;
      priceRows.push({ stock_id: s.id, bas_dt: d, close_price: r.close, change_rate: r.rate });
    }
  }
  if (included.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'not_enough_history', availableDays: dates.length, needDays, failures: failures.slice(0, 5) },
      { status: 422 },
    );
  }

  // 1) stock_prices upsert
  for (let i = 0; i < priceRows.length; i += 200) {
    const chunk = priceRows.slice(i, i + 200);
    const { error } = await sb.from('stock_prices').upsert(chunk, { onConflict: 'stock_id,bas_dt' });
    if (error) return NextResponse.json({ ok: false, error: 'price_upsert_failed' }, { status: 500 });
  }

  // 2) tm_days 재구성
  const { error: delDaysErr } = await sb.from('tm_days').delete().eq('league_id', l.id);
  if (delDaysErr) return NextResponse.json({ ok: false, error: 'tm_days_failed' }, { status: 500 });
  const dayRows = dates.map((d, idx) => ({ league_id: l.id, seq: idx + 1, bas_dt: d }));
  const { error: insDaysErr } = await sb.from('tm_days').insert(dayRows);
  if (insDaysErr) return NextResponse.json({ ok: false, error: 'tm_days_failed' }, { status: 500 });

  // 3) league_excluded_stocks 재구성
  const { error: delExErr } = await sb.from('league_excluded_stocks').delete().eq('league_id', l.id);
  if (delExErr) return NextResponse.json({ ok: false, error: 'excluded_failed' }, { status: 500 });
  if (excluded.length > 0) {
    const { error: insExErr } = await sb
      .from('league_excluded_stocks')
      .insert(excluded.map((e) => ({ league_id: l.id, stock_id: e.id })));
    if (insExErr) return NextResponse.json({ ok: false, error: 'excluded_failed' }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    days: dates.length,
    dates,
    included: included.length,
    excluded: excluded.length,
    excludedNames: excluded.map((e) => e.name),
    failures: failures.slice(0, 5),
  });
}
