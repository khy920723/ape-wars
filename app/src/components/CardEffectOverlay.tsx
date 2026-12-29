'use client';

import React, { useEffect, useState } from 'react';
import type { CardCode } from '@/lib/mock/data';
import { CARD_META } from '@/lib/mock/data';
import { useAudio } from '@/lib/audio/AudioProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { CardIcon, PixelSprite } from '@/components/PixelSprite';

export interface PeekHolding {
  name: string;
  quantity: number;
}

export interface OverlayPayload {
  id: number;
  cardCode: CardCode;
  mode: 'use' | 'receive' | 'test';
  fromName?: string;
  targetName?: string;
  blocked?: boolean;
  lockedStockName?: string;
  peekHoldings?: PeekHolding[];
  peekTargetName?: string;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduced(mq.matches);
      update();
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    } catch {
      return undefined;
    }
  }, []);
  return reduced;
}

const CRYSTAL_POS = [
  { left: '8%', top: '14%', size: 40, delay: 0 },
  { left: '74%', top: '10%', size: 54, delay: 0.08 },
  { left: '16%', top: '62%', size: 46, delay: 0.16 },
  { left: '70%', top: '64%', size: 38, delay: 0.22 },
  { left: '42%', top: '6%', size: 30, delay: 0.05 },
  { left: '6%', top: '38%', size: 26, delay: 0.2 },
  { left: '84%', top: '38%', size: 28, delay: 0.12 },
  { left: '46%', top: '74%', size: 24, delay: 0.18 },
];

const COIN_POS = [
  { dx: -120, dy: -90, delay: 0.05 },
  { dx: 110, dy: -110, delay: 0.1 },
  { dx: -150, dy: -20, delay: 0.16 },
  { dx: 140, dy: 10, delay: 0.08 },
  { dx: -80, dy: -140, delay: 0.22 },
  { dx: 70, dy: -150, delay: 0.14 },
  { dx: -130, dy: 60, delay: 0.26 },
  { dx: 120, dy: 70, delay: 0.2 },
];

export function CardEffectOverlay({
  payload,
  onClose,
}: {
  payload: OverlayPayload;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { playSfx, setCardBattle } = useAudio();
  const reduced = usePrefersReducedMotion();
  const [revealed, setRevealed] = useState(false);
  const code = payload.cardCode;

  useEffect(() => {
    setCardBattle(true);
    playSfx(code);
    return () => setCardBattle(false);
  }, [code, playSfx, setCardBattle]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    setRevealed(false);
    if (code !== 'peek') return undefined;
    const delay = reduced ? 150 : 1050;
    const timer = setTimeout(() => setRevealed(true), delay);
    return () => clearTimeout(timer);
  }, [code, reduced, payload.id]);

  const cardName = t(`card.${code}.name`);
  const color = CARD_META[code].color;
  const shakeClass = code === 'fee_bomb' && !reduced ? 'animate-shake' : '';

  const fromName = payload.fromName || t('app.name');
  const targetName = payload.targetName || '';
  const headline = payload.blocked
    ? t('overlay.blockedTitle')
    : payload.mode === 'receive'
      ? t('overlay.receivedFrom', { from: fromName })
      : cardName;
  let sub: string | null = null;
  if (payload.blocked) {
    sub = t('overlay.blockedDesc', { target: targetName || fromName });
  } else if (payload.mode === 'use' && targetName) {
    sub = t('overlay.appliedDesc', { target: targetName, card: cardName });
  } else if (payload.mode === 'receive' && targetName) {
    sub = t('overlay.appliedDesc', { target: targetName, card: cardName });
  } else if (payload.mode === 'test') {
    sub = payload.mode === 'test' && code === 'shield' ? t('overlay.shieldDesc') : t(`card.${code}.desc`);
  }

  return (
    <div
      className="card-overlay-root fixed inset-0 z-[100] flex select-none flex-col items-center justify-center overflow-hidden bg-[#090e1c]/95 text-cream"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={cardName}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(rgba(245,197,66,0.25) 1px, transparent 1px), linear-gradient(90deg, rgba(245,197,66,0.25) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${color}33 0%, transparent 62%)`,
        }}
      />

      <div className="relative z-10 flex w-full max-w-[540px] flex-col items-center gap-3 px-4 py-6">
        <div className="flex items-center gap-2">
          {payload.mode === 'test' && (
            <span className="pixel-badge pixel-badge-cream">{t('league.modeUse')} · TEST</span>
          )}
          <div className="ribbon font-display text-lg sm:text-xl">{cardName}</div>
        </div>

        <div
          className={`relative flex h-[min(68vw,340px)] w-[min(92vw,460px)] items-center justify-center overflow-hidden border-[4px] border-gold bg-[#121a31] shadow-[inset_0_0_0_4px_#0b1020,8px_8px_0_0_rgba(0,0,0,0.5)] ${shakeClass}`}
        >
          <div
            className="pointer-events-none absolute inset-0 opacity-30"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0 2px, transparent 2px 4px)',
            }}
          />
          {renderScene({
            code,
            t,
            payload,
            reduced,
            revealed,
            targetName,
            fromName,
          })}
        </div>

        <div className="min-h-[56px] text-center">
          <div className="font-display text-xl font-bold text-gold sm:text-2xl">{headline}</div>
          {sub && <div className="mt-1 text-sm text-cream/90 sm:text-base">{sub}</div>}
        </div>
        <div className="font-pixel text-[11px] text-cream/65">{t('overlay.tapClose')}</div>
      </div>

      <button
        type="button"
        className="pixel-btn pixel-btn-cream pixel-btn-sm absolute right-3 top-3 z-20"
        onClick={onClose}
      >
        {t('overlay.close')} ✕
      </button>
    </div>
  );
}

