'use client';

import React from 'react';
import { useMock } from '@/lib/mock/MockProvider';
import { ToggleSwitch, useToast } from '@/components/ui';
import { formatNumber } from '@/lib/i18n/I18nProvider';
import { CountUp } from '@/components/Juice';

const formatWon = (n: number) => `${formatNumber(n)}원`;

export default function AdminStocksPage() {
  const { state, hydrated, isLive, adminDashboard, getTheme, toggleStockSuspend } = useMock();
  const { showToast } = useToast();

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center font-pixel text-sm">불러오는 중...</div>;
  }

  const suspendedCount = state.stocks.filter((s) => s.isSuspended).length;
  const logs = isLive
    ? (adminDashboard?.priceSync.recent ?? []).slice(0, 10).map((l) => ({
        id: l.id,
        runAt: l.runAt,
        basDt: l.basDt ?? '—',
        status: l.status,
        rowCount: l.rowCount,
        message: l.message,
        runBy: 'cron',
      }))
    : [...state.admin.syncLogs].sort((a, b) => (a.runAt < b.runAt ? 1 : -1)).slice(0, 10);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">📈 종목·거래정지</h1>
        <span className="pixel-chip bg-cream">
          거래정지{' '}
          <b className="text-up">
            <CountUp value={suspendedCount} />
          </b>{' '}
          / <CountUp value={state.stocks.length} />종목
        </span>
      </div>

      <section className="pixel-panel p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="font-display font-bold text-navy">종목별 거래정지 토글 (B4)</div>
          <div className="font-pixel text-[10px] text-[#6B5A42]">
            토글은 즉시 FO 주문 차단에 반영되고 개입 기록에 남아요(D-077)
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                <th className="px-2 py-2 text-left">종목</th>
                <th className="px-2 py-2 text-left">테마</th>
                <th className="px-2 py-2 text-right">현재가</th>
                <th className="px-2 py-2 text-right">등락률</th>
                <th className="px-2 py-2 text-center">기준일</th>
                <th className="px-2 py-2 text-center">거래정지</th>
              </tr>
            </thead>
            <tbody>
              {state.stocks.map((stock) => (
                <tr key={stock.id} className="border-b-2 border-dashed border-[#D8C79E]">
                  <td className="px-2 py-2">
                    <div className="font-bold text-navy">{stock.name}</div>
                    <div className="font-pixel text-[10px] text-[#6B5A42]">
                      {stock.code} · {stock.market}
                    </div>
                  </td>
                  <td className="px-2 py-2">{getTheme(stock.themeId)?.name ?? stock.themeId}</td>
                  <td className="px-2 py-2 text-right font-bold">{formatWon(stock.price)}</td>
                  <td
                    className={`px-2 py-2 text-right font-bold ${
                      stock.changeRate > 0
                        ? 'text-up'
                        : stock.changeRate < 0
                          ? 'text-down'
                          : 'text-[#7A6A52]'
                    }`}
                  >
                    {stock.changeRate > 0 ? '+' : ''}
                    {stock.changeRate.toFixed(2)}%
                  </td>
                  <td className="px-2 py-2 text-center font-pixel text-[11px]">{stock.baseDate}</td>
                  <td className="px-2 py-2">
                    <div className="flex items-center justify-center gap-2">
                      <ToggleSwitch
                        checked={stock.isSuspended}
                        onChange={async () => {
                          await toggleStockSuspend(stock.id);
                          showToast(
                            stock.isSuspended
                              ? `${stock.name} 거래정지 해제`
                              : `${stock.name} 거래정지 지정`,
                          );
                        }}
                        label={`${stock.name} 거래정지`}
                      />
                      <span
                        className={`pixel-badge px-badge-glint ${
                          stock.isSuspended ? 'pixel-badge-red' : 'pixel-badge-green'
                        }`}
                      >
                        {stock.isSuspended ? '거래정지' : '정상'}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 font-pixel text-[10px] text-[#6B5A42]">
          거래정지 종목은 FO에서 매수·매도가 막히고 마지막 저장 종가로 평가됩니다(R16). 가격은 바꿀 수 없어요.
        </div>
      </section>

      <section className="pixel-panel p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="font-display font-bold text-navy">🗂 수집 이력 최근 10건 (B3)</div>
          <span className="font-pixel text-[10px] text-[#6B5A42]">
            실행 주체 cron · 수동 재수집 없음(D-061)
          </span>
        </div>
        {logs.length === 0 ? (
          <div className="pixel-inset p-6 text-center text-sm text-[#5A4A35]">
            아직 수집 기록이 없어요
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                  <th className="px-2 py-2 text-left">실행 시각</th>
                  <th className="px-2 py-2 text-center">기준일</th>
                  <th className="px-2 py-2 text-center">결과</th>
                  <th className="px-2 py-2 text-right">건수</th>
                  <th className="px-2 py-2 text-left">메시지</th>
                  <th className="px-2 py-2 text-center">실행 주체</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id} className="border-b-2 border-dashed border-[#D8C79E]">
                    <td className="px-2 py-1.5 font-pixel text-[11px]">
                      {log.runAt.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-2 py-1.5 text-center font-pixel text-[11px]">{log.basDt}</td>
                    <td className="px-2 py-1.5 text-center">
                      <span
                        className={`pixel-badge px-badge-glint ${
                          log.status === 'success'
                            ? 'pixel-badge-green'
                            : log.status === 'no_new_data'
                              ? 'pixel-badge-gold'
                              : 'pixel-badge-red'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <CountUp value={log.rowCount} />
                    </td>
                    <td className="px-2 py-1.5 text-xs">{log.message}</td>
                    <td className="px-2 py-1.5 text-center font-pixel text-[11px]">{log.runBy}</td>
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
