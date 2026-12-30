'use client';

/**
 * D-117 타임머신 리그 실시간 시간 경과 패널.
 *
 * - 기준 시각은 서버의 leagues.started_at·tm_day_minutes·tm_trading_days 뿐이다(새로고침해도 이어서 계산).
 * - 1초 틱으로 가상일 Day N/M, 가상 날짜(tm_days.bas_dt), 단계 배지(1/3 카드 선택·사용 / 2/3 효과 적용·매매),
 *   현재 단계 남은 시간·다음 가상일까지 남은 시간(MM:SS), 30칸 도트 프로그레스 바(1/3 눈금)를 보여 준다.
 * - 마감 임박(dayLeft <= max(10초, 하루 길이의 20%))이면 motion-safe 펄스로 강조한다(prefers-reduced-motion 존중).
 * - 하루 경계(남은 시간 0)에 onDayEnd를 하루에 한 번 부른다(부모가 advance_tm을 즉시 호출).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n/I18nProvider';

const DOT_COUNT = 30;
const THIRD_DOTS = DOT_COUNT / 3; // 1/3 지점 = 10칸

interface TmDayTimerProps {
  startedAt: string | null | undefined;
  dayMinutes: number;
  tradingDays: number;
  /** 가상 날짜(tm_days.bas_dt) — 리그 상세: tmToday/tmStatus.baseDate, 주문 화면: stock.baseDate */
  dateLabel?: string | null;
  /** 하루 경계(00:00)에 한 번 호출 */
  onDayEnd?: () => void;
  className?: string;
}

function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TmDayTimer({
  startedAt,
  dayMinutes,
  tradingDays,
  dateLabel,
  onDayEnd,
  className = '',
}: TmDayTimerProps) {
  const { t } = useI18n();
  const [now, setNow] = useState<number>(() => Date.now());
  const startMs = startedAt ? Date.parse(startedAt) : NaN;
  const dayLen = Math.max(1, dayMinutes) * 60 * 1000;
  const totalDays = Math.max(1, tradingDays);
  const valid = Number.isFinite(startMs) && dayLen > 0;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const elapsed = valid ? Math.max(0, now - startMs) : 0;
  const seq = valid ? Math.floor(elapsed / dayLen) + 1 : 1;
  const dayElapsed = valid ? elapsed % dayLen : 0;
  const dayLeft = valid ? dayLen - dayElapsed : 0;
  const third = dayLen / 3;
  const phase: 1 | 2 = dayElapsed < third ? 1 : 2;
  const phaseLeft = phase === 1 ? third - dayElapsed : dayLeft;
  const hurry = valid && dayLeft <= Math.max(10_000, dayLen * 0.2);
  const filledDots = Math.min(DOT_COUNT, Math.floor((dayElapsed / dayLen) * DOT_COUNT));
  const overLastDay = seq > totalDays;

  const firedSeqRef = useRef<number | null>(null);
  const onDayEndRef = useRef(onDayEnd);
  useEffect(() => {
    onDayEndRef.current = onDayEnd;
  }, [onDayEnd]);
  // D-118: 남은 시간이 0을 지나 seq가 넘어가는 순간(1초 틱) 새 가상일을 한 번만 알린다.
  useEffect(() => {
    if (!valid || overLastDay) return;
    if (firedSeqRef.current === null) {
      firedSeqRef.current = seq;
      return;
    }
    if (seq !== firedSeqRef.current) {
      firedSeqRef.current = seq;
      onDayEndRef.current?.();
    }
  }, [valid, overLastDay, seq]);

  if (!valid) return null;

  const phaseLabel = phase === 1 ? t('tmTimer.phase1') : t('tmTimer.phase2');

  return (
    <section
      className={`pixel-panel p-3 sm:p-4 ${className}`}
      aria-label={t('tmTimer.title')}
      data-tm-timer
      data-seq={seq}
      data-phase={phase}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="font-display text-sm font-bold text-navy sm:text-base">
            ⏳ {t('tmTimer.title')}
          </h2>
          <span className="pixel-badge pixel-badge-navy" data-tm-day>
            {t('tmTimer.day', { n: Math.min(seq, totalDays), total: totalDays })}
          </span>
          {dateLabel && (
            <span className="pixel-badge pixel-badge-cream text-[10px]" data-tm-date>
              {dateLabel}
            </span>
          )}
        </div>
        <span
          className={`pixel-badge text-[10px] ${
            phase === 1 ? 'pixel-badge-gold' : 'pixel-badge-blue'
          } ${hurry ? 'motion-safe:animate-pulse' : ''}`}
          data-tm-phase
        >
          {phaseLabel}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <div className="font-pixel text-[10px] text-[#6B5A42]">
            {t('tmTimer.phaseLeft', { time: '' }).trim()}
          </div>
          <div
            className={`font-display text-[26px] font-bold leading-none tabular-nums sm:text-[32px] ${
              hurry ? 'motion-safe:animate-pulse text-up' : phase === 1 ? 'text-navy' : 'text-down'
            }`}
            data-tm-phase-left
          >
            {fmtClock(phaseLeft)}
          </div>
        </div>
        <div className="text-right">
          <div className="font-pixel text-[10px] text-[#6B5A42]">
            {t('tmTimer.dayLeft', { time: '' }).trim()}
          </div>
          <div
            className={`font-display text-xl font-bold leading-none tabular-nums sm:text-2xl ${
              hurry ? 'motion-safe:animate-pulse text-up' : 'text-navy'
            }`}
            data-tm-day-left
          >
            {fmtClock(dayLeft)}
          </div>
        </div>
        {hurry && (
          <span
            className="pixel-badge pixel-badge-red text-[10px] motion-safe:animate-pulse"
            data-tm-hurry
          >
            {t('tmTimer.hurry')}
          </span>
        )}
      </div>

      {/* 30칸 도트 프로그레스 바 — 앞 1/3(10칸) 금색, 나머지 네이비, 1/3 지점 눈금 */}
      <div className="relative mt-2.5" aria-hidden="true">
        <div
          className="grid gap-[2px] sm:gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${DOT_COUNT}, minmax(0, 1fr))` }}
          data-tm-bar
        >
          {Array.from({ length: DOT_COUNT }, (_, i) => {
            const on = i < filledDots;
            const isFirstThird = i < THIRD_DOTS;
            const cls = on
              ? isFirstThird
                ? 'bg-gold-deep'
                : hurry
                  ? 'bg-up'
                  : 'bg-down'
              : 'bg-[#E8DCC0]';
            return (
              <span
                key={i}
                className={`block h-3 border border-[#3A2C18]/60 sm:h-3.5 ${cls} ${
                  i === THIRD_DOTS - 1 ? 'mr-[3px] border-r-[3px] border-r-[#3A2C18]' : ''
                }`}
                data-on={on ? '1' : '0'}
              />
            );
          })}
        </div>
        <div className="mt-1 flex justify-between font-pixel text-[9px] text-[#6B5A42]">
          <span>00:00</span>
          <span className="-translate-x-1/2">1/3</span>
          <span>{fmtClock(dayLen)}</span>
        </div>
      </div>
    </section>
  );
}
