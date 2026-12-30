'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMock, type OrderResult } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import { StockChart } from '@/components/StockChart';
import { CardIcon, RobotAvatar } from '@/components/PixelSprite';
import { CountUpWon, OrderBurst } from '@/components/Juice';
import { MOCK_CARD_DAY, type NewsItem } from '@/lib/mock/data';
import { fetchTmNews } from '@/lib/supabase/db';
import { TmDayTimer } from '@/components/TmDayTimer';

export default function TradePage() {
  const params = useParams<{ id: string }>();
  const leagueId = typeof params?.id === 'string' ? params.id : '';
  const {
    state,
    hydrated,
    currentUser,
    getLeague,
    getTheme,
    getStock,
    getMember,
    getActiveEffects,
    getCardState,
    placeOrder,
    getUser,
    isLive,
    advanceTm,
  } = useMock();
  const { t, formatWon, formatPct, changeClass } = useI18n();
  const { showToast } = useToast();

  const league = getLeague(leagueId);
  const theme = league ? getTheme(league.themeId) : undefined;
  const myMember = getMember(leagueId);
  const deleted = state.deletedLeagueIds.includes(leagueId);

  const stockList = useMemo(() => {
    if (!theme) return [];
    const excluded =
      league?.leagueType === 'time_machine' ? league.excludedStockIds ?? [] : [];
    return theme.stockIds
      .filter((id) => !excluded.includes(id))
      .map((id) => getStock(id, leagueId))
      .filter((s): s is NonNullable<typeof s> => !!s);
  }, [theme, getStock, league?.leagueType, league?.excludedStockIds, leagueId]);

  const [selectedId, setSelectedId] = useState<string>('');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [qty, setQty] = useState('1');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [burstId, setBurstId] = useState(0);

  useEffect(() => {
    if (stockList.length > 0 && !stockList.some((s) => s.id === selectedId)) {
      setSelectedId(stockList[0].id);
    }
  }, [stockList, selectedId]);

  useEffect(() => {
    setErrorMsg(null);
    setQty('1');
    setConfirmOpen(false);
  }, [selectedId, side]);

  // D-116: 타임머신 리그 뉴스 — 현재 가상일 기준일(tmPriceMap baseDate)이 바뀔 때마다 온디맨드 API로 불러온다.
  // 이미 stock_news에 있으면 즉시 반환되고, 없는 종목만 서버가 수집한다(매매 동작은 막지 않음).
  const isTmLeague = league?.leagueType === 'time_machine';
  const tmBaseDate =
    isTmLeague && league?.status === 'active' ? stockList[0]?.baseDate ?? null : null;
  const [tmNews, setTmNews] = useState<NewsItem[]>([]);
  const [tmNewsDate, setTmNewsDate] = useState<string | null>(null);
  const [tmNewsLoading, setTmNewsLoading] = useState(false);
  useEffect(() => {
    if (!isLive || !isTmLeague || !tmBaseDate) {
      setTmNews([]);
      setTmNewsDate(null);
      setTmNewsLoading(false);
      return undefined;
    }
    let cancelled = false;
    setTmNewsLoading(true);
    (async () => {
      try {
        const { getSupabaseBrowserClient } = await import('@/lib/supabase/client');
        const sb = getSupabaseBrowserClient();
        const { data } = await sb.auth.getSession();
        const token = data.session?.access_token ?? null;
        const res = await fetchTmNews(leagueId, token);
        if (cancelled) return;
        if (!res) {
          setTmNews([]);
          setTmNewsDate(tmBaseDate);
          return;
        }
        setTmNewsDate(res.basDt);
        setTmNews(
          res.news.map((n) => {
            const raw = n.title ?? '';
            const idx = raw.lastIndexOf(' - ');
            return {
              id: `tmnews-${n.stock_id}-${n.rank}`,
              stockId: n.stock_id,
              rank: n.rank,
              title: idx > 0 ? raw.slice(0, idx) : raw,
              publisher: idx > 0 ? raw.slice(idx + 3) : '',
              link: n.link,
              pubDate: n.bas_dt,
              baseDate: n.bas_dt,
            };
          }),
        );
      } catch {
        if (!cancelled) {
          setTmNews([]);
          setTmNewsDate(tmBaseDate);
        }
      } finally {
        if (!cancelled) setTmNewsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLive, isTmLeague, leagueId, tmBaseDate]);

  // D-117: 타임머신 하루 경계(00:00)에 advance_tm을 즉시 호출해 새 가상일 가격·뉴스 기준일을 반영한다
  const handleTmDayEnd = useCallback(() => {
    if (!isLive) return;
    void advanceTm(leagueId);
  }, [advanceTm, isLive, leagueId]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center text-[#6B5A42]">···</div>;
  }

  if (deleted || !league) {
    return (
      <div className="pixel-panel mx-auto max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">
          {deleted ? t('league.deleted') : t('league.notFound')}
        </h1>
        <Link href="/" className="pixel-btn mt-4">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }

  if (!myMember) {
    return (
      <div className="pixel-panel mx-auto max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{league.name}</h1>
        <p className="mt-2 text-sm text-[#5A4A35]">{t('trade.err.closed')}</p>
        <Link href="/" className="pixel-btn pixel-btn-cream mt-4">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }

  const stock = getStock(selectedId, leagueId) ?? stockList[0];
  if (!stock) {
    return (
      <div className="pixel-panel p-8 text-center text-[#6B5A42]">{t('trade.err.not_found')}</div>
    );
  }

  const myEffects = getActiveEffects(leagueId);
  const attackEffects = myEffects.filter((e) => e.cardCode !== 'shield');
  const orderBlock = myEffects.find((e) => e.cardCode === 'order_block');
  const stockLock = myEffects.find(
    (e) => e.cardCode === 'stock_lock' && e.stockId === stock.id,
  );
  const cashFreeze = myEffects.find((e) => e.cardCode === 'cash_freeze');
  const feeBomb = myEffects.find((e) => e.cardCode === 'fee_bomb');

  const todayOrderCount = state.orders.filter(
    (o) =>
      o.memberId === myMember.id &&
      o.cardDay === (getCardState(leagueId)?.cardDay ?? MOCK_CARD_DAY),
  ).length;
  const orderBlocked = !!orderBlock && todayOrderCount >= 1;

  const holding = myMember.holdings.find((h) => h.stockId === stock.id);
  const heldQty = holding?.quantity ?? 0;
  const availableCash = cashFreeze ? Math.floor(myMember.cash * 0.7) : myMember.cash;
  const feeRate = feeBomb ? 0.01 : 0;
  const unitCost = stock.price + (feeBomb ? Math.round(stock.price * feeRate) : 0);
  const maxBuy = Math.max(0, Math.floor(availableCash / Math.max(1, unitCost)));

  const qtyNum = Number(qty);
  const qtyValid = Number.isInteger(qtyNum) && qtyNum >= 1;
  const estimated = Math.round(stock.price * (qtyValid ? qtyNum : 0));
  const estimatedFee = feeBomb ? Math.round(estimated * feeRate) : 0;

  const isActive = league.status === 'active';
  const disabledReason = !isActive
    ? league.status === 'scheduled'
      ? t('trade.err.before_start', { date: league.startDate ?? league.tmStartDate ?? '' })
      : t('trade.err.closed')
    : stock.isSuspended
      ? t('trade.suspendedMsg')
      : null;

  // D-112: 표시 중인 시세 기준일(stock.baseDate)과 같은 날짜의 뉴스만 보여 준다.
  const news = state.news
    .filter((n) => n.stockId === stock.id && (!n.baseDate || n.baseDate === stock.baseDate))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3);
  // D-116: 타임머신 리그는 API가 돌려준 가상일 기준일 뉴스 중 선택 종목의 최신 3건을 보여 준다.
  const displayNews = isTmLeague
    ? tmNews
        .filter((n) => n.stockId === stock.id && (!n.baseDate || !tmNewsDate || n.baseDate === tmNewsDate))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 3)
    : news;
  const newsDateBadge = isTmLeague ? tmNewsDate ?? tmBaseDate : isLive ? stock.baseDate : null;

  const delta = stock.price - stock.prevPrice;

  const validateBeforeConfirm = () => {
    setErrorMsg(null);
    if (disabledReason) {
      setErrorMsg(disabledReason);
      return false;
    }
    if (!qtyValid) {
      setErrorMsg(t('trade.invalidQty'));
      return false;
    }
    if (orderBlocked && orderBlock) {
      const from = getUser(orderBlock.fromUserId);
      setErrorMsg(t('trade.err.order_block', { name: from?.nickname ?? '?' }));
      return false;
    }
    if (stockLock) {
      const from = getUser(stockLock.fromUserId);
      setErrorMsg(t('trade.err.stock_lock', { name: from?.nickname ?? '?', stock: stock.name }));
      return false;
    }
    if (side === 'buy' && qtyNum > maxBuy) {
      setErrorMsg(t('trade.err.insufficient_cash', { max: maxBuy }));
      return false;
    }
    if (side === 'sell' && qtyNum > heldQty) {
      setErrorMsg(t('trade.err.insufficient_shares', { qty: heldQty }));
      return false;
    }
    return true;
  };

  const askOrder = () => {
    if (validateBeforeConfirm()) setConfirmOpen(true);
  };

  const mapOrderError = (res: Extract<OrderResult, { ok: false }>) => {
    switch (res.error) {
      case 'insufficient_cash':
        return t('trade.err.insufficient_cash', { max: res.max ?? 0 });
      case 'insufficient_shares':
        return t('trade.err.insufficient_shares', { qty: res.held ?? 0 });
      case 'order_block':
        return t('trade.err.order_block', { name: res.fromName ?? '?' });
      case 'stock_lock':
        return t('trade.err.stock_lock', { name: res.fromName ?? '?', stock: res.stockName ?? stock.name });
      case 'suspended':
        return t('trade.err.suspended');
      case 'not_in_theme':
        return t('trade.err.not_in_theme');
      case 'not_found':
        return t('trade.err.not_found');
      case 'before_start':
        return t('trade.err.before_start', { date: league.startDate ?? league.tmStartDate ?? '' });
      case 'closed':
        return t('trade.err.closed');
      case 'invalid_qty':
        return t('trade.invalidQty');
      default:
        return t('trade.err.generic');
    }
  };

  const executeOrder = async () => {
    const res = await placeOrder(leagueId, stock.id, side, qtyNum);
    setConfirmOpen(false);
    if (res.ok) {
      const sideLabel = t(side === 'buy' ? 'trade.buy' : 'trade.sell');
      showToast(t('trade.ordered', { side: sideLabel, qty: qtyNum }));
      setBurstId(Date.now());
      setQty('1');
      setErrorMsg(null);
    } else {
      const msg = mapOrderError(res);
      setErrorMsg(msg);
      showToast(msg);
    }
  };

  const changeQty = (next: number) => {
    setQty(String(Math.max(1, Math.floor(next))));
  };

  const stepBtn =
    'flex h-12 w-12 shrink-0 items-center justify-center border-[3px] border-[#3A2C18] bg-gold font-display text-2xl font-bold text-navy shadow-[0_4px_0_0_#8A6A1F] active:translate-y-[2px] active:shadow-[0_2px_0_0_#8A6A1F] disabled:opacity-40';

  return (
    <div className="space-y-4">
      {/* Title + status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-xl font-bold text-navy">
            📈 {t('trade.title')}
          </h1>
          {theme && (
            <span className="pixel-badge pixel-badge-gold">
              {t('lobby.theme')}: {theme.name}
            </span>
          )}
          <span className="font-pixel text-[11px] text-[#6B5A42]">
            {t('head.priceDate', { date: stock.baseDate })}
          </span>
        </div>
        <Link href={`/leagues/${leagueId}`} className="pixel-btn pixel-btn-cream pixel-btn-sm">
          ← {league.name}
        </Link>
      </div>

      {/* D-117: 타임머신 실시간 시간 경과 — Day N/M·단계 배지·MM:SS·도트 프로그레스 바 */}
      {isTmLeague && league.status === 'active' && league.startedAt && (
        <TmDayTimer
          startedAt={league.startedAt}
          dayMinutes={league.tmDayMinutes ?? 5}
          tradingDays={league.tmTradingDays ?? 20}
          dateLabel={stock.baseDate}
          onDayEnd={handleTmDayEnd}
        />
      )}

      {/* Stock chips */}
      <div>
        <div className="mb-1 font-pixel text-[11px] text-[#6B5A42]">{t('trade.chipsLabel')}</div>
        <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-pixel">
          {stockList.map((s) => {
            const selected = s.id === stock.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                className={`flex min-h-[62px] min-w-[132px] shrink-0 flex-col justify-center border-[3px] px-2.5 py-1.5 text-left transition-transform ${
                  selected
                    ? '-translate-y-0.5 border-[#3A2C18] bg-gold shadow-[0_4px_0_0_#8A6A1F]'
                    : 'border-[#3A2C18] bg-[#FFF9E8] shadow-[0_3px_0_0_#B99A5B] hover:-translate-y-0.5'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span className="font-bold text-navy">{s.name}</span>
                  {s.isSuspended && (
                    <span className="pixel-badge pixel-badge-red text-[9px]">
                      {t('trade.suspended')}
                    </span>
                  )}
                </div>
                <div className="font-pixel text-[11px] text-[#2A2318]">
                  {formatWon(s.price)}{' '}
                  <span className={`font-bold ${changeClass(s.changeRate)}`}>
                    {formatPct(s.changeRate)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        {/* Chart panel */}
        <section className="pixel-panel-navy relative p-3 sm:p-4">
          <div className="pixel-panel flex flex-col gap-2 p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-2xl font-bold text-navy">{stock.name}</h2>
                  <span className="font-pixel text-[11px] text-[#6B5A42]">{stock.code}</span>
                  {stock.isSuspended && (
                    <span className="pixel-badge pixel-badge-red">{t('trade.suspended')}</span>
                  )}
                </div>
                <div className="font-pixel text-[11px] text-[#6B5A42]">
                  {stock.market} · {t('head.priceDate', { date: stock.baseDate })}
                </div>
              </div>
              <div className="text-right">
                <div className="font-display text-[28px] font-bold leading-none text-navy sm:text-[34px]">
                  <CountUpWon value={stock.price} />
                </div>
                <div className={`mt-1 font-display text-sm font-bold ${changeClass(stock.changeRate)}`}>
                  {delta < 0 ? '▼' : delta > 0 ? '▲' : '■'}{' '}
                  {delta === 0 ? '' : delta < 0 ? '-' : '+'}
                  {formatWon(Math.abs(delta))} ({formatPct(stock.changeRate)})
                </div>
              </div>
            </div>
            <StockChart stock={stock} />
            <div className="flex flex-wrap items-center justify-between gap-1 font-pixel text-[10px] text-[#6B5A42]">
              <span>{t('trade.priceNote')}</span>
              <span>{t('notice.source', { date: stock.baseDate })}</span>
            </div>
          </div>
        </section>

        {/* Order panel */}
        <section className="pixel-panel-navy p-2 sm:p-3">
          <div className="pixel-panel relative flex flex-col gap-3 p-3 sm:p-4">
            {/* effect notices */}
            {attackEffects.length > 0 && (
              <div className="space-y-1 border-2 border-[#B8860B] bg-[#FFF3C4] p-2">
                <div className="font-pixel text-[11px] font-bold text-[#7A5A18]">
                  ⚡ {t('trade.effectTitle')}
                </div>
                {attackEffects.map((eff) => {
                  const from = getUser(eff.fromUserId);
                  let text = t(`card.${eff.cardCode}.name`);
                  if (eff.cardCode === 'order_block') text = t('trade.effect.order_block');
                  else if (eff.cardCode === 'stock_lock')
                    text = t('trade.effect.stock_lock', {
                      stock: getStock(eff.stockId ?? '', leagueId)?.name ?? '',
                    });
                  else if (eff.cardCode === 'cash_freeze') text = t('trade.effect.cash_freeze');
                  else if (eff.cardCode === 'fee_bomb') text = t('trade.effect.fee_bomb');
                  return (
                    <div key={eff.id} className="flex items-center gap-1.5 text-xs text-[#4E3B18]">
                      <CardIcon code={eff.cardCode} size={18} />
                      <span className="font-bold">{text}</span>
                      <span className="ml-auto font-pixel text-[10px]">
                        {from?.nickname}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Buy / Sell tabs */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setSide('buy')}
                className={`min-h-[48px] border-[3px] border-[#3A2C18] font-display text-lg font-bold ${
                  side === 'buy'
                    ? 'bg-up text-cream shadow-[inset_0_0_0_2px_#FFF9E8]'
                    : 'bg-navy text-cream/70 hover:bg-navy-soft'
                }`}
              >
                {t('trade.buy')}
              </button>
              <button
                type="button"
                onClick={() => setSide('sell')}
                className={`min-h-[48px] border-[3px] border-[#3A2C18] font-display text-lg font-bold ${
                  side === 'sell'
                    ? 'bg-down text-cream shadow-[inset_0_0_0_2px_#FFF9E8]'
                    : 'bg-navy text-cream/70 hover:bg-navy-soft'
                }`}
              >
                {t('trade.sell')}
              </button>
            </div>

            {!isActive ? (
              <div className="pixel-inset space-y-2 p-3 text-center">
                <div className="text-sm font-bold text-navy">{disabledReason}</div>
                <Link href={`/leagues/${leagueId}`} className="pixel-btn pixel-btn-sm">
                  {league.status === 'scheduled'
                    ? t('trade.backToLeague')
                    : t('trade.closedLink')}
                </Link>
              </div>
            ) : (
              <>
                <div className="pixel-inset px-3 py-2 text-center font-bold text-[#3A2C18]">
                  {t('trade.holding', {
                    qty: heldQty,
                    amount: formatWon(side === 'buy' ? availableCash : myMember.cash),
                  })}
                </div>
                {cashFreeze && (
                  <div className="text-center font-pixel text-[10px] text-[#1E88E5]">
                    ❄ {t('trade.freezeNote', { amount: formatWon(availableCash) })}
                  </div>
                )}

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    className={stepBtn}
                    onClick={() => changeQty((qtyValid ? qtyNum : 1) - 1)}
                    disabled={!qtyValid || qtyNum <= 1}
                    aria-label="minus"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    className="pixel-input w-24 text-center font-display text-2xl font-bold"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    aria-label={t('trade.confirmQty')}
                  />
                  <button
                    type="button"
                    className={stepBtn}
                    onClick={() => changeQty((qtyValid ? qtyNum : 0) + 1)}
                    aria-label="plus"
                  >
                    ＋
                  </button>
                  <span className="font-bold text-navy">{t('trade.qty')}</span>
                </div>

                <div className="flex flex-wrap justify-center gap-1.5">
                  {([1, 5, 10] as number[]).map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="pixel-chip min-h-[34px] cursor-pointer hover:bg-[#FFF3C4]"
                      onClick={() => changeQty(n)}
                    >
                      {n}
                      {t('trade.qty')}
                    </button>
                  ))}
                  {side === 'buy' ? (
                    <button
                      type="button"
                      className="pixel-chip min-h-[34px] cursor-pointer hover:bg-[#FFF3C4]"
                      onClick={() => changeQty(maxBuy || 1)}
                    >
                      {t('trade.maxBuy', { qty: maxBuy })}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pixel-chip min-h-[34px] cursor-pointer hover:bg-[#FFF3C4]"
                      onClick={() => changeQty(heldQty || 1)}
                    >
                      {t('trade.maxBuy', { qty: heldQty })}
                    </button>
                  )}
                </div>

                {!qtyValid && qty.length > 0 && (
                  <div className="text-center text-xs font-bold text-up">{t('trade.invalidQty')}</div>
                )}

                <div className="pixel-inset flex items-center justify-between gap-2 px-3 py-2.5">
                  <span className="font-bold text-[#5A4A35]">{t('trade.estimate')}</span>
                  <CountUpWon value={estimated} className="font-display text-xl font-bold text-navy" />
                </div>

                {errorMsg && (
                  <div className="border-2 border-up bg-[#FFE9E8] px-2.5 py-2 text-xs font-bold text-up">
                    {errorMsg}
                  </div>
                )}

                {stock.isSuspended ? (
                  <div className="border-2 border-[#8E1B18] bg-[#FFE9E8] px-3 py-2 text-center text-sm font-bold text-up">
                    {t('trade.suspendedMsg')}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!qtyValid}
                    className={`pixel-btn px-btn w-full py-3 font-display text-lg ${
                      side === 'buy' ? 'pixel-btn-red' : 'pixel-btn-blue'
                    }`}
                    onClick={askOrder}
                  >
                    {side === 'buy' ? t('trade.buyBtn') : t('trade.sellBtn')} →
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* News */}
      <section className="pixel-panel p-4 sm:p-5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="font-display text-lg font-bold text-navy">
            📰 {t('trade.newsTitle')}
          </h2>
          <span className="pixel-badge pixel-badge-cream">{stock.name}</span>
          {isLive && newsDateBadge && (
            <span className="pixel-badge pixel-badge-cream text-[10px]">{newsDateBadge}</span>
          )}
          <span className="pixel-badge pixel-badge-gold text-[10px]">
            {isLive ? t('data.live') : t('trade.newsMock')}
          </span>
        </div>
        {isTmLeague && tmNewsLoading ? (
          <p className="animate-pulse text-sm text-[#5A4A35]" aria-live="polite">
            ··· {t('trade.newsLoading')}
          </p>
        ) : displayNews.length === 0 ? (
          <p className="text-sm text-[#5A4A35]">{t('trade.newsNone')}</p>
        ) : (
          <ul className="space-y-1.5">
            {displayNews.map((n) => (
              <li key={n.id}>
                <a
                  href={n.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[44px] items-center gap-2 border-2 border-[#B99A5B] bg-[#FFFDF5] px-2.5 py-1.5 hover:bg-[#FFF3C4]"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center border-2 border-navy bg-down font-pixel text-[10px] font-bold text-cream">
                    N
                  </span>
                  <span className="font-bold text-[#2A2318]">{n.publisher}</span>
                  <span className="text-[#7A6A52]">|</span>
                  <span className="flex-1 text-sm text-navy underline decoration-dotted underline-offset-2">
                    {n.title}
                  </span>
                  <span className="hidden font-pixel text-[10px] text-[#6B5A42] sm:inline">
                    {n.pubDate}
                  </span>
                  <span className="font-pixel text-[10px] text-[#8A6A1F]">↗</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex items-center gap-2 text-[11px] text-[#6B5A42]">
          <RobotAvatar size={18} />
          <span>{t('trade.priceNote')}</span>
        </div>
      </section>

      {burstId > 0 && <OrderBurst burstId={burstId} />}

      {/* Order confirm modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t('trade.confirmTitle')}
        footer={
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              onClick={() => setConfirmOpen(false)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className={`pixel-btn ${side === 'buy' ? 'pixel-btn-red' : 'pixel-btn-blue'}`}
              onClick={executeOrder}
            >
              {t('trade.confirmYes')}
            </button>
          </>
        }
      >
        <dl className="space-y-2 text-sm">
          <div className="flex items-center justify-between border-b-2 border-dashed border-[#B99A5B] pb-1.5">
            <dt className="text-[#6B5A42]">{t('trade.confirmStock')}</dt>
            <dd className="font-bold text-navy">
              {stock.name} <span className="font-pixel text-[11px] text-[#6B5A42]">{stock.code}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between border-b-2 border-dashed border-[#B99A5B] pb-1.5">
            <dt className="text-[#6B5A42]">{t('trade.confirmSide')}</dt>
            <dd
              className={`pixel-badge ${
                side === 'buy' ? 'pixel-badge-red' : 'pixel-badge-blue'
              }`}
            >
              {t(side === 'buy' ? 'trade.buy' : 'trade.sell')}
            </dd>
          </div>
          <div className="flex items-center justify-between border-b-2 border-dashed border-[#B99A5B] pb-1.5">
            <dt className="text-[#6B5A42]">{t('trade.confirmQty')}</dt>
            <dd className="font-bold text-navy">
              {qtyNum}
              {t('trade.qty')}
            </dd>
          </div>
          <div className="flex items-center justify-between border-b-2 border-dashed border-[#B99A5B] pb-1.5">
            <dt className="text-[#6B5A42]">{t('trade.confirmPrice')}</dt>
            <dd className="font-bold text-navy">{formatWon(stock.price)}</dd>
          </div>
          {feeBomb && (
            <div className="flex items-center justify-between border-b-2 border-dashed border-[#B99A5B] pb-1.5">
              <dt className="text-[#6B5A42]">{t('trade.confirmFee')}</dt>
              <dd className="font-bold text-up">{formatWon(estimatedFee)}</dd>
            </div>
          )}
          <div className="pixel-inset flex items-center justify-between px-3 py-2">
            <dt className="font-bold text-navy">{t('trade.confirmAmount')}</dt>
            <dd className="font-display text-xl font-bold text-navy">
              {formatWon(side === 'buy' ? estimated + estimatedFee : estimated - estimatedFee)}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-[#6B5A42]">{t('trade.confirmNote')}</p>
      </Modal>
    </div>
  );
}
