'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMock } from '@/lib/mock/MockProvider';
import { ToggleSwitch, useToast } from '@/components/ui';
import { formatNumber } from '@/lib/i18n/I18nProvider';
import { CountUp } from '@/components/Juice';
import { CardIcon } from '@/components/PixelSprite';
import { ACTION_LABELS, CARD_NAMES_KO } from '@/lib/adminLabels';
import { MOCK_CARD_DAY, type CardCode, type League, type Member } from '@/lib/mock/data';

const MOCK_TODAY = '2026-12-29';

const CARD_NAMES: Record<CardCode, string> = CARD_NAMES_KO as Record<CardCode, string>;

function addDays(dateStr: string, days: number) {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function purgeDateOf(l: League): string | null {
  if (l.status === 'scheduled') return addDays(l.createdAt, 7);
  if (l.status === 'closed') return addDays(l.closedAt || l.endDate || MOCK_TODAY, 30);
  return null;
}

export default function AdminDashboardPage() {
  const { state, hydrated, toggleAllowLeagueCreation, getRanking, getMembers } = useMock();
  const { showToast } = useToast();
  const [period, setPeriod] = useState<'today' | '7d' | 'all'>('today');

  const metrics = useMemo(() => {
    const leagues = state.leagues;
    const active = leagues.filter((l) => l.status === 'active');
    const scheduled = leagues.filter((l) => l.status === 'scheduled');
    const closed = leagues.filter((l) => l.status === 'closed');
    const tmCount = leagues.filter((l) => l.leagueType === 'time_machine').length;
    const liveCount = leagues.length - tmCount;
    const themeCounts = state.themes
      .map((th) => ({
        name: th.name,
        count: leagues.filter((l) => l.themeId === th.id).length,
      }))
      .filter((x) => x.count > 0);

    const isBotMember = (m: Member) => !!state.users.find((u) => u.id === m.userId)?.isBot;
    const humanMembers = state.members.filter((m) => !isBotMember(m));
    const botMembers = state.members.filter(isBotMember);
    const memberById = new Map(state.members.map((m) => [m.id, m]));
    const humanOrders = state.orders.filter((o) => {
      const m = memberById.get(o.memberId);
      return !!m && !isBotMember(m);
    });
    const todayOrders = humanOrders.filter((o) => o.cardDay === MOCK_CARD_DAY);

    const logs = [...state.admin.syncLogs].sort((a, b) => (a.runAt < b.runAt ? 1 : -1));
    const lastRun = logs[0];
    const lastSuccess = logs.find((l) => l.status === 'success');

    const cs = state.syncStats.cardStats;
    const cardRows = state.cardTypes.map((ct) => {
      const count = cs.counts[ct.code] ?? 0;
      const usedCount = state.events.filter(
        (e) => e.kind === 'applied' && e.cardCode === ct.code,
      ).length;
      return {
        ...ct,
        count,
        usedCount,
        actualPct: cs.totalDraws > 0 ? (count / cs.totalDraws) * 100 : 0,
      };
    });
    const shieldBlockPct =
      cs.attacksTotal > 0 ? (cs.shieldBlocked / cs.attacksTotal) * 100 : 0;

    const purgeRows = leagues
      .map((l) => ({ league: l, date: purgeDateOf(l) }))
      .filter((x): x is { league: League; date: string } => !!x.date)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const soon = purgeRows.filter(
      (x) => x.date >= MOCK_TODAY && x.date <= addDays(MOCK_TODAY, 7),
    );

    const activeBots = active.flatMap((l) =>
      getMembers(l.id).filter((m) => isBotMember(m)),
    );
    const botStrategyAvg: Record<string, { sum: number; count: number }> = {
      random: { sum: 0, count: 0 },
      trend: { sum: 0, count: 0 },
      hold: { sum: 0, count: 0 },
    };
    active.forEach((l) => {
      getRanking(l.id).forEach((row) => {
        if (row.user.isBot && row.user.botStrategy) {
          const key = row.user.botStrategy;
          if (botStrategyAvg[key]) {
            botStrategyAvg[key].sum += row.returnPct;
            botStrategyAvg[key].count += 1;
          }
        }
      });
    });

    const dbPct = (state.syncStats.dbUsedMb / state.syncStats.dbLimitMb) * 100;
    const dbColor = dbPct >= 90 ? '#E53935' : dbPct >= 80 ? '#F5C542' : '#2E7D32';

    return {
      active,
      scheduled,
      closed,
      liveCount,
      tmCount,
      themeCounts,
      humanCount: humanMembers.length,
      botCount: botMembers.length,
      todayOrders: todayOrders.length,
      lastRun,
      lastSuccess,
      logs,
      cardRows,
      cs,
      shieldBlockPct,
      purgeRows,
      soon,
      activeBots,
      botStrategyAvg,
      dbPct,
      dbColor,
    };
  }, [state, getRanking, getMembers]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center font-pixel text-sm">불러오는 중...</div>;
  }

  const lastFailed = metrics.lastRun && metrics.lastRun.status === 'error';
  const suspendedCount = state.stocks.filter((s) => s.isSuspended).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">📊 운영 대시보드</h1>
        <div className="flex items-center gap-1">
          <span className="font-pixel text-[11px] text-[#6B5A42]">기간</span>
          {(
            [
              ['today', '오늘'],
              ['7d', '최근 7일'],
              ['all', '전체'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={`pixel-btn pixel-btn-sm min-h-[40px] ${
                period === k ? 'bg-gold text-navy' : 'pixel-btn-cream'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Sync status */}
      <section
        className={`pixel-panel flex flex-wrap items-center justify-between gap-3 p-4 ${
          lastFailed ? 'border-up' : ''
        }`}
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display font-bold text-navy">오늘 시세 수집 상태</span>
            <span
              className={`pixel-badge px-badge-glint ${
                lastFailed ? 'pixel-badge-red' : 'pixel-badge-green'
              }`}
            >
              {lastFailed ? '수집 실패' : '정상'}
            </span>
            <span className="font-pixel text-[11px] text-[#6B5A42]">
              현재 남은 방 기준 · {period === 'today' ? '오늘' : period === '7d' ? '최근 7일' : '전체'}
            </span>
          </div>
          <div className="mt-1 text-sm text-[#3A2C18]">
            마지막 성공 기준일{' '}
            <b>{metrics.lastSuccess?.basDt ?? '없음'}</b> · 시세{' '}
            {metrics.lastSuccess?.rowCount ?? 0}건 · {metrics.lastSuccess?.message ?? ''}
          </div>
          <div className="mt-0.5 font-pixel text-[11px] text-[#6B5A42]">
            마지막 실행: {metrics.lastRun?.runAt.slice(0, 16).replace('T', ' ') ?? '—'} (
            {metrics.lastRun?.status ?? '—'})
          </div>
        </div>
        <Link href="/admin/stocks" className="pixel-btn pixel-btn-sm">
          수집 이력·거래정지 →
        </Link>
      </section>

      {/* Key metrics */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <section className="pixel-panel p-4">
          <div className="font-display font-bold text-navy">👥 참가·주문</div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="pixel-inset px-1 py-2">
              <div className="font-pixel text-[10px] text-[#6B5A42]">진행 중 리그</div>
              <div className="font-display text-2xl font-bold text-navy">
                <CountUp value={metrics.active.length} />
              </div>
            </div>
            <div className="pixel-inset px-1 py-2">
              <div className="font-pixel text-[10px] text-[#6B5A42]">참가자(사람)</div>
              <div className="font-display text-2xl font-bold text-navy">
                <CountUp value={metrics.humanCount} />
              </div>
            </div>
            <div className="pixel-inset px-1 py-2">
              <div className="font-pixel text-[10px] text-[#6B5A42]">오늘 주문</div>
              <div className="font-display text-2xl font-bold text-navy">
                <CountUp value={metrics.todayOrders} />
              </div>
            </div>
          </div>
        </section>

        <section className="pixel-panel p-4">
          <div className="font-display font-bold text-navy">🏁 리그 현황</div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="pixel-inset px-1 py-1.5">
              <div className="font-pixel text-[10px] text-[#6B5A42]">진행 중</div>
              <div className="font-display text-xl font-bold text-up">
                <CountUp value={metrics.active.length} />
              </div>
            </div>
            <div className="pixel-inset px-1 py-1.5">
              <div className="font-pixel text-[10px] text-[#6B5A42]">시작 전</div>
              <div className="font-display text-xl font-bold text-[#8A6A1F]">
                <CountUp value={metrics.scheduled.length} />
              </div>
            </div>
            <div className="pixel-inset px-1 py-1.5">
              <div className="font-pixel text-[10px] text-[#6B5A42]">마감</div>
              <div className="font-display text-xl font-bold text-navy">
                <CountUp value={metrics.closed.length} />
              </div>
            </div>
          </div>
          <div className="mt-2 text-xs text-[#3A2C18]">
            일반 {metrics.liveCount} · 타임머신 {metrics.tmCount}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            {metrics.themeCounts.map((t) => (
              <span key={t.name} className="pixel-chip bg-cream text-[10px]">
                {t.name} {t.count}
              </span>
            ))}
          </div>
        </section>

        <section className="pixel-panel p-4">
          <div className="font-display font-bold text-navy">🧹 데이터 정리</div>
          <div className="mt-2 text-sm text-[#3A2C18]">
            7일 안 삭제 예정 리그 <b><CountUp value={metrics.soon.length} /></b>개
            {metrics.soon.length > 0 && (
              <span className="ml-1 font-pixel text-[11px] text-[#8A3A1F]">
                (가장 가까운 삭제일 {metrics.soon[0].date})
              </span>
            )}
          </div>
          {metrics.soon.length > 0 && (
            <ul className="mt-1 space-y-0.5 font-pixel text-[10px] text-[#5A4A35]">
              {metrics.soon.map((x) => (
                <li key={x.league.id}>
                  · {x.league.name} — {x.date}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1 text-xs text-[#5A4A35]">
            마지막 정리: {state.syncStats.lastPurgeAt.slice(0, 16).replace('T', ' ')} · 리그{' '}
            <CountUp value={state.syncStats.lastPurgeLeagues} /> · 계정{' '}
            <CountUp value={state.syncStats.lastPurgeUsers} />
          </div>
          <div className="mt-2">
            <div className="flex items-center justify-between font-pixel text-[10px] text-[#5A4A35]">
              <span>DB 사용량</span>
              <span>
                {state.syncStats.dbUsedMb}MB / {state.syncStats.dbLimitMb}MB (
                <CountUp value={metrics.dbPct} decimals={1} suffix="%" />)
              </span>
            </div>
            <div className="mt-1 h-3 w-full border-2 border-[#3A2C18] bg-[#FDF1D7]">
              <div
                className="h-full"
                style={{
                  width: `${Math.min(100, metrics.dbPct)}%`,
                  backgroundColor: metrics.dbColor,
                }}
              />
            </div>
          </div>
        </section>

        <section className="pixel-panel p-4">
          <div className="font-display font-bold text-navy">🔐 계정</div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-center">
            <div className="pixel-inset px-1 py-1.5">
              <div className="font-pixel text-[10px] text-[#6B5A42]">신규 가입</div>
              <div className="font-display text-xl font-bold text-navy">
                <CountUp value={state.syncStats.dailyMetrics.newUsers} />
              </div>
            </div>
            <div className="pixel-inset px-1 py-1.5">
              <div className="font-pixel text-[10px] text-[#6B5A42]">복구 코드 연결</div>
              <div className="font-display text-xl font-bold text-navy">
                <CountUp value={state.syncStats.dailyMetrics.deviceLinks} />
              </div>
            </div>
          </div>
          <div className="mt-1.5 font-pixel text-[10px] text-[#5A4A35]">
            연결 실패 <CountUp value={state.syncStats.dailyMetrics.linkFailures} /> · 차단{' '}
            <CountUp value={state.syncStats.dailyMetrics.linkBlocks} />
          </div>
          <div className="mt-1 font-pixel text-[10px] text-[#6B5A42]">
            기준일 {state.syncStats.dailyMetrics.metricDate} · 봇 제외
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        {/* Card stats */}
        <section className="pixel-panel p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="font-display font-bold text-navy">🃏 카드</div>
            <Link href="/admin/cards" className="pixel-btn pixel-btn-cream pixel-btn-sm">
              확률 설정(B12) →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-sm">
              <thead>
                <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                  <th className="px-2 py-1.5 text-left">카드</th>
                  <th className="px-2 py-1.5 text-center">상태</th>
                  <th className="px-2 py-1.5 text-right">설정 확률</th>
                  <th className="px-2 py-1.5 text-right">뽑힌 횟수</th>
                  <th className="px-2 py-1.5 text-right">실제 비율</th>
                  <th className="px-2 py-1.5 text-right">사용 횟수</th>
                </tr>
              </thead>
              <tbody>
                {metrics.cardRows.map((row) => (
                  <tr key={row.code} className="border-b-2 border-dashed border-[#D8C79E]">
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-navy">
                        <CardIcon code={row.code} size={20} />
                        {CARD_NAMES[row.code]}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <span
                        className={`pixel-badge px-badge-glint ${
                          row.isEnabled ? 'pixel-badge-green' : 'pixel-badge-cream'
                        }`}
                      >
                        {row.isEnabled ? 'ON' : 'OFF'}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right">{row.probability}%</td>
                    <td className="px-2 py-1.5 text-right">
                      <CountUp value={row.count} />
                    </td>
                    <td className="px-2 py-1.5 text-right font-bold">
                      <CountUp value={row.actualPct} decimals={1} suffix="%" />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <CountUp value={row.usedCount} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 font-pixel text-[11px] text-[#5A4A35]">
            <span>
              표본 수: <CountUp value={metrics.cs.totalDraws} />회 (예시 집계)
            </span>
            <span>
              방패로 막힌 비율:{' '}
              <b>
                <CountUp value={metrics.shieldBlockPct} decimals={1} suffix="%" />
              </b>{' '}
              (
              {metrics.cs.shieldBlocked}/{metrics.cs.attacksTotal})
            </span>
            <span>봇 포함 뽑기 · 사람 사용 기준</span>
          </div>
        </section>

        {/* Bot ops + toggles */}
        <div className="space-y-4">
          <section className="pixel-panel p-4">
            <div className="font-display font-bold text-navy">🤖 봇 운영</div>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <span className="pixel-chip bg-cream">
                진행 중 리그 봇{' '}
                <b>
                  <CountUp value={metrics.activeBots.length} />
                </b>
              </span>
              <span className="pixel-chip bg-cream">
                어제 봇 매매 실패 <b>0</b>
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {(
                [
                  ['random', '무작위형'],
                  ['trend', '추세형'],
                  ['hold', '장기 보유형'],
                ] as const
              ).map(([key, label]) => {
                const agg = metrics.botStrategyAvg[key];
                return (
                  <div key={key} className="pixel-inset px-1 py-1.5">
                    <div className="font-pixel text-[10px] text-[#6B5A42]">{label}</div>
                    <div className="font-display text-lg font-bold text-navy">
                      {agg.count > 0 ? (
                        <CountUp value={agg.sum / agg.count} decimals={2} suffix="%" />
                      ) : (
                        '—'
                      )}
                    </div>
                    <div className="font-pixel text-[9px] text-[#6B5A42]">
                      <CountUp value={agg.count} />명
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-1 font-pixel text-[10px] text-[#6B5A42]">
              진행 중 리그의 봇 평균 수익률 (사람 제외)
            </div>
          </section>

          <section className="pixel-panel p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-display font-bold text-navy">🚧 방 생성 금지 (B8)</div>
                <div className="mt-0.5 text-xs text-[#5A4A35]">
                  켜면 FO에서 새 리그(일반·타임머신)를 만들 수 없어요. 변경은 개입 기록에 남아요.
                </div>
              </div>
              <ToggleSwitch
                checked={!state.admin.allowLeagueCreation}
                onChange={async () => {
                  await toggleAllowLeagueCreation();
                  showToast(
                    state.admin.allowLeagueCreation
                      ? '방 생성 금지: ON (새 방을 만들 수 없어요)'
                      : '방 생성 금지: OFF (새 방을 만들 수 있어요)',
                  );
                }}
                label="방 생성 금지"
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 font-pixel text-[11px]">
              <span
                className={`pixel-badge px-badge-glint ${
                  state.admin.allowLeagueCreation ? 'pixel-badge-green' : 'pixel-badge-red'
                }`}
              >
                현재: {state.admin.allowLeagueCreation ? '방 생성 허용' : '방 생성 금지'}
              </span>
              <span className="pixel-badge pixel-badge-cream px-badge-glint">
                거래정지 종목 <CountUp value={suspendedCount} />개
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link href="/admin/leagues" className="pixel-btn pixel-btn-sm">
                리그 관리·강제 중지/삭제 →
              </Link>
              <Link href="/admin/stocks" className="pixel-btn pixel-btn-navy pixel-btn-sm">
                거래정지 토글 →
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* Recent admin actions */}
      <section className="pixel-panel p-4">
        <div className="mb-2 font-display font-bold text-navy">🧾 최근 개입 기록</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-sm">
            <thead>
              <tr className="border-b-[3px] border-[#3A2C18] bg-[#FDF1D7] font-pixel text-[11px] text-[#5A4A35]">
                <th className="px-2 py-1.5 text-left">시각</th>
                <th className="px-2 py-1.5 text-left">조치</th>
                <th className="px-2 py-1.5 text-left">대상</th>
                <th className="px-2 py-1.5 text-left">사유</th>
                <th className="px-2 py-1.5 text-left">실행자</th>
              </tr>
            </thead>
            <tbody>
              {state.admin.actions.slice(0, 5).map((a) => (
                <tr key={a.id} className="border-b-2 border-dashed border-[#D8C79E]">
                  <td className="px-2 py-1.5 font-pixel text-[11px] text-[#5A4A35]">
                    {a.createdAt.slice(0, 16).replace('T', ' ')}
                  </td>
                  <td className="px-2 py-1.5 font-bold text-navy">{ACTION_LABELS[a.action]}</td>
                  <td className="px-2 py-1.5">{a.targetLabel}</td>
                  <td className="px-2 py-1.5">{a.reason}</td>
                  <td className="px-2 py-1.5">{a.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