function renderScene({
  code,
  t,
  payload,
  reduced,
  revealed,
  targetName,
  fromName,
}: {
  code: CardCode;
  t: (key: string, vars?: Record<string, string | number>) => string;
  payload: OverlayPayload;
  reduced: boolean;
  revealed: boolean;
  targetName: string;
  fromName: string;
}) {
  if (code === 'order_block') {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <div
          className={`absolute h-48 w-48 rounded-full bg-[#E53935]/30 blur-xl ${reduced ? '' : 'animate-blink'}`}
        />
        <div className="absolute left-3 top-3 font-pixel text-[11px] tracking-widest text-gold/80">
          {t('overlay.order_block.scene')}
        </div>
        <div className="absolute bottom-9 left-5 right-5 animate-slideDown">
          <div
            className="h-11 border-[3px] border-[#2A2318]"
            style={{
              background:
                'repeating-linear-gradient(45deg,#E53935 0 14px,#FFF9E8 14px 28px)',
            }}
          />
          <div className="flex justify-between px-5">
            <div className="h-12 w-4 border-x-[3px] border-b-[3px] border-[#2A2318] bg-[#6B4A2B]" />
            <div className="h-12 w-4 border-x-[3px] border-b-[3px] border-[#2A2318] bg-[#6B4A2B]" />
          </div>
        </div>
        <div className="relative z-10 -rotate-6 animate-slam border-[5px] border-[#2A2318] bg-[#E53935] px-6 py-2 font-display text-4xl font-bold text-cream shadow-[6px_6px_0_0_#2A2318]">
          {t('sound.order_block')}
        </div>
        <div className="absolute right-3 top-3 font-pixel text-[11px] text-cream/60">STOP</div>
      </div>
    );
  }

  if (code === 'stock_lock') {
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center gap-3">
        <div className="relative flex items-center justify-center">
          <div
            className={`absolute h-40 w-40 border-4 border-[#F5C542]/70 ${reduced ? 'opacity-40' : 'animate-ringPulse'}`}
          />
          <div className={reduced ? '' : 'animate-slideDown'}>
            <CardIcon code="stock_lock" size={156} />
          </div>
        </div>
        <div className="animate-pop border-[3px] border-[#2A2318] bg-gold px-4 py-1 font-display text-2xl font-bold text-navy shadow-[4px_4px_0_0_#2A2318]">
          {t('sound.stock_lock')}
        </div>
        {payload.lockedStockName && (
          <div className="pixel-badge pixel-badge-navy text-sm">
            {t('overlay.lockStock', { stock: payload.lockedStockName })}
          </div>
        )}
        <div className="absolute left-3 top-3 font-pixel text-[11px] text-gold/80">
          {t('overlay.stock_lock.scene')}
        </div>
      </div>
    );
  }

  if (code === 'cash_freeze') {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="absolute inset-0 bg-gradient-to-b from-[#1E88E5]/25 via-transparent to-[#5FE3FF]/25" />
        {CRYSTAL_POS.map((c, i) => (
          <div
            key={i}
            className={`absolute animate-crystal border-2 border-[#E8FAFF] bg-[#5FE3FF] shadow-[0_0_12px_#5FE3FF] ${
              reduced ? '' : ''
            }`}
            style={{
              left: c.left,
              top: c.top,
              width: c.size,
              height: c.size,
              animationDelay: `${c.delay}s`,
              transform: 'rotate(45deg)',
            }}
          />
        ))}
        <div className="relative z-10 flex flex-col items-center gap-2">
          <CardIcon code="cash_freeze" size={132} />
          <div className="animate-pop border-[3px] border-[#0D47A1] bg-[#1E88E5] px-4 py-1 font-display text-3xl font-bold text-cream shadow-[4px_4px_0_0_#0D47A1]">
            {t('sound.cash_freeze')}
          </div>
        </div>
        <div className="absolute left-3 top-3 font-pixel text-[11px] text-[#9EE7FF]">
          {t('overlay.cash_freeze.scene')}
        </div>
      </div>
    );
  }

  if (code === 'fee_bomb') {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <div className="absolute inset-0 bg-gradient-to-t from-[#F57C00]/25 to-transparent" />
        {COIN_POS.map((c, i) => (
          <div
            key={i}
            className="absolute left-1/2 top-1/2 z-20 h-5 w-5 rounded-full border-2 border-[#7A5A18] bg-gold shadow-[1px_1px_0_0_#7A5A18] animate-coinFly"
            style={
              {
                '--dx': `${c.dx}px`,
                '--dy': `${c.dy}px`,
                animationDelay: `${c.delay}s`,
              } as React.CSSProperties
            }
          />
        ))}
        <div className="relative flex flex-col items-center gap-1">
          <div className="relative">
            <div
              className={`absolute -right-1 -top-3 h-4 w-4 rounded-full bg-[#FFEB3B] shadow-[0_0_10px_#FF9800] ${reduced ? '' : 'animate-blink'}`}
            />
            <div className={`${reduced ? '' : 'animate-floaty'}`}>
              <CardIcon code="fee_bomb" size={150} />
            </div>
          </div>
          <div className="break-keep animate-pop border-[3px] border-[#4E2A14] bg-[#F57C00] px-4 py-1 font-display text-3xl font-bold text-cream shadow-[4px_4px_0_0_#4E2A14]">
            {t('sound.fee_bomb')}
          </div>
        </div>
        <div className="absolute left-3 top-3 font-pixel text-[11px] text-[#FFCC80]">
          {t('overlay.fee_bomb.scene')}
        </div>
      </div>
    );
  }

  if (code === 'shield') {
    return (
      <div className="relative flex h-full w-full items-center justify-center">
        <div
          className={`absolute h-44 w-44 border-4 border-gold/70 ${reduced ? 'opacity-30' : 'animate-ringPulse'}`}
        />
        <div
          className={`absolute h-56 w-56 border-2 border-gold/40 ${reduced ? 'opacity-20' : 'animate-ringPulse'}`}
          style={{ animationDelay: '0.4s' }}
        />
        <div className={`relative ${reduced ? '' : 'animate-shieldExpand'}`}>
          <CardIcon code="shield" size={164} />
        </div>
        <div className="absolute left-3 top-3 font-pixel text-[11px] text-gold/80">
          {t('overlay.shield.scene')}
        </div>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 font-display text-2xl text-gold">
          ✦
        </div>
        <div className="absolute bottom-6 animate-pop border-[3px] border-[#2A2318] bg-gold px-4 py-1 font-display text-2xl font-bold text-navy shadow-[4px_4px_0_0_#2A2318]">
          {t('sound.shield')}
        </div>
      </div>
    );
  }

  // peek
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center px-4">
      <div className="absolute left-3 top-3 font-pixel text-[11px] text-[#C5B3FF]">
        {t('overlay.peek.scene')}
      </div>
      <div className="relative flex h-28 w-full items-center justify-center overflow-hidden border-2 border-[#7E57C2]/60 bg-[#0d1322]">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'linear-gradient(rgba(126,87,194,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(126,87,194,0.5) 1px, transparent 1px)',
            backgroundSize: '16px 16px',
          }}
        />
        {!reduced && (
          <div className="pointer-events-none absolute inset-y-0 left-0 w-24 animate-scanBeam bg-gradient-to-r from-transparent via-[#5FE3FF]/60 to-transparent" />
        )}
        <div className={reduced ? '' : 'animate-floaty'}>
          <CardIcon code="peek" size={96} />
        </div>
      </div>
      <div className="mt-3 w-full">
        {!revealed ? (
          <div className="text-center font-display text-2xl font-bold text-[#C5B3FF] animate-blink">
            {t('sound.peek')}
          </div>
        ) : (
          <div className="animate-pop border-2 border-[#7E57C2] bg-[#1B1840] p-2 text-left">
            <div className="mb-1 text-center font-bold text-[#C5B3FF]">
              {t('overlay.peekTitle', { name: payload.peekTargetName || targetName || fromName })}
            </div>
            {payload.peekHoldings && payload.peekHoldings.length > 0 ? (
              <ul className="space-y-1">
                {payload.peekHoldings.map((h) => (
                  <li
                    key={h.name}
                    className="flex items-center justify-between border-b border-dashed border-[#7E57C2]/40 px-1 py-0.5 text-sm"
                  >
                    <span className="text-cream">{h.name}</span>
                    <span className="font-bold text-gold">{h.quantity}주</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-center text-sm text-cream/80">{t('overlay.peekEmpty')}</div>
            )}
            <div className="mt-1 text-center text-[11px] text-cream/70">
              {t('overlay.peekNote')}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function MiniSpriteTest() {
  return <PixelSprite rows={['..']} palette={{}} />;
}
