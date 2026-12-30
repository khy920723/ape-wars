import { getSupabaseServiceClient } from '@/lib/supabase/server';
import {
  fetchKospiPricesForDate,
  fetchLatestKospiPrices,
  getDataGoServiceKey,
  yyyymmddToIso,
} from '@/lib/prices/collect';
import { fetchStockNews, mapLimit } from '@/lib/news/collect';

/**
 * 시세·뉴스 배치 본체 (서버 전용).
 * - date = null: 매일 14:00 KST 정규 배치(봇·지표·정리 6단계)
 * - date = YYYY-MM-DD: D-109 지정 기준일 수동 배치(시세·뉴스만, 이미 적재된 날짜는 중복 적재 없이 스킵)
 * D-112: 뉴스 수집 기준일은 KST 오늘이 아니라 수집된 시세 기준일(bas_dt, 지정 날짜 배치에서는 date)이다.
 */

export type SyncStatus = 'success' | 'no_new_data' | 'error' | 'skipped_duplicate';

interface LogRecord {
  bas_dt: string | null;
  status: SyncStatus;
  row_count: number;
  run_by: 'cron';
  message: string;
}

interface StepResult {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

export interface SyncResult {
  ok: boolean;
  status: SyncStatus;
  basDt: string | null;
  rowCount: number;
  newsSaved: number;
  newsFailed: number;
  steps: Record<string, StepResult>;
  message: string;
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

function kstDateOffsetIso(days: number): string {
  return new Date(Date.now() + 9 * 3600 * 1000 + days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 일반 리그 카드 하루(card_day) = 16:00 KST 기준 날짜(03 §11·D-088).
 * 14:00 KST 크론에서는 전날 날짜다(전날 16:00 ~ 오늘 16:00 카드 하루가 끝나기 직전).
 */
function liveCardDayIso(): string {
  return new Date(Date.now() + 9 * 3600 * 1000 - 16 * 3600 * 1000).toISOString().slice(0, 10);
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function parseRate(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return null;
  // numeric(6,2) 범위 안으로
  const clamped = Math.max(-9999.99, Math.min(9999.99, n));
  return Math.round(clamped * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* D-109 지정 날짜 수동 배치                                            */
/* ------------------------------------------------------------------ */

async function runManualDate(date: string): Promise<SyncResult> {
  const sb = getSupabaseServiceClient();
  const apiKey = getDataGoServiceKey();
  const steps: Record<string, StepResult> = {};
  const parts: string[] = [];

  let status: SyncStatus = 'success';
  let rowCount = 0;
  let newsSaved = 0;
  let newsFailed = 0;

  // 1) 시세: 같은 기준일 행이 이미 있으면 중복 적재 없이 스킵
  const priceStep: StepResult = { ok: true, date };
  try {
    const { count: existing, error: existingErr } = await sb
      .from('stock_prices')
      .select('stock_id', { count: 'exact', head: true })
      .eq('bas_dt', date);
    if (existingErr) throw new Error(existingErr.message);

    if ((existing ?? 0) > 0) {
      status = 'skipped_duplicate';
      parts.push(`${date}: 이미 적재된 기준일이에요(중복 적재 안 함, ${existing}건)`);
      priceStep.skipped = 'skipped_duplicate';
      priceStep.existingRows = existing ?? 0;
      // 이미 쌓인 종가로 현재가(base_date)만 뒤처져 있으면 맞춰 준다(중복 행은 만들지 않음)
      const { data: healed, error: healErr } = await sb.rpc('apply_daily_stock_prices', {
        p_bas_dt: date,
      });
      if (healErr) throw new Error(healErr.message);
      priceStep.stocksUpdated = Number(healed ?? 0);
    } else {
      if (!apiKey) throw new Error('DATA_GO_KR_API_KEY(또는 DATA_GO_API_KEY) 미설정');
      const result = await fetchKospiPricesForDate(apiKey, date);
      if (!result.ok) throw new Error(result.error);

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

      if (matched.length === 0) {
        status = 'no_new_data';
        parts.push(`${date}: 금융위 V3 응답에 해당 기준일 시세가 없어요(휴장일·미공개)`);
        priceStep.skipped = 'no_new_data';
        priceStep.apiRows = result.items.length;
      } else {
        const priceRows = matched.map((x) => ({
          stock_id: x.stock.id,
          bas_dt: date,
          close_price: x.close,
          change_rate: parseRate(x.it.fltRt),
        }));
        for (let i = 0; i < priceRows.length; i += 200) {
          const chunk = priceRows.slice(i, i + 200);
          const { error } = await sb.from('stock_prices').upsert(chunk, { onConflict: 'stock_id,bas_dt' });
          if (error) throw new Error(`stock_prices upsert: ${error.message}`);
        }

        // 현재가(stocks)는 그 기준일이 지금보다 최신일 때만 SQL 함수로 옮긴다(과거 날짜 재수집이 현재가를 되돌리지 않게)
        const { data: updated, error: stockErr2 } = await sb.rpc('apply_daily_stock_prices', {
          p_bas_dt: date,
        });
        if (stockErr2) throw new Error(stockErr2.message);
        priceStep.stocksUpdated = Number(updated ?? 0);

        rowCount = matched.length;
        status = 'success';
        parts.push(`${date}: 시세 ${rowCount}건 저장`);
      }
    }
    priceStep.status = status;
    priceStep.rowCount = rowCount;
  } catch (e) {
    status = 'error';
    parts.push(`${date}: 시세 수집 실패 — ${errMessage(e)}`);
    priceStep.ok = false;
    priceStep.error = errMessage(e);
    priceStep.status = status;
  }
  steps.prices = priceStep;

  // 2) 뉴스: D-112 — 뉴스 기준일은 지정 날짜(date) 자체다. 시세를 중복 날짜로 스킵했더라도
  //    그 날짜 뉴스가 0건(또는 일부 종목만)이면 뉴스만 보완한다(시세 중복 스킵 규칙은 그대로).
  const newsStep: StepResult = { ok: true, date, saved: 0, failed: 0 };
  try {
    {
      const { data: stockRows, error: stockErr } = await sb.from('stocks').select('id,name').limit(1000);
      if (stockErr) throw new Error(stockErr.message);
      const stocks = (stockRows ?? []) as Array<{ id: string; name: string }>;

      const { data: existingNews } = await sb
        .from('stock_news')
        .select('stock_id')
        .eq('bas_dt', date)
        .limit(1000);
      const already = new Set(((existingNews ?? []) as Array<{ stock_id: string }>).map((r) => r.stock_id));
      const targets = stocks.filter((s) => !already.has(s.id));

      if (targets.length === 0 && stocks.length > 0) {
        newsStep.skipped = 'already_loaded';
        parts.push(`${date}: 뉴스는 이미 적재돼 있어요(${already.size}종목)`);
      } else {
      const startedAt = Date.now();
      const budgetMs = 30_000;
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
        const items = await fetchStockNews(s.name, 5000, date);
        if (items.length === 0) {
          newsFailed += 1;
          return;
        }
        for (const it of items) {
          newsRows.push({
            stock_id: s.id,
            bas_dt: date,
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
      newsStep.saved = newsSaved;
      newsStep.failed = newsFailed;
      // D-112: 그 날짜 뉴스가 이미 1건 이상 있고 이번에 추가된 행이 없으면 already_loaded로 표시한다
      // (0건이면 위에서 전체 종목을 보완 수집한다).
      if (newsSaved === 0 && (existingNews?.length ?? 0) > 0) {
        newsStep.skipped = 'already_loaded';
        parts.push(
          `${date}: 뉴스는 이미 적재돼 있어요(추가 0건${newsFailed > 0 ? `, 0건 재확인 ${newsFailed}종목` : ''})`,
        );
      } else {
        parts.push(`뉴스 ${newsSaved}건 저장${newsFailed > 0 ? ` (실패·건너뜀 ${newsFailed}종목)` : ''}`);
      }
      }
    }
  } catch (e) {
    newsFailed += 1;
    newsStep.ok = false;
    newsStep.error = errMessage(e);
    newsStep.saved = newsSaved;
    newsStep.failed = newsFailed;
    parts.push(`뉴스 수집 실패: ${errMessage(e)}`);
  }
  steps.news = newsStep;

  const message = parts.join(' · ');
  await writeLog({
    bas_dt: date,
    status,
    row_count: rowCount,
    run_by: 'cron',
    message,
  });

  return {
    ok: status !== 'error',
    status,
    basDt: date,
    rowCount,
    newsSaved,
    newsFailed,
    steps,
    message,
  };
}

/* ------------------------------------------------------------------ */
/* 정규 배치(매일 14:00 KST)                                            */
/* ------------------------------------------------------------------ */

async function runDaily(): Promise<SyncResult> {
  const sb = getSupabaseServiceClient();
  const apiKey = getDataGoServiceKey();
  const parts: string[] = [];
  const steps: Record<string, StepResult> = {};

  let basDtIso: string | null = null;
  let status: SyncStatus = 'success';
  let rowCount = 0;
  let priceError: string | null = null;

  /* ---------- 1) 봇 합류 (add_bots: 시작일이 지난 bot_fill 리그, 05 봇명세·§17) ---------- */
  let addBotsStep: StepResult = { ok: true, leagues: 0, added: 0, failed: 0 };
  try {
    const today = kstTodayIso();
    const { data: botLeagues, error: botLeaguesErr } = await sb
      .from('leagues')
      .select('id')
      .eq('league_type', 'live')
      .eq('bot_fill', true)
      .is('bots_added_at', null)
      .is('closed_at', null)
      .lte('start_date', today)
      .limit(200);
    if (botLeaguesErr) throw new Error(botLeaguesErr.message);

    const ids = ((botLeagues ?? []) as Array<{ id: string }>).map((r) => r.id);
    let firstError: string | null = null;
    for (const leagueId of ids) {
      try {
        const { data: added, error: rpcErr } = await sb.rpc('add_bots', { p_league_id: leagueId });
        if (rpcErr) throw new Error(rpcErr.message);
        addBotsStep.leagues = Number(addBotsStep.leagues ?? 0) + 1;
        addBotsStep.added = Number(addBotsStep.added ?? 0) + Number(added ?? 0);
      } catch (e) {
        addBotsStep.failed = Number(addBotsStep.failed ?? 0) + 1;
        if (!firstError) firstError = errMessage(e);
      }
    }
    if (addBotsStep.failed) {
      addBotsStep.ok = false;
      addBotsStep.error = firstError ?? 'add_bots_failed';
      parts.push(`봇 추가 실패 ${addBotsStep.failed}건: ${addBotsStep.error}`);
    } else {
      parts.push(`봇 추가 ${addBotsStep.added}명`);
    }
  } catch (e) {
    addBotsStep = { ok: false, error: errMessage(e), leagues: 0, added: 0, failed: 0 };
    parts.push(`봇 추가 실패: ${addBotsStep.error}`);
  }
  steps.addBots = addBotsStep;

  /* ---------- 2) 봇 매매 (bot_trades: 진행 중 일반 리그의 지난 카드 하루, 시세 수집보다 먼저) ---------- */
  const cardDay = liveCardDayIso();
  let botTradesStep: StepResult = { ok: true, cardDay, leagues: 0, orders: 0, failed: 0 };
  try {
    const { data: activeLeagues, error: activeErr } = await sb
      .from('leagues')
      .select('id')
      .eq('league_type', 'live')
      .is('closed_at', null)
      .lte('start_date', cardDay)
      .gte('end_date', cardDay)
      .limit(200);
    if (activeErr) throw new Error(activeErr.message);
    const activeIds = ((activeLeagues ?? []) as Array<{ id: string }>).map((r) => r.id);

    if (activeIds.length > 0) {
      // 봇이 한 명 이상 들어 있는 리그만 부른다(봇 없는 리그에 bot_runs 행을 남기지 않음)
      const { data: botUsers, error: botUsersErr } = await sb
        .from('users')
        .select('id')
        .eq('is_bot', true)
        .limit(50);
      if (botUsersErr) throw new Error(botUsersErr.message);
      const botIds = ((botUsers ?? []) as Array<{ id: string }>).map((r) => r.id);

      let botLeagueIds: string[] = [];
      if (botIds.length > 0) {
        const found = new Set<string>();
        // 긴 .in() 목록으로 URL이 길어지지 않게 40개씩 나눠 조회한다
        for (let i = 0; i < activeIds.length; i += 40) {
          const chunk = activeIds.slice(i, i + 40);
          const { data: botMembers, error: botMembersErr } = await sb
            .from('league_members')
            .select('league_id')
            .in('user_id', botIds)
            .in('league_id', chunk);
          if (botMembersErr) throw new Error(botMembersErr.message);
          for (const r of (botMembers ?? []) as Array<{ league_id: string }>) found.add(r.league_id);
        }
        botLeagueIds = Array.from(found);
      }

      let firstError: string | null = null;
      for (const leagueId of botLeagueIds) {
        try {
          const { data: orders, error: rpcErr } = await sb.rpc('bot_trades', {
            p_league_id: leagueId,
            p_card_day: cardDay,
            p_run_by: 'cron',
          });
          if (rpcErr) throw new Error(rpcErr.message);
          botTradesStep.leagues = Number(botTradesStep.leagues ?? 0) + 1;
          botTradesStep.orders = Number(botTradesStep.orders ?? 0) + Number(orders ?? 0);
        } catch (e) {
          botTradesStep.failed = Number(botTradesStep.failed ?? 0) + 1;
          if (!firstError) firstError = errMessage(e);
        }
      }
      if (botTradesStep.failed) {
        botTradesStep.ok = false;
        botTradesStep.error = firstError ?? 'bot_trades_failed';
        parts.push(`봇 매매 실패 ${botTradesStep.failed}건: ${botTradesStep.error}`);
      } else {
        parts.push(`봇 매매 ${botTradesStep.orders}건`);
      }
    } else {
      parts.push('봇 매매 0건');
    }
  } catch (e) {
    botTradesStep = { ok: false, error: errMessage(e), cardDay, leagues: 0, orders: 0, failed: 0 };
    parts.push(`봇 매매 실패: ${botTradesStep.error}`);
  }
  steps.botTrades = botTradesStep;

  /* ---------- 3) 시세 수집 (금융위원회 주식시세정보 V3 → stocks · stock_prices) ---------- */
  let priceStep: StepResult = { ok: true, status: 'success', rowCount: 0 };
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
        const { error } = await sb.from('stock_prices').upsert(chunk, { onConflict: 'stock_id,bas_dt' });
        if (error) throw new Error(`stock_prices upsert: ${error.message}`);
      }

      const { data: updated, error: stockErr2 } = await sb.rpc('apply_daily_stock_prices', {
        p_bas_dt: iso,
      });
      if (stockErr2) throw new Error(stockErr2.message);

      rowCount = matched.length;
      status = 'success';
      parts.push(`시세 ${rowCount}건 저장`);
    }
    priceStep = { ok: true, status, rowCount, basDt: basDtIso };
  } catch (e) {
    status = 'error';
    priceError = errMessage(e);
    parts.push(`시세 수집 실패: ${priceError}`);
    priceStep = { ok: false, error: priceError, status: 'error', rowCount: 0 };
  }
  steps.prices = priceStep;

  /* ---------- 4) 뉴스 수집 (구글 뉴스 RSS → stock_news, 시세와 장애 분리 D-076) ---------- */
  let newsSaved = 0;
  let newsFailed = 0;
  const newsStep: StepResult = { ok: true, saved: 0, failed: 0 };
  try {
    // D-112: 뉴스 기준일 = 이번 배치에서 수집한 시세 기준일(basDtIso). 시세 호출이 실패했으면
    // stock_prices의 최신 기준일을 쓴다. 기준일이 없으면 엉뚱한 날짜에 붙이지 않도록 건너뛴다.
    let priceNewsDay: string | null = basDtIso;
    if (!priceNewsDay) {
      const { data: latestPrice } = await sb
        .from('stock_prices')
        .select('bas_dt')
        .order('bas_dt', { ascending: false })
        .limit(1)
        .maybeSingle();
      priceNewsDay = (latestPrice as { bas_dt?: string } | null)?.bas_dt ?? null;
    }
    const newsDay = priceNewsDay;
    if (!newsDay) {
      newsStep.skipped = 'no_price_date';
      parts.push('뉴스 수집 건너뜀: 시세 기준일이 없어요');
    } else {
    newsStep.basDt = newsDay;
    const { data: stockRows } = await sb.from('stocks').select('id,name').limit(1000);
    const stocks = (stockRows ?? []) as Array<{ id: string; name: string }>;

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
      // D-102·D-112: pubDate(KST)가 수집 기준일(시세 기준일 newsDay)과 같은 뉴스만 상위 3개까지 채택한다.
      // 해당 날짜 뉴스가 3건 미만이면 있는 만큼만 저장한다(오래된 뉴스로 채우지 않음).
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
    newsStep.saved = newsSaved;
    newsStep.failed = newsFailed;
    if (newsSaved === 0 && (existingNews?.length ?? 0) > 0) {
      newsStep.skipped = 'already_loaded';
      parts.push(
        `뉴스는 이미 적재돼 있어요(추가 0건${newsFailed > 0 ? `, 0건 재확인 ${newsFailed}종목` : ''})`,
      );
    } else {
      parts.push(
        `뉴스 ${newsSaved}건 저장${newsFailed > 0 ? ` (실패·건너뜀 ${newsFailed}종목)` : ''}`,
      );
    }
    }
  } catch (e) {
    newsFailed += 1;
    parts.push(`뉴스 수집 실패: ${errMessage(e)}`);
    newsStep.ok = false;
    newsStep.error = errMessage(e);
    newsStep.saved = newsSaved;
    newsStep.failed = newsFailed;
  }
  steps.news = newsStep;

  /* ---------- 5) 카드 하루 일괄 정산 (D-108, 정산 시각이 지난 카드 하루) ---------- */
  const settleStep: StepResult = { ok: true, settled: 0, applied: 0, blocked: 0, voided: 0, failed: 0 };
  try {
    const { data: res, error: rpcErr } = await sb.rpc('settle_due_cards', { p_limit: 200 });
    if (rpcErr) throw new Error(rpcErr.message);
    const r = (res ?? {}) as {
      settled?: number;
      applied?: number;
      blocked?: number;
      void?: number;
      failed?: number;
    };
    settleStep.settled = Number(r.settled ?? 0);
    settleStep.applied = Number(r.applied ?? 0);
    settleStep.blocked = Number(r.blocked ?? 0);
    settleStep.voided = Number(r.void ?? 0);
    settleStep.failed = Number(r.failed ?? 0);
    if (settleStep.failed) settleStep.ok = false;
    parts.push(
      `카드 정산 ${settleStep.settled}건(적용 ${settleStep.applied}·방패 ${settleStep.blocked}·무효 ${settleStep.voided})`,
    );
  } catch (e) {
    settleStep.ok = false;
    settleStep.error = errMessage(e);
    parts.push(`카드 정산 실패: ${settleStep.error}`);
  }
  steps.cardSettle = settleStep;

  /* ---------- 5) 기간 끝난 리그 자동 마감 확정 저장 (D-110) ---------- */
  const closeStep: StepResult = { ok: true, closed: 0, ids: [] as string[] };
  try {
    const { data: res, error: rpcErr } = await sb.rpc('close_expired_leagues', {});
    if (rpcErr) throw new Error(rpcErr.message);
    const r = (res ?? {}) as { closed?: number; ids?: string[] };
    closeStep.closed = Number(r.closed ?? 0);
    closeStep.ids = Array.isArray(r.ids) ? r.ids : [];
    parts.push(`자동 마감 ${closeStep.closed}리그`);
  } catch (e) {
    closeStep.ok = false;
    closeStep.error = errMessage(e);
    parts.push(`자동 마감 실패: ${closeStep.error}`);
  }
  steps.autoClose = closeStep;

  /* ---------- 6) 일일 계정 지표 (전날 KST 수치 → daily_metrics, C6·§16) ---------- */
  const yDay = kstDateOffsetIso(-1);
  const metricsStep: StepResult = {
    ok: true,
    metricDate: yDay,
    newUsers: 0,
    deviceLinks: 0,
    linkFailures: 0,
    linkBlocks: 0,
  };
  try {
    const yStartMs = Date.parse(`${yDay}T00:00:00+09:00`);
    const yEndMs = yStartMs + 24 * 3600 * 1000;
    const lookbackMs = 15 * 60 * 1000;

    // 신규 가입 수(목업·봇 제외)
    const { count: newUsers, error: newUsersErr } = await sb
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('is_bot', false)
      .gte('created_at', new Date(yStartMs).toISOString())
      .lt('created_at', new Date(yEndMs).toISOString());
    if (newUsersErr) throw new Error(newUsersErr.message);

    // 복구 코드 입력 기록(성공·실패·차단). 차단은 아직 입력 행이 남지 않으므로
    // 15분 안 실패 5회에 도달한 기기(auth_id)를 그날 차단이 걸린 기기로 센다.
    const { data: attemptRows, error: attemptErr } = await sb
      .from('recovery_attempts')
      .select('auth_id,succeeded,created_at')
      .gte('created_at', new Date(yStartMs - lookbackMs).toISOString())
      .lt('created_at', new Date(yEndMs).toISOString())
      .order('created_at', { ascending: true })
      .limit(5000);
    if (attemptErr) throw new Error(attemptErr.message);

    let deviceLinks = 0;
    let linkFailures = 0;
    const failsByAuth = new Map<string, number[]>();
    for (const r of (attemptRows ?? []) as Array<{
      auth_id: string;
      succeeded: boolean;
      created_at: string;
    }>) {
      const t = Date.parse(r.created_at);
      if (!Number.isFinite(t) || t < yStartMs || t >= yEndMs) continue;
      if (r.succeeded) {
        deviceLinks += 1;
      } else {
        linkFailures += 1;
        const arr = failsByAuth.get(r.auth_id) ?? [];
        arr.push(t);
        failsByAuth.set(r.auth_id, arr);
      }
    }
    let linkBlocks = 0;
    for (const times of failsByAuth.values()) {
      times.sort((a, b) => a - b);
      for (let i = 0; i < times.length; i += 1) {
        const t = times[i];
        if (t < yStartMs || t >= yEndMs) continue;
        let countInWindow = 0;
        for (let j = i; j >= 0 && times[j] > t - lookbackMs; j -= 1) countInWindow += 1;
        if (countInWindow >= 5) {
          // 차단이 걸린 순간(실패 5회째). 이 기기는 그날 차단 1회로 센다.
          linkBlocks += 1;
          break;
        }
      }
    }

    const { error: upsertErr } = await sb.from('daily_metrics').upsert(
      {
        metric_date: yDay,
        new_users: newUsers ?? 0,
        device_links: deviceLinks,
        link_failures: linkFailures,
        link_blocks: linkBlocks,
      },
      { onConflict: 'metric_date' },
    );
    if (upsertErr) throw new Error(upsertErr.message);

    metricsStep.newUsers = newUsers ?? 0;
    metricsStep.deviceLinks = deviceLinks;
    metricsStep.linkFailures = linkFailures;
    metricsStep.linkBlocks = linkBlocks;
    parts.push(`지표 ${yDay} 저장`);
  } catch (e) {
    metricsStep.ok = false;
    metricsStep.error = errMessage(e);
    parts.push(`지표 저장 실패: ${metricsStep.error}`);
  }
  steps.dailyMetrics = metricsStep;

  /* ---------- 7) 만료 정리 (purge_expired → 익명 auth 계정 삭제, D-071·D-072·§15) ---------- */
  const purgeStep: StepResult = {
    ok: true,
    leaguesDeleted: 0,
    usersDeleted: 0,
    authDeleted: 0,
    authDeleteFailed: 0,
  };
  try {
    const { data: purgeData, error: purgeErr } = await sb.rpc('purge_expired', { p_limit: 50 });
    if (purgeErr) throw new Error(purgeErr.message);
    const res = (purgeData ?? {}) as {
      leagues_deleted?: number;
      users_deleted?: number;
      auth_ids?: string[];
    };
    purgeStep.leaguesDeleted = Number(res.leagues_deleted ?? 0);
    purgeStep.usersDeleted = Number(res.users_deleted ?? 0);

    const authIds = Array.isArray(res.auth_ids) ? res.auth_ids : [];
    let firstError: string | null = null;
    for (const authId of authIds) {
      try {
        const { error: delErr } = await sb.auth.admin.deleteUser(authId);
        if (delErr) throw new Error(delErr.message);
        purgeStep.authDeleted = Number(purgeStep.authDeleted ?? 0) + 1;
      } catch (e) {
        purgeStep.authDeleteFailed = Number(purgeStep.authDeleteFailed ?? 0) + 1;
        if (!firstError) firstError = errMessage(e);
      }
    }
    if (purgeStep.authDeleteFailed) {
      purgeStep.ok = false;
      purgeStep.error = firstError ?? 'auth_delete_failed';
      parts.push(
        `정리 리그 ${purgeStep.leaguesDeleted}·계정 ${purgeStep.usersDeleted} (인증 계정 삭제 실패 ${purgeStep.authDeleteFailed}건)`,
      );
    } else {
      parts.push(`정리 리그 ${purgeStep.leaguesDeleted}·계정 ${purgeStep.usersDeleted}`);
    }
  } catch (e) {
    purgeStep.ok = false;
    purgeStep.error = errMessage(e);
    parts.push(`정리 실패: ${purgeStep.error}`);
  }
  steps.purge = purgeStep;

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
    steps,
    message,
  };
}

export async function runPriceSync(opts: { date: string | null }): Promise<SyncResult> {
  if (opts.date) return runManualDate(opts.date);
  return runDaily();
}
