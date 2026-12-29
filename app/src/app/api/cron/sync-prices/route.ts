import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServiceClient, isServerSupabaseConfigured } from '@/lib/supabase/server';
import {
  fetchLatestKospiPrices,
  getDataGoServiceKey,
  yyyymmddToIso,
} from '@/lib/prices/collect';
import { fetchStockNews, mapLimit } from '@/lib/news/collect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** 05:00 UTC = 14:00 KST (T+1 시세 반영 이후, 16:00 KST 카드 교체 전) */
const SCHEDULE_NOTE = '0 5 * * *';

interface LogRecord {
  bas_dt: string | null;
  status: 'success' | 'no_new_data' | 'error';
  row_count: number;
  run_by: 'cron';
  message: string;
}

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get('authorization') ?? '';
  return auth === `Bearer ${secret}`;
}

async function writeLog(log: LogRecord) {
  try {
    const sb = getSupabaseServiceClient();
    await sb.from('price_sync_logs').insert(log);
  } catch {
    // 기록 실패가 수집 결과를 덮지 않게 한다
  }
}

function kstTodayIso(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function parseRate(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return null;
  // numeric(6,2) 범위 안으로
  const clamped = Math.max(-9999.99, Math.min(9999.99, n));
  return Math.round(clamped * 100) / 100;
}

async function runSync() {
  const sb = getSupabaseServiceClient();
  const apiKey = getDataGoServiceKey();
  const parts: string[] = [];

  let basDtIso: string | null = null;
  let status: LogRecord['status'] = 'success';
  let rowCount = 0;
  let priceError: string | null = null;

  /* ---------- 1) 시세 수집 (금융위원회 주식시세정보 V3 → stocks · stock_prices) ---------- */
  try {
    if (!apiKey) throw new Error('DATA_GO_KR_API_KEY(또는 DATA_GO_API_KEY) 미설정');
    const result = await fetchLatestKospiPrices(apiKey);
    if (!result.ok) throw new Error(result.error);
    const iso = yyyymmddToIso(result.basDt);
    basDtIso = iso;

    const { data: stockRows, error: stockErr } = await sb
      .from('stocks')
      .select('id,code,price,prev_price,base_date,is_suspended')
      .limit(1000);
    if (stockErr) throw new Error(stockErr.message);
    const stocks = (stockRows ?? []) as Array<{
      id: string;
      code: string;
      price: number;
      prev_price: number;
      base_date: string | null;
      is_suspended: boolean;
    }>;
    const byCode = new Map(stocks.map((s) => [s.code, s]));

    const matched = result.items
      .map((it) => ({ it, stock: byCode.get(String(it.srtnCd ?? '').trim()) }))
      .filter((x): x is { it: (typeof result.items)[number]; stock: (typeof stocks)[number] } =>
        Boolean(x.stock),
      )
      .map((x) => {
        const close = Math.round(Number(String(x.it.clpr ?? '').replace(/,/g, '')));
        return { ...x, close };
      })
      .filter((x) => Number.isFinite(x.close) && x.close > 0);

    // 이미 같은 기준일의 종가가 있으면 새 데이터 없음으로 처리
    const { data: existing } = await sb
      .from('stock_prices')
      .select('stock_id')
      .eq('bas_dt', iso)
      .limit(1);
    const alreadyHasDate = Array.isArray(existing) && existing.length > 0;

    if (matched.length === 0) {
      status = 'no_new_data';
      parts.push(`기준일 ${iso}: 시드 종목 시세 없음`);
    } else if (alreadyHasDate) {
      status = 'no_new_data';
      parts.push(`새 시세가 아직 없어요. 현재 기준일은 ${iso}예요.`);
    } else {
      const priceRows = matched.map((x) => ({
        stock_id: x.stock.id,
        bas_dt: iso,
        close_price: x.close,
        change_rate: parseRate(x.it.fltRt),
      }));
      for (let i = 0; i < priceRows.length; i += 200) {
        const chunk = priceRows.slice(i, i + 200);
        const { error } = await sb
          .from('stock_prices')
          .upsert(chunk, { onConflict: 'stock_id,bas_dt' });
        if (error) throw new Error(`stock_prices upsert: ${error.message}`);
      }

      const nowIso = new Date().toISOString();
      const stockUpdates = matched.map((x) => {
        const prevDayClose =
          x.stock.base_date && x.stock.base_date < iso ? Number(x.stock.price) : null;
        const vsRaw = Number(String(x.it.vs ?? '').replace(/,/g, ''));
        const prevFromVs = Number.isFinite(vsRaw) && x.close - vsRaw > 0 ? x.close - vsRaw : null;
        const prevPrice = prevDayClose ?? prevFromVs ?? Number(x.stock.prev_price) ?? x.close;
        return {
          id: x.stock.id,
          code: x.stock.code,
          price: x.close,
          prev_price: prevPrice > 0 ? prevPrice : x.close,
          base_date: iso,
          is_suspended: x.stock.is_suspended,
          updated_at: nowIso,
        };
      });
      for (let i = 0; i < stockUpdates.length; i += 200) {
        const chunk = stockUpdates.slice(i, i + 200);
        const { error } = await sb.from('stocks').upsert(chunk, { onConflict: 'id' });
        if (error) throw new Error(`stocks upsert: ${error.message}`);
      }

      rowCount = matched.length;
      status = 'success';
      parts.push(`시세 ${rowCount}건 저장`);
    }
  } catch (e) {
    status = 'error';
    priceError = e instanceof Error ? e.message : String(e);
    parts.push(`시세 수집 실패: ${priceError}`);
  }

  /* ---------- 2) 뉴스 수집 (구글 뉴스 RSS → stock_news, 시세와 장애 분리 D-076) ---------- */
  let newsSaved = 0;
  let newsFailed = 0;
  try {
    const { data: stockRows } = await sb.from('stocks').select('id,name').limit(1000);
    const stocks = (stockRows ?? []) as Array<{ id: string; name: string }>;
    const newsDay = kstTodayIso();

    const { data: existingNews } = await sb
      .from('stock_news')
      .select('stock_id')
      .eq('bas_dt', newsDay)
      .limit(1000);
    const already = new Set(
      ((existingNews ?? []) as Array<{ stock_id: string }>).map((r) => r.stock_id),
    );
    const targets = stocks.filter((s) => !already.has(s.id));

    const startedAt = Date.now();
    const budgetMs = 35_000;
    const newsRows: Array<{
      stock_id: string;
      bas_dt: string;
      rank: number;
      title: string;
      link: string;
      pub_date: string | null;
    }> = [];
    let skippedByBudget = 0;

    await mapLimit(targets, 8, async (s) => {
      if (Date.now() - startedAt > budgetMs) {
        skippedByBudget += 1;
        return;
      }
      // D-102: pubDate(KST)가 수집 기준일(newsDay)과 같은 뉴스만 상위 3개까지 채택한다.
      // 당일 뉴스가 3건 미만이면 있는 만큼만 저장한다(오래된 뉴스로 채우지 않음).
      const items = await fetchStockNews(s.name, 5000, newsDay);
      if (items.length === 0) {
        newsFailed += 1;
        return;
      }
      for (const it of items) {
        newsRows.push({
          stock_id: s.id,
          bas_dt: newsDay,
          rank: it.rank,
          title: it.title.slice(0, 300),
          link: it.link.slice(0, 1000),
          pub_date: it.pubDate,
        });
      }
    });

    for (let i = 0; i < newsRows.length; i += 200) {
      const chunk = newsRows.slice(i, i + 200);
      const { error } = await sb
        .from('stock_news')
        .upsert(chunk, { onConflict: 'stock_id,bas_dt,rank' });
      if (error) throw new Error(`stock_news upsert: ${error.message}`);
    }
    newsSaved = newsRows.length;
    if (skippedByBudget > 0) newsFailed += skippedByBudget;
    parts.push(
      `뉴스 ${newsSaved}건 저장${newsFailed > 0 ? ` (실패·건너뜀 ${newsFailed}종목)` : ''}`,
    );
  } catch (e) {
    newsFailed += 1;
    parts.push(`뉴스 수집 실패: ${e instanceof Error ? e.message : String(e)}`);
  }

  const message = parts.join(' · ');
  await writeLog({
    bas_dt: basDtIso,
    status,
    row_count: rowCount,
    run_by: 'cron',
    message,
  });

  return {
    ok: status !== 'error',
    status,
    basDt: basDtIso,
    rowCount,
    newsSaved,
    newsFailed,
    message,
    schedule: SCHEDULE_NOTE,
  };
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  try {
    const result = await runSync();
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await writeLog({ bas_dt: null, status: 'error', row_count: 0, run_by: 'cron', message });
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
