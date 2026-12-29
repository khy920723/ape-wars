/**
 * 구글 뉴스 RSS 종목명 검색 상위 3개 제목 수집 (서버 전용 — cron 라우트에서만 import).
 * D-076: 실패·타임아웃은 그 종목만 건너뛴다(재시도 없음). 시세 수집과 장애를 분리한다.
 */

export interface NewsApiItem {
  rank: number;
  title: string;
  link: string;
  pubDate: string | null;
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

function parseRssItems(xml: string): NewsApiItem[] {
  const out: { title: string; link: string; pubDate: string | null }[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && out.length < 3) {
    const block = m[1];
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
    const title = titleMatch ? cleanField(titleMatch[1]) : '';
    const link = linkMatch ? cleanField(linkMatch[1]) : '';
    if (!title || !link) continue;
    let pubDate: string | null = null;
    if (dateMatch) {
      const t = Date.parse(cleanField(dateMatch[1]));
      if (!Number.isNaN(t)) pubDate = new Date(t).toISOString();
    }
    out.push({ title, link, pubDate });
  }
  return out.map((it, i) => ({ rank: i + 1, ...it }));
}

export async function fetchStockNews(stockName: string, timeoutMs = 5000): Promise<NewsApiItem[]> {
  const q = encodeURIComponent(stockName);
  const url = `https://news.google.com/rss/search?q=${q}&hl=ko&gl=KR&ceid=KR%3Ako`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ApeWarsBot/1.0; +https://ape-wars.vercel.app)' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssItems(xml);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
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
