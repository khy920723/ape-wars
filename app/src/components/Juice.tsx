'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n, formatNumber } from '@/lib/i18n/I18nProvider';
import { useMock } from '@/lib/mock/MockProvider';
import { ANT_COLORS, ANT_MASCOT, AntAvatar, PixelSprite } from '@/components/PixelSprite';
import { BASE_DATE, type Stock } from '@/lib/mock/data';

/* ---------------- 1) 개미 마스코트 생동감 ---------------- */

export function LobbyAntMascot({ size = 88 }: { size?: number }) {
  const w = 16;
  const h = ANT_MASCOT.length;
  const height = Math.round((size * h) / w);
  const rects = (pred: (x: number, y: number) => boolean) =>
    ANT_MASCOT.flatMap((row, y) =>
      Array.from(row).map((ch, x) => {
        if (ch === '.' || ch === ' ') return null;
        if (!pred(x, y)) return null;
        const fill = ANT_COLORS[ch];
        if (!fill) return null;
        return (
          <rect key={`${x}-${y}`} x={x} y={y} width={1.05} height={1.05} fill={fill} />
        );
      }),
    );

  return (
    <div className="relative inline-block" style={{ width: size, height }} aria-hidden="true">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width={size}
        height={height}
        className="pixelated animate-antBreath drop-shadow-[0_2px_0_rgba(0,0,0,0.35)]"
        shapeRendering="crispEdges"
      >
        <g className="ant-antenna ant-antenna-l">{rects((x, y) => y < 3 && x < 8)}</g>
        <g className="ant-antenna ant-antenna-r">{rects((x, y) => y < 3 && x >= 8)}</g>
        {rects((_x, y) => y >= 3)}
        {/* 눈꺼풀: 주기적으로 깜빡임 */}
        <g className="ant-eyelid">
          <rect x="3" y="5" width="2" height="2" fill="#A85B2E" />
          <rect x="11" y="5" width="2" height="2" fill="#A85B2E" />
        </g>
      </svg>
    </div>
  );
}

export function AntMarch() {
  const ants = [
    { size: 22, cls: 'ant-march-runner-1' },
    { size: 16, cls: 'ant-march-runner-2' },
    { size: 14, cls: 'ant-march-runner-3' },
  ];
  return (
    <div className="ant-march pointer-events-none fixed bottom-[44px] left-0 z-[34]" aria-hidden="true">
      <div className="flex items-end gap-3">
        {ants.map((a, i) => (
          <span key={i} className={`ant-march-runner ${a.cls} inline-flex`}>
            <AntAvatar size={a.size} />
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------- 2) 증시 전광판 · 숫자 카운트업 ---------------- */

export function StockTicker() {
  const { t, formatWon, formatPct, changeClass } = useI18n();
  // 실연동 시 최신 DB 데이터(state.themes·state.stocks), 미연결(D-096)은 예시 데이터(state 기본값)
  const { state, isLive } = useMock();

  const { items, date } = useMemo(() => {
    const byId = new Map(state.stocks.map((s) => [s.id, s]));
    const seen = new Set<string>();
    const list: Stock[] = [];
    const add = (s: Stock | undefined) => {
      if (!s || seen.has(s.id)) return;
      seen.add(s.id);
      list.push(s);
    };
    // 테마 정의 순서(sort_order) → 테마 안 종목 정의 순서(stockIds: 시세 코드 오름차순)
    for (const theme of state.themes) {
      for (const stockId of theme.stockIds) add(byId.get(stockId));
    }
    // 어느 테마에도 없는 종목은 종목 정의 순서대로 뒤에 붙인다
    for (const s of state.stocks) add(s);
    let latest = '';
    for (const s of list) {
      if (s.baseDate && s.baseDate > latest) latest = s.baseDate;
    }
    // 기준일은 항상 가장 최근 적재된 날짜 — 과거 기준일 종목이 섞이면 제외한다
    const items = latest ? list.filter((s) => s.baseDate === latest) : list;
    return { items, date: latest || (isLive ? '' : BASE_DATE) };
  }, [state.themes, state.stocks, isLive]);

  // 종목 수에 비례해 마퀴 속도를 유지한다(기존 10종 42초 = 종목당 약 4.2초)
  const duration = Math.max(42, Math.round(items.length * 4.2));

  const half = (
    <>
      <span className="flex items-center gap-1.5 px-3 font-pixel text-[11px] text-gold">
        <span aria-hidden="true">📈</span>
        <b>{t('ticker.label')}</b>
        {date ? <span className="text-cream/70">{date}</span> : null}
      </span>
      {items.map((s) => (
        <span
          key={s.id}
          data-stock-code={s.code}
          data-theme-id={s.themeId}
          className="flex items-center gap-1.5 whitespace-nowrap px-3 font-pixel text-[11px]"
        >
          <span aria-hidden="true" className="text-gold">
            ◆
          </span>
          <span className="font-bold text-cream">{s.name}</span>
          <span className="text-cream">{formatWon(s.price)}</span>
          <span className={`font-bold ${changeClass(s.changeRate)}`}>
            {s.changeRate < 0 ? '▼' : s.changeRate > 0 ? '▲' : '■'} {formatPct(s.changeRate)}
          </span>
          <span className="text-cream/40">|</span>
        </span>
      ))}
    </>
  );

  return (
    <div
      className="ticker-bar relative overflow-hidden border-b-[3px] border-[#3A2C18] bg-[#101829]"
      aria-label={t('ticker.label')}
    >
      <div
        className="ticker-track flex w-max items-center py-1 hover:[animation-play-state:paused]"
        style={{ animationDuration: `${duration}s` }}
      >
        <div className="flex items-center">{half}</div>
        <div className="flex items-center" aria-hidden="true">
          {half}
        </div>
      </div>
    </div>
  );
}

export function useCountUp(value: number, duration = 650) {
  const [display, setDisplay] = useState(0);
  const currentRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const target = Number.isFinite(value) ? value : 0;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || duration <= 0 || currentRef.current === target) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }
    const from = currentRef.current;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = from + (target - from) * eased;
      currentRef.current = p === 1 ? target : next;
      setDisplay(p === 1 ? target : next);
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      currentRef.current = target;
    };
  }, [value, duration]);

  return display;
}

