/**
 * 구글 뉴스 RSS 종목명 검색 상위 3개 제목 수집 (서버 전용 — cron 라우트에서만 import).
 * D-076: 실패·타임아웃은 그 종목만 건너뛴다(재시도 없음). 시세 수집과 장애를 분리한다.
 * D-102: pubDate를 Asia/Seoul(UTC+9) 날짜로 변환해 수집 기준일과 같은 날 뉴스만 채택한다.
 *        기준일에 맞는 뉴스가 3건 미만이면 있는 만큼만 저장하고, pubDate가 없거나 파싱 불가한 항목은 제외한다.
 * D-112: 수집 기준일은 시세 기준일(bas_dt / 지정 날짜)과 같다. 구글 뉴스 검색어에
 *        after:(D-1) before:D를 붙여 그날 발행 기사를 요청하고, 응답의 pubDate(KST)==D인 항목만 타깃 날짜로 채택한다.
 */

import { addDaysIso } from '@/lib/prices/collect';

export interface NewsApiItem {
  rank: number;
  title: string;
  link: string;
  pubDate: string;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 시각(ISO/RFC822/epoch)을 KST(Asia/Seoul, UTC+9) YYYY-MM-DD로 변환. 파싱 불가 시 null. */
export function toKstDateKey(value: string | number | Date): string | null {
  const t =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value
        : Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 현재 시각의 KST 날짜(YYYY-MM-DD) */
export function kstTodayDateKey(now: number = Date.now()): string {
  return toKstDateKey(now) as string;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

function cleanField(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('<![CDATA[') && s.endsWith(']]>')) s = s.slice(9, -3);
  return decodeXmlEntities(s).trim();
}

function parseRssItems(xml: string, targetKstDate: string, limit = 3): NewsApiItem[] {
  const out: { title: string; link: string; pubDate: string }[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && out.length < limit) {
    const block = m[1];
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
    const title = titleMatch ? cleanField(titleMatch[1]) : '';
    const link = linkMatch ? cleanField(linkMatch[1]) : '';
    if (!title || !link) continue;
    // D-102: pubDate가 없거나 파싱 불가한 항목은 제외
    if (!dateMatch) continue;
    const rawDate = cleanField(dateMatch[1]);
    const t = Date.parse(rawDate);
    if (Number.isNaN(t)) continue;
    // D-102: KST 날짜가 수집 기준일과 같은 뉴스만 채택
    if (toKstDateKey(t) !== targetKstDate) continue;
    out.push({ title, link, pubDate: new Date(t).toISOString() });
  }
  return out.map((it, i) => ({ rank: i + 1, ...it }));
}

export interface NewsFetchResult {
  /** 요청·파싱 자체가 성공했으면 true. HTTP 오류·타임아웃·네트워크 실패는 false. */
  ok: boolean;
  items: NewsApiItem[];
  error?: string;
}

/**
 * D-116: 온디맨드 수집이 "정말 0건"과 "요청 실패"를 구분할 수 있게 결과를 함께 돌려준다.
 * D-112: 구글 뉴스 검색 날짜 연산자(after/before)로 targetKstDate 하루 전~당일 범위를 요청한다.
 * (실호출 검증: after:D-1 before:D → KST 기준 D 날짜 기사만 내려온다. 과거 기사도 pubDate가
 *  GMT 07:00~08:00 = KST 16:00~17:00 같은 날로 내려와 KST 필터를 통과한다.) 아래에서 KST 날짜로 한 번 더 거른다(D-102).
 */
export async function fetchStockNewsResult(
  stockName: string,
  timeoutMs = 5000,
  targetKstDate: string = kstTodayDateKey(),
): Promise<NewsFetchResult> {
  const after = addDaysIso(targetKstDate, -1);
  const q = encodeURIComponent(`${stockName} after:${after} before:${targetKstDate}`);
  const url = `https://news.google.com/rss/search?q=${q}&hl=ko&gl=KR&ceid=KR%3Ako`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ApeWarsBot/1.0; +https://ape-wars.vercel.app)' },
    });
    if (!res.ok) return { ok: false, items: [], error: `HTTP ${res.status}` };
    const xml = await res.text();
    return { ok: true, items: parseRssItems(xml, targetKstDate) };
  } catch (e) {
    return { ok: false, items: [], error: e instanceof Error ? e.message : 'fetch failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchStockNews(
  stockName: string,
  timeoutMs = 5000,
  targetKstDate: string = kstTodayDateKey(),
): Promise<NewsApiItem[]> {
  // D-076: 실패·타임아웃은 그 종목만 건너뛴다(재시도 없음). 기존 크론 동작은 그대로 유지한다.
  const res = await fetchStockNewsResult(stockName, timeoutMs, targetKstDate);
  return res.ok ? res.items : [];
}

export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) break;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
