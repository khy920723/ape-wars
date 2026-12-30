/**
 * 금융위원회_주식시세정보 V3 수집 (서버 전용 — cron 라우트에서만 import).
 * 엔드포인트: https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3
 * 인증키: DATA_GO_KR_API_KEY ?? DATA_GO_API_KEY ?? DATA_GO_KR_SERVICE_KEY (Decoding 키 기준 URL 인코딩)
 */

const ENDPOINT =
  'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3';

export interface PriceApiItem {
  basDt: string;
  srtnCd: string;
  itmsNm?: string;
  mrktCtg?: string;
  clpr: string;
  vs?: string;
  fltRt?: string;
}

export function getDataGoServiceKey(): string | null {
  const key =
    process.env.DATA_GO_KR_API_KEY ??
    process.env.DATA_GO_API_KEY ??
    process.env.DATA_GO_KR_SERVICE_KEY;
  return key && key.trim() ? key.trim() : null;
}

function pickItems(body: unknown): PriceApiItem[] {
  const b = body as { items?: unknown } | null | undefined;
  const items = b?.items;
  if (!items) return [];
  const item = (items as { item?: unknown }).item ?? items;
  if (Array.isArray(item)) return item as PriceApiItem[];
  if (item && typeof item === 'object' && 'srtnCd' in (item as Record<string, unknown>)) {
    return [item as PriceApiItem];
  }
  return [];
}

async function fetchPage(
  serviceKey: string,
  pageNo: number,
  numOfRows: number,
  timeoutMs: number,
  range?: { beginBasDt: string; endBasDt: string },
): Promise<
  { ok: true; items: PriceApiItem[]; totalCount: number } | { ok: false; error: string }
> {
  const params = new URLSearchParams({
    serviceKey,
    resultType: 'json',
    numOfRows: String(numOfRows),
    pageNo: String(pageNo),
    mrktCls: 'KOSPI',
  });
  if (range) {
    params.set('beginBasDt', range.beginBasDt);
    params.set('endBasDt', range.endBasDt);
  }
  const url = `${ENDPOINT}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, error: 'invalid json response' };
    }
    const root = json as {
      response?: { header?: { resultCode?: string; resultMsg?: string }; body?: unknown };
      header?: { resultCode?: string; resultMsg?: string };
      body?: unknown;
    };
    const header = root?.response?.header ?? root?.header;
    const resultCode = header?.resultCode;
    if (resultCode != null && String(resultCode) !== '00') {
      return { ok: false, error: `${resultCode} ${header?.resultMsg ?? ''}`.trim() };
    }
    const body = (root?.response?.body ?? root?.body) as
      | { totalCount?: number | string; items?: unknown }
      | undefined;
    const totalCount = Number(body?.totalCount ?? 0) || 0;
    return { ok: true, items: pickItems(body), totalCount };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 유가증권시장(KOSPI) 전체를 페이지로 받아 가장 최근 기준일(basDt)의 행만 모은다.
 * 응답은 최신일 → 과거 내림차순이다. numOfRows 최대 10,000이지만 1,000씩 나누고 남으면 다음 페이지.
 */
export async function fetchLatestKospiPrices(
  serviceKey: string,
  opts: { numOfRows?: number; maxPages?: number; timeoutMs?: number } = {},
): Promise<{ ok: true; basDt: string; items: PriceApiItem[] } | { ok: false; error: string }> {
  const numOfRows = opts.numOfRows ?? 1000;
  const maxPages = opts.maxPages ?? 5;
  const timeoutMs = opts.timeoutMs ?? 15000;
  let maxDt = '';
  let collected: PriceApiItem[] = [];

  for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
    const res = await fetchPage(serviceKey, pageNo, numOfRows, timeoutMs);
    if (!res.ok) {
      if (pageNo === 1) return { ok: false, error: res.error };
      break;
    }
    let sawOlder = false;
    for (const it of res.items) {
      const dt = String(it.basDt ?? '');
      if (!/^\d{8}$/.test(dt)) continue;
      if (dt > maxDt) {
        maxDt = dt;
        collected = [it];
      } else if (dt === maxDt) {
        collected.push(it);
      } else {
        sawOlder = true;
      }
    }
    if (res.items.length < numOfRows) break;
    if (sawOlder) break;
    if (pageNo * numOfRows >= res.totalCount) break;
  }

  if (!maxDt || collected.length === 0) return { ok: false, error: 'no price rows' };
  return { ok: true, basDt: maxDt, items: collected };
}

export function yyyymmddToIso(dt: string): string {
  return `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`;
}

export function isoToYyyymmdd(iso: string): string {
  return iso.replace(/-/g, '');
}

/** YYYY-MM-DD에 일수를 더한 YYYY-MM-DD (UTC 달력 기준) */
export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * 특정 기준일(YYYY-MM-DD)의 KOSPI 전체 시세를 받는다.
 * V3 API는 endBasDt 당일을 미포함하므로 beginBasDt=D, endBasDt=D+1로 요청하고,
 * 응답 중 basDt가 정확히 D인 행만 모은다(휴장일·미공개면 빈 배열).
 */
export async function fetchKospiPricesForDate(
  serviceKey: string,
  isoDate: string,
  opts: { numOfRows?: number; maxPages?: number; timeoutMs?: number } = {},
): Promise<{ ok: true; items: PriceApiItem[]; totalCount: number } | { ok: false; error: string }> {
  const numOfRows = opts.numOfRows ?? 1000;
  const maxPages = opts.maxPages ?? 5;
  const timeoutMs = opts.timeoutMs ?? 15000;
  const range = {
    beginBasDt: isoToYyyymmdd(isoDate),
    endBasDt: isoToYyyymmdd(addDaysIso(isoDate, 1)),
  };
  const collected: PriceApiItem[] = [];
  const seen = new Map<string, PriceApiItem>();
  let totalCount = 0;

  for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
    const res = await fetchPage(serviceKey, pageNo, numOfRows, timeoutMs, range);
    if (!res.ok) {
      if (pageNo === 1) return { ok: false, error: res.error };
      break;
    }
    totalCount = res.totalCount || totalCount;
    for (const it of res.items) {
      const dt = String(it.basDt ?? '');
      if (dt !== range.beginBasDt) continue;
      const code = String(it.srtnCd ?? '').trim();
      if (!code || seen.has(code)) continue;
      seen.set(code, it);
      collected.push(it);
    }
    if (res.items.length < numOfRows) break;
    if (pageNo * numOfRows >= res.totalCount) break;
  }

  return { ok: true, items: collected, totalCount };
}
