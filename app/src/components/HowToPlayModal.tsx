'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { CARD_CODES } from '@/lib/mock/data';
import {
  CardBackArt,
  CardIcon,
  PackageAntLogo,
  PixelSprite,
  SpeakerIcon,
} from '@/components/PixelSprite';

export const HOWTO_TOTAL_STEPS = 5;

const STEP_NUMBERS = [1, 2, 3, 4, 5] as const;

/* ---------- 16비트 도트 장면 스프라이트 (D-097) ---------- */

const SCENE_PALETTE: Record<string, string> = {
  d: '#3A2C18',
  g: '#F5C542',
  G: '#B8860B',
  w: '#FFF9E8',
  r: '#E53935',
  b: '#1E88E5',
};

const TROPHY_ROWS = [
  '..GGGGGGGG..',
  '.GggggggggG.',
  '.GgGGGGGGgG.',
  '..GggggggG..',
  '...GggggG...',
  '....GggG....',
  '.....gG.....',
  '.....gG.....',
  '....ggGG....',
  '...GGGGGG...',
  '..GGGGGGGG..',
  '..GddddddG..',
  '...GddddG...',
  '............',
];

const DOOR_ROWS = [
  '..dddddddd..',
  '.dggggggggd.',
  '.dgGGGGGGgd.',
  '.dgGwwwwGgd.',
  '.dgGwddwGgd.',
  '.dgGwddwGgd.',
  '.dgGwwwwGgd.',
  '.dgGGGGGGgd.',
  '.dgGwwwwGgd.',
  '.dgGwwwwGgd.',
  '.dggggggggd.',
  '..dddddddd..',
];

const HOURGLASS_ROWS = [
  '..dddddddd..',
  '..dggggggd..',
  '...dggggd...',
  '....dggd....',
  '.....dd.....',
  '.....dd.....',
  '....dggd....',
  '...dgwwgd...',
  '..dgwwwwgd..',
  '..dgwwwwgd..',
  '..dggggggd..',
  '..dddddddd..',
];

const CHART_ROWS = [
  '..................',
  '........rr........',
  '........rr....g...',
  '...g....rr....g...',
  '...g....rr....g...',
  '...g....rr..gggg..',
  '.gggg..rrrr.gggg..',
  '.gggg..rrrr..gg...',
  '..gg...rrrr..gg...',
  '..gg...rrrr..gg...',
  '..gg...rrrr..gg...',
  '..................',
];

const NEWS_ROWS = [
  '..dddddddddd..',
  '.dwwwwwwwwwwd.',
  '.dwggggggwwwd.',
  '.dwwwwwwwwwwd.',
  '.dwddddddwwwd.',
  '.dwwwwwwwwwwd.',
  '.dwddddddwwwd.',
  '.dwwwwwwwwwwd.',
  '.dwddddwwwddw.',
  '.dwwwwwwwddwd.',
  '..dddddddddd..',
  '..............',
];

const COIN_ROWS = [
  '..GGGGGG..',
  '.GggggggG.',
  'GggGGGGggG',
  'GgGggggGgG',
  'GgGgGGgGgG',
  'GgGgGGgGgG',
  'GgGggggGgG',
  'GggGGGGggG',
  '.GggggggG.',
  '..GGGGGG..',
];

const GLOBE_ROWS = [
  '...dddddd...',
  '..dbbggbbd..',
  '.dbbggggbbd.',
  '.dbbgggbbbd.',
  'dbbbgbbbbbbd',
  'dbbbbbbggbbd',
  'dbbbbggggbbd',
  '.dbbbgggbbd.',
  '.dbbbbggbbd.',
  '..dbbbbbbd..',
  '...dddddd...',
  '............',
];

const KEY_ROWS = [
  '..dddd........',
  '.dggggd.......',
  '.dgwwgd.......',
  '.dggggddddddd.',
  '..ddddggggggd.',
  '...........dgd',
  '..........dggd',
  '..........dd..',
];

function SceneFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex h-[112px] items-center justify-center overflow-hidden border-[3px] border-[#3A2C18] bg-[#1B243B] px-2 shadow-[inset_0_0_0_2px_#F5C542] sm:h-[150px] sm:px-3">
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          backgroundImage:
            'radial-gradient(rgba(245,197,66,0.18) 1px, transparent 1px), radial-gradient(rgba(95,227,255,0.10) 1px, transparent 1px)',
          backgroundSize: '8px 8px, 8px 8px',
          backgroundPosition: '0 0, 4px 4px',
        }}
      />
      <div className="relative flex items-center justify-center gap-2.5 sm:gap-4">{children}</div>
    </div>
  );
}

