'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { CountUpPct, CountUpWon } from '@/components/Juice';

export default function PortfolioPage() {
  const params = useParams<{ id: string }>();
  const leagueId = typeof params?.id === 'string' ? params.id : '';
  const { state, hydrated, getLeague, getMember, getStock, getMemberStats } = useMock();
  const { t, formatWon, formatPct, changeClass } = useI18n();

  const league = getLeague(leagueId);
  const deleted = state.deletedLeagueIds.includes(leagueId);
  const member = getMember(leagueId);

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
  if (!member) {
    return (
      <div className="pixel-panel mx-auto max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{league.name}</h1>
        <Link href="/" className="pixel-btn pixel-btn-cream mt-4">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }

  const stats = getMemberStats(league, member);
  const holdings = member.holdings
    .filter((h) => h.quantity > 0)
    .map((h) => {
      const stock = getStock(h.stockId, leagueId);
      const price = stock?.price ?? 0;
      const value = price * h.quantity;
      const pl = (price - h.avgPrice) * h.quantity;
      const plPct = h.avgPrice > 0 ? ((price - h.avgPrice) / h.avgPrice) * 100 : 0;
      return { h, stock, price, value, pl, plPct };
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">💼 {t('pf.title')}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href={`/leagues/${leagueId}/trade`} className="pixel-btn pixel-btn-sm">
            {t('pf.toTrade')} →
          </Link>
          <Link href={`/leagues/${leagueId}/orders`} className="pixel-btn pixel-btn-cream pixel-btn-sm">
            {t('pf.toOrders')}
          </Link>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="pixel-panel p-4">
          <div className="font-pixel text-[11px] text-[#6B5A42]">{t('pf.cash')}</div>
          <CountUpWon value={stats.cash} className="mt-1 block font-display text-2xl font-bold text-navy" />
        </div>
        <div className="pixel-panel p-4">
          <div className="font-pixel text-[11px] text-[#6B5A42]">{t('pf.total')}</div>
          <CountUpWon value={stats.total} className="mt-1 block font-display text-2xl font-bold text-navy" />
        </div>
        <div className="pixel-panel p-4">
          <div className="font-pixel text-[11px] text-[#6B5A42]">{t('pf.return')}</div>
          <CountUpPct
            value={stats.returnPct}
            className={`mt-1 block font-display text-2xl font-bold ${changeClass(stats.returnPct)}`}
          />
        </div>
      </div>

      <section className="pixel-panel p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-navy">📦 {t('pf.holdings')}</h2>
          <span className="pixel-badge pixel-badge-gold">{holdings.length}</span>
        </div>

        {holdings.length === 0 ? (
          <div className="pixel-inset flex flex-col items-center gap-3 p-6 text-center">
            <div className="font-display font-bold text-navy">{t('pf.empty')}</div>
            <div className="text-sm text-[#6B5A42]">{t('pf.emptyDesc')}</div>
            {league.status === 'active' && (
              <Link href={`/leagues/${leagueId}/trade`} className="pixel-btn">
                {t('pf.toTrade')} →
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-pixel">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                  <th className="px-2 py-2 text-left">{t('pf.colStock')}</th>
                  <th className="px-2 py-2 text-right">{t('pf.colQty')}</th>
                  <th className="px-2 py-2 text-right">{t('pf.colAvg')}</th>
                  <th className="px-2 py-2 text-right">{t('pf.colCurrent')}</th>
                  <th className="px-2 py-2 text-right">{t('pf.colValue')}</th>
                  <th className="px-2 py-2 text-right">{t('pf.colPl')}</th>
                  <th className="px-2 py-2 text-center" />
                </tr>
              </thead>
              <tbody>
                {holdings.map(({ h, stock, price, value, pl, plPct }) => (
                  <tr key={h.stockId} className="border-b-2 border-dashed border-[#D8C79E]">
                    <td className="px-2 py-2">
                      <div className="font-bold text-navy">{stock?.name ?? h.stockId}</div>
                      <div className="font-pixel text-[10px] text-[#6B5A42]">{stock?.code}</div>
                    </td>
                    <td className="px-2 py-2 text-right font-bold">{h.quantity}</td>
                    <td className="px-2 py-2 text-right">{formatWon(h.avgPrice)}</td>
                    <td className="px-2 py-2 text-right">{formatWon(price)}</td>
                    <td className="px-2 py-2 text-right font-bold">{formatWon(value)}</td>
                    <td className={`px-2 py-2 text-right font-bold ${changeClass(pl)}`}>
                      {pl > 0 ? '+' : pl < 0 ? '-' : ''}
                      {formatWon(Math.abs(pl))}
                      <div className="font-pixel text-[10px]">{formatPct(plPct)}</div>
                    </td>
                    <td className="px-2 py-2 text-right">
                      {league.status === 'active' && (
                        <Link
                          href={`/leagues/${leagueId}/trade`}
                          className="pixel-btn pixel-btn-cream pixel-btn-sm min-h-[36px]"
                        >
                          {t('pf.order')}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
