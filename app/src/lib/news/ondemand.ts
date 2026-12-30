/**
 * D-116 타임머신 리그 과거 뉴스 온디맨드 수집·캐싱 (서버 전용 — /api/leagues/[id]/news 라우트에서만 import).
 *
 * - `stock_news`에 (stock_id, bas_dt) 행이 이미 있는 종목은 외부 호출을 생략한다(즉시 반환).
 * - 없는 종목만 구글 뉴스 RSS(`fetchStockNewsResult`, D-112 after/before + KST 당일 필터)로 병렬 수집(동시 4)해
 *   service role로 `stock_news`에 영구 upsert(`onConflict: stock_id,bas_dt,rank`)한다.
 * - 그 날짜 기사가 정말 0건인 성공 응답 종목은 프로세스 메모리 Map(`stock_id|bas_dt`)에 TTL을 두고 적어
 *   재조회를 막는다(스키마 변경 없음). 요청 실패·타임아웃은 0건으로 캐시하지 않아 다음 요청에 다시 시도한다.
 * - 메모리 캐시는 서버 인스턴스별 최선 노력이고, 영구 저장은 `stock_news` 행이 보장한다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchStockNewsResult, kstTodayDateKey, mapLimit } from './collect';

export interface OnDemandStock {
  id: string;
  name: string;
}

export interface StockNewsPayload {
  stock_id: string;
  bas_dt: string;
  rank: number;
  title: string;
  link: string;
  pub_date: string | null;
}

export interface EnsureNewsResult {
  news: StockNewsPayload[];
  /** 외부 RSS 호출이 전혀 필요 없었으면 true (DB 캐시 또는 0건 캐시로 충족) */
  cached: boolean;
  /** 이번에 RSS를 부른 종목 수 */
  tried: number;
  /** 이번에 upsert한 행 수 */
  collected: number;
  /** 이번에 0건으로 확인한 종목 수 */
  zero: number;
  /** 요청 실패·타임아웃 종목 수(캐시하지 않음) */
  failed: number;
  /** 20초 예산으로 건너뛴 종목 수(캐시하지 않음) */
  skippedByBudget: number;
}

const CONCURRENCY = 4;
const TIMEOUT_MS = 4500;
const BUDGET_MS = 20_000;
const PAST_TTL_MS = 24 * 60 * 60 * 1000;
const TODAY_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 2000;

/** stock_id|bas_dt → 만료 시각(ms) */
const zeroNewsCache = new Map<string, number>();

function zeroKey(stockId: string, basDt: string): string {
  return `${stockId}|${basDt}`;
}

function isZeroCached(stockId: string, basDt: string, now: number): boolean {
  const key = zeroKey(stockId, basDt);
  const until = zeroNewsCache.get(key);
  if (until == null) return false;
  if (until <= now) {
    zeroNewsCache.delete(key);
    return false;
  }
  return true;
}

function setZeroCached(stockId: string, basDt: string, ttlMs: number, now: number): void {
  if (zeroNewsCache.size >= MAX_CACHE_ENTRIES) {
    for (const [k, until] of zeroNewsCache) {
      if (until <= now) zeroNewsCache.delete(k);
    }
    if (zeroNewsCache.size >= MAX_CACHE_ENTRIES) {
      const first = zeroNewsCache.keys().next().value;
      if (first != null) zeroNewsCache.delete(first);
    }
  }
  zeroNewsCache.set(zeroKey(stockId, basDt), now + ttlMs);
}

/** 테스트·진단용: 0건 캐시 비우기 */
export function clearZeroNewsCache(): void {
  zeroNewsCache.clear();
}

function sortNews(rows: StockNewsPayload[]): StockNewsPayload[] {
  return [...rows].sort((a, b) => {
    if (a.stock_id !== b.stock_id) return a.stock_id < b.stock_id ? -1 : 1;
    return a.rank - b.rank;
  });
}

export async function ensureNewsForDate(
  sb: SupabaseClient,
  stocks: OnDemandStock[],
  basDt: string,
): Promise<EnsureNewsResult> {
  if (stocks.length === 0) {
    return { news: [], cached: true, tried: 0, collected: 0, zero: 0, failed: 0, skippedByBudget: 0 };
  }
  const ids = stocks.map((s) => s.id);

  const { data: existing, error: existingErr } = await sb
    .from('stock_news')
    .select('stock_id,bas_dt,rank,title,link,pub_date')
    .eq('bas_dt', basDt)
    .in('stock_id', ids)
    .order('rank', { ascending: true });
  if (existingErr) throw new Error(`stock_news select: ${existingErr.message}`);
  const existingRows = (existing ?? []) as StockNewsPayload[];
  const have = new Set(existingRows.map((r) => r.stock_id));

  const now = Date.now();
  const today = kstTodayDateKey(now);
  const missing = stocks.filter((s) => !have.has(s.id) && !isZeroCached(s.id, basDt, now));

  let tried = 0;
  let zero = 0;
  let failed = 0;
  let skippedByBudget = 0;
  const newRows: StockNewsPayload[] = [];
  const startedAt = Date.now();

  await mapLimit(missing, CONCURRENCY, async (s) => {
    if (Date.now() - startedAt > BUDGET_MS) {
      skippedByBudget += 1;
      return;
    }
    tried += 1;
    const res = await fetchStockNewsResult(s.name, TIMEOUT_MS, basDt);
    if (!res.ok) {
      // 실패·타임아웃은 0건으로 캐시하지 않는다(다음 요청에 다시 시도)
      failed += 1;
      return;
    }
    if (res.items.length === 0) {
      zero += 1;
      // 과거 날짜 기사는 바뀌지 않으므로 길게, 오늘 날짜는 짧게 캐시한다
      setZeroCached(s.id, basDt, basDt < today ? PAST_TTL_MS : TODAY_TTL_MS, Date.now());
      return;
    }
    for (const it of res.items) {
      newRows.push({
        stock_id: s.id,
        bas_dt: basDt,
        rank: it.rank,
        title: it.title.slice(0, 300),
        link: it.link.slice(0, 1000),
        pub_date: it.pubDate,
      });
    }
  });

  if (newRows.length > 0) {
    for (let i = 0; i < newRows.length; i += 200) {
      const chunk = newRows.slice(i, i + 200);
      const { error: upErr } = await sb
        .from('stock_news')
        .upsert(chunk, { onConflict: 'stock_id,bas_dt,rank' });
      if (upErr) throw new Error(`stock_news upsert: ${upErr.message}`);
    }
  }

  return {
    news: sortNews([...existingRows, ...newRows]),
    cached: tried === 0,
    tried,
    collected: newRows.length,
    zero,
    failed,
    skippedByBudget,
  };
}