function RoomBadge({ rows, label }: { rows: string[]; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 border-2 border-[#3A2C18] bg-[#FDF1D7] px-1.5 py-1.5 shadow-[2px_2px_0_0_rgba(0,0,0,0.35)] sm:px-2">
      <PixelSprite rows={rows} palette={SCENE_PALETTE} size={40} />
      <span className="max-w-[84px] text-center font-pixel text-[9px] leading-tight text-navy sm:max-w-[104px]">
        {label}
      </span>
    </div>
  );
}

function StepScene({
  step,
  liveLabel,
  timeMachineLabel,
}: {
  step: number;
  liveLabel: string;
  timeMachineLabel: string;
}) {
  if (step === 0) {
    return (
      <SceneFrame>
        <PackageAntLogo size={82} />
        <PixelSprite rows={CHART_ROWS} palette={SCENE_PALETTE} size={104} />
        <PixelSprite rows={TROPHY_ROWS} palette={SCENE_PALETTE} size={56} />
      </SceneFrame>
    );
  }
  if (step === 1) {
    return (
      <SceneFrame>
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-2.5 sm:gap-4">
            <RoomBadge rows={DOOR_ROWS} label={liveLabel} />
            <span className="font-display text-xl font-bold text-gold" aria-hidden="true">
              +
            </span>
            <RoomBadge rows={HOURGLASS_ROWS} label={timeMachineLabel} />
          </div>
          <span className="border-2 border-gold bg-[#0D1322] px-2 py-0.5 font-pixel text-[10px] text-gold">
            /join/[code]
          </span>
        </div>
      </SceneFrame>
    );
  }
  if (step === 2) {
    return (
      <SceneFrame>
        <PixelSprite rows={CHART_ROWS} palette={SCENE_PALETTE} size={96} />
        <PixelSprite rows={NEWS_ROWS} palette={SCENE_PALETTE} size={62} />
        <PixelSprite rows={COIN_ROWS} palette={SCENE_PALETTE} size={36} />
      </SceneFrame>
    );
  }
  if (step === 3) {
    return (
      <SceneFrame>
        <div className="flex items-center gap-2.5 sm:gap-4">
          <div className="h-[78px] w-[56px] -rotate-6 drop-shadow-[2px_3px_0_rgba(0,0,0,0.4)] sm:h-[96px] sm:w-[69px]">
            <CardBackArt />
          </div>
          <div className="grid grid-cols-3 gap-1">
            {CARD_CODES.map((code) => (
              <span
                key={code}
                className="flex h-[32px] w-[32px] items-center justify-center border-2 border-[#3A2C18] bg-[#FDF1D7] shadow-[2px_2px_0_0_rgba(0,0,0,0.3)] sm:h-[36px] sm:w-[36px]"
              >
                <CardIcon code={code} size={24} />
              </span>
            ))}
          </div>
        </div>
      </SceneFrame>
    );
  }
  return (
    <SceneFrame>
      <PixelSprite rows={GLOBE_ROWS} palette={SCENE_PALETTE} size={46} />
      <div className="flex flex-col gap-1 font-pixel text-[9px] leading-none text-gold">
        <span className="border-2 border-[#0D1322] bg-[#0D1322] px-1.5 py-1">KO · EN · 中</span>
        <span className="border-2 border-[#0D1322] bg-[#0D1322] px-1.5 py-1">日 · ES</span>
      </div>
      <span className="flex h-[38px] w-[38px] items-center justify-center border-2 border-[#3A2C18] bg-[#1B243B] shadow-[2px_2px_0_0_rgba(0,0,0,0.35)]">
        <SpeakerIcon muted={false} size={22} />
      </span>
      <PixelSprite rows={KEY_ROWS} palette={SCENE_PALETTE} size={52} />
    </SceneFrame>
  );
}

/* ---------- 사용법 모달 ---------- */

export function HowToPlayModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  // 모달을 열 때마다 1단계부터 시작한다.
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        setStep((s) => Math.min(HOWTO_TOTAL_STEPS - 1, s + 1));
      } else if (e.key === 'ArrowLeft') {
        setStep((s) => Math.max(0, s - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const n = step + 1;
  const isLast = step === HOWTO_TOTAL_STEPS - 1;

  return (
    <div
      className="modal-overlay fixed inset-0 z-[85] flex items-center justify-center bg-[#0D1322]/80 p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="howto-title"
        className="modal-panel pixel-panel flex max-h-[92vh] w-[92vw] max-w-lg flex-col overflow-hidden"
        style={{ maxHeight: '92dvh' }}
      >
        {/* 상단 바: 배지 · 단계 표시 · 닫기(X) */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b-[3px] border-[#3A2C18] bg-navy px-3 py-1.5 shadow-[inset_0_-3px_0_0_#0D1322] sm:px-4 sm:py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center border-2 border-[#3A2C18] bg-gold font-display text-xs font-bold leading-none text-navy"
            >
              ?
            </span>
            <span className="truncate font-pixel text-[11px] font-bold tracking-wider text-gold">
              {t('howto.badge')}
            </span>
          </div>
          <span className="shrink-0 font-pixel text-xs text-cream" aria-live="polite">
            {n} / {HOWTO_TOTAL_STEPS}
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t('howto.close')}
            title={t('howto.close')}
            className="pixel-btn pixel-btn-cream pixel-btn-sm min-h-[44px] min-w-[44px] shrink-0 px-2 py-0"
          >
            ✕
          </button>
        </div>

        {/* 본문: 5단계 도트 장면 + 안내 */}
        <div className="scrollbar-pixel min-h-0 flex-1 space-y-2.5 overflow-y-auto bg-[#FFF9E8] p-3 sm:space-y-3 sm:p-5">
          <StepScene
            step={step}
            liveLabel={t('type.live')}
            timeMachineLabel={t('type.time_machine')}
          />
          <div>
            <h2
              id="howto-title"
              className="font-display text-[17px] font-bold leading-tight text-navy sm:text-xl"
            >
              {t(`howto.${n}.title`)}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[#5A4A35] sm:mt-1.5 sm:text-sm">
              {t(`howto.${n}.desc`)}
            </p>
            <ul className="mt-2 space-y-1 sm:mt-2.5 sm:space-y-1.5">
              {[1, 2, 3].map((i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-[13px] leading-snug text-[#2A2318] sm:text-sm"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[5px] h-2 w-2 shrink-0 border border-[#3A2C18] bg-gold"
                  />
                  <span>{t(`howto.${n}.p${i}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* 하단: 도트 인디케이터 · 뒤로/다음(마지막은 시작하기) */}
        <div className="shrink-0 border-t-[3px] border-[#3A2C18] bg-[#FDF1D7] px-3 pb-2.5 pt-1.5 sm:px-4 sm:pb-4 sm:pt-2">
          <div className="flex items-center justify-center">
            {STEP_NUMBERS.map((s, idx) => (
              <button
                key={s}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={t('howto.dot', { n: s })}
                aria-current={idx === step ? 'step' : undefined}
                className="flex h-8 w-8 items-center justify-center"
              >
                <span
                  className={`block border-2 border-[#3A2C18] ${
                    idx === step
                      ? 'h-4 w-4 bg-gold shadow-[inset_0_0_0_2px_#FFF9E8]'
                      : 'h-2.5 w-2.5 bg-[#B99A5B]'
                  }`}
                />
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              className="pixel-btn pixel-btn-cream min-w-[92px]"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
            >
              ← {t('howto.prev')}
            </button>
            <button
              type="button"
              className="pixel-btn min-w-[108px]"
              onClick={() => {
                if (isLast) onClose();
                else setStep((s) => Math.min(HOWTO_TOTAL_STEPS - 1, s + 1));
              }}
            >
              {isLast ? t('howto.start') : `${t('howto.next')} →`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- 전역 상태: 랜딩(`/`) 진입 시 자동 열기 + 헤더 `?` 버튼(D-097) ---------- */

interface HowToPlayContextValue {
  isOpen: boolean;
  openHowTo: () => void;
  closeHowTo: () => void;
}

const HowToPlayContext = createContext<HowToPlayContextValue | null>(null);

export function HowToPlayProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);
  const prevPathRef = useRef<string | null>(null);

  // 홈/랜딩(`/`)에 들어올 때마다 무조건 자동으로 연다. localStorage 영구 숨김 없음(D-097).
  useEffect(() => {
    if (pathname === '/' && prevPathRef.current !== '/') {
      setOpen(true);
    } else if (pathname !== '/' && prevPathRef.current === '/') {
      // 첫 방문 가드로 / → /start로 넘어갈 때 홈 모달이 /start를 가리지 않게 닫는다
      setOpen(false);
    }
    prevPathRef.current = pathname;
  }, [pathname]);

  const openHowTo = useCallback(() => setOpen(true), []);
  const closeHowTo = useCallback(() => setOpen(false), []);

  return (
    <HowToPlayContext.Provider value={{ isOpen: open, openHowTo, closeHowTo }}>
      {children}
      <HowToPlayModal open={open} onClose={closeHowTo} />
    </HowToPlayContext.Provider>
  );
}

export function useHowToPlay() {
  const ctx = useContext(HowToPlayContext);
  if (!ctx) throw new Error('useHowToPlay must be used within HowToPlayProvider');
  return ctx;
}
