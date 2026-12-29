'use client';

import React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { formatKstDateTime } from '@/lib/mock/data';

export default function OrdersPage() {
  const params = useParams<{ id: string }>();
  const leagueId = typeof params?.id === 'string' ? params.id : '';
  const { state, hydrated, getLeague, getMember, getStock, getLeagueOrders } = useMock();
  const { t, formatWon } = useI18n();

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

  const orders = getLeagueOrders(leagueId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">🧾 {t('od.title')}</h1>
        <div className="flex flex-wrap gap-2">
          <Link href={`/leagues/${leagueId}/portfolio`} className="pixel-btn pixel-btn-cream pixel-btn-sm">
            ← {t('nav.assets')}
          </Link>
          <Link href={`/leagues/${leagueId}/trade`} className="pixel-btn pixel-btn-sm">
            {t('nav.trade')} →
          </Link>
        </div>
      </div>

      <section className="pixel-panel p-4 sm:p-5">
        {orders.length === 0 ? (
          <div className="pixel-inset p-6 text-center text-sm text-[#5A4A35]">{t('od.empty')}</div>
        ) : (
          <div className="overflow-x-auto scrollbar-pixel">
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                  <th className="px-2 py-2 text-left">{t('od.colTime')}</th>
                  <th className="px-2 py-2 text-left">{t('od.colStock')}</th>
                  <th className="px-2 py-2 text-center">{t('od.colSide')}</th>
                  <th className="px-2 py-2 text-right">{t('od.colQty')}</th>
                  <th className="px-2 py-2 text-right">{t('od.colPrice')}</th>
                  <th className="px-2 py-2 text-right">{t('od.colAmount')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const stock = getStock(o.stockId);
                  return (
                    <tr key={o.id} className="border-b-2 border-dashed border-[#D8C79E]">
                      <td className="px-2 py-2 font-pixel text-[11px] text-[#5A4A35]">
                        {formatKstDateTime(o.createdAt)}
                      </td>
                      <td className="px-2 py-2 font-bold text-navy">
                        {stock?.name ?? o.stockId}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <span
                          className={`pixel-badge ${
                            o.side === 'buy' ? 'pixel-badge-red' : 'pixel-badge-blue'
                          }`}
                        >
                          {t(o.side === 'buy' ? 'od.buy' : 'od.sell')}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right font-bold">{o.quantity}</td>
                      <td className="px-2 py-2 text-right">{formatWon(o.price)}</td>
                      <td className="px-2 py-2 text-right font-bold">
                        {formatWon(o.price * o.quantity)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