export function CountUp({
  value,
  className = '',
  duration = 650,
  decimals = 0,
  suffix = '',
}: {
  value: number;
  className?: string;
  duration?: number;
  decimals?: number;
  suffix?: string;
}) {
  const n = useCountUp(value, duration);
  const text = decimals > 0 ? n.toFixed(decimals) : formatNumber(Math.round(n));
  return (
    <span className={className}>
      {text}
      {suffix}
    </span>
  );
}

export function CountUpWon({
  value,
  className = '',
  duration = 650,
}: {
  value: number;
  className?: string;
  duration?: number;
}) {
  const { formatWon } = useI18n();
  const n = useCountUp(value, duration);
  return <span className={className}>{formatWon(Math.round(n))}</span>;
}

export function CountUpPct({
  value,
  className = '',
  duration = 650,
}: {
  value: number;
  className?: string;
  duration?: number;
}) {
  const { formatPct } = useI18n();
  const n = useCountUp(value, duration);
  return <span className={className}>{formatPct(n)}</span>;
}

/* ---------------- 4) 랭킹 왕관 ---------------- */

const CROWN_ROWS = [
  'G....G....G',
  'GG..GGG..GG',
  'GGgGGgGGgGG',
  'GGGGGGGGGGG',
  'GggggggggG.',
  'GGGGGGGGGGG',
];

export function CrownIcon({ size = 22 }: { size?: number }) {
  return (
    <PixelSprite
      rows={CROWN_ROWS}
      palette={{ G: '#F5C542', g: '#FFF1B8' }}
      size={size}
    />
  );
}

/* ---------------- 4) 주문 체결 팝 버스트 ---------------- */

const BURST_COINS = [
  { dx: -84, dy: -66, delay: 0 },
  { dx: 76, dy: -72, delay: 0.03 },
  { dx: -108, dy: -16, delay: 0.06 },
  { dx: 104, dy: -10, delay: 0.02 },
  { dx: -62, dy: -104, delay: 0.08 },
  { dx: 58, dy: -110, delay: 0.05 },
  { dx: -94, dy: 34, delay: 0.1 },
  { dx: 90, dy: 40, delay: 0.07 },
];
const BURST_SPARKS = [
  { dx: -56, dy: -88, delay: 0.02, tone: '#FFF9E8' },
  { dx: 64, dy: -94, delay: 0.06, tone: '#F5C542' },
  { dx: -116, dy: -48, delay: 0.04, tone: '#5FE3FF' },
  { dx: 118, dy: -40, delay: 0.01, tone: '#FFF9E8' },
  { dx: -28, dy: -120, delay: 0.09, tone: '#F5C542' },
  { dx: 30, dy: -124, delay: 0.05, tone: '#5FE3FF' },
];

export function OrderBurst({ burstId }: { burstId: number }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 1000);
    return () => clearTimeout(timer);
  }, [burstId]);

  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[92] flex items-center justify-center"
      aria-hidden="true"
    >
      <div className="relative h-1 w-1">
        {BURST_COINS.map((c, i) => (
          <span
            key={`coin-${i}`}
            className="order-burst-coin absolute left-0 top-0 block h-5 w-5 border-[3px] border-[#3A2C18] bg-gold shadow-[2px_2px_0_0_#B8860B]"
            style={
              {
                '--dx': `${c.dx}px`,
                '--dy': `${c.dy}px`,
                animationDelay: `${c.delay}s`,
              } as React.CSSProperties
            }
          >
            <span className="absolute left-1 top-1 block h-1 w-1 bg-[#FFF1B8]" />
          </span>
        ))}
        {BURST_SPARKS.map((s, i) => (
          <span
            key={`spark-${i}`}
            className="order-burst-spark absolute left-0 top-0 block h-2.5 w-2.5"
            style={
              {
                '--dx': `${s.dx}px`,
                '--dy': `${s.dy}px`,
                '--tone': s.tone,
                backgroundColor: s.tone,
                animationDelay: `${s.delay}s`,
              } as React.CSSProperties
            }
          />
        ))}
        <span className="order-burst-pop absolute left-0 top-0 block h-12 w-12 -translate-x-1/2 -translate-y-1/2 border-[3px] border-gold bg-[#FFF3C4]" />
      </div>
    </div>
  );
}

/* ---------------- 5) 페이지 진입 전환 ---------------- */

export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  return (
    <div key={pathname} className="page-enter">
      {children}
    </div>
  );
}
