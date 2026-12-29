'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type SeasonKey = 'spring' | 'summer' | 'autumn' | 'winter';
export type SeasonMode = 'auto' | SeasonKey;

export const SEASON_MODES: SeasonMode[] = ['auto', 'spring', 'summer', 'autumn', 'winter'];
export const SEASON_STORAGE_KEY = 'apewars.season_mode';

export function detectSeason(month: number): SeasonKey {
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

interface SeasonContextValue {
  mode: SeasonMode;
  season: SeasonKey;
  setMode: (next: SeasonMode) => void;
  cycleMode: () => void;
}

const SeasonContext = createContext<SeasonContextValue | null>(null);

export function SeasonProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<SeasonMode>('auto');
  const [season, setSeason] = useState<SeasonKey>(() => detectSeason(new Date().getMonth()));

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(SEASON_STORAGE_KEY);
    } catch {
      stored = null;
    }
    if (stored && SEASON_MODES.includes(stored as SeasonMode)) {
      const next = stored as SeasonMode;
      setModeState(next);
      setSeason(next === 'auto' ? detectSeason(new Date().getMonth()) : next);
    } else {
      setSeason(detectSeason(new Date().getMonth()));
    }
  }, []);

  const applyMode = useCallback((next: SeasonMode) => {
    setModeState(next);
    setSeason(next === 'auto' ? detectSeason(new Date().getMonth()) : next);
    try {
      localStorage.setItem(SEASON_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const cycleMode = useCallback(() => {
    const idx = SEASON_MODES.indexOf(mode);
    applyMode(SEASON_MODES[(idx + 1) % SEASON_MODES.length]);
  }, [mode, applyMode]);

  const value = useMemo(
    () => ({ mode, season, setMode: applyMode, cycleMode }),
    [mode, season, applyMode, cycleMode],
  );

  return <SeasonContext.Provider value={value}>{children}</SeasonContext.Provider>;
}

export function useSeason() {
  const ctx = useContext(SeasonContext);
  if (!ctx) throw new Error('useSeason must be used within SeasonProvider');
  return ctx;
}

/* ------------------------------------------------------------------ */
/*  Canvas 2D 사계절 레이어 (D-098)                                     */
/*  - 봄/가을: 흩날리는 도트 잎 + 하단 더미(마우스 이동 방향으로 흩날림)      */
/*  - 여름: 반짝이는 물방울/반딧불이(마우스 근처에서 톡톡 튕겨 퍼짐)          */
/*  - 겨울: 도트 눈송이 + 하단 쌓인 눈 더미(포인터가 닿으면 실시간으로 흩날림)   */
/* ------------------------------------------------------------------ */

const TINTS: Record<SeasonKey, [string, string]> = {
  spring: ['rgba(255, 183, 197, 0.06)', 'rgba(255, 241, 205, 0.07)'],
  summer: ['rgba(94, 227, 255, 0.05)', 'rgba(167, 243, 208, 0.06)'],
  autumn: ['rgba(245, 158, 11, 0.05)', 'rgba(217, 119, 6, 0.06)'],
  winter: ['rgba(207, 239, 255, 0.07)', 'rgba(232, 246, 255, 0.08)'],
};

const SPRING_TONES = ['#FFC2D1', '#FFD7E2', '#FF9EB5', '#FFF1F5', '#FFB3C7'];
const AUTUMN_TONES = ['#F59E0B', '#D97706', '#B45309', '#DC2626', '#FBBF24', '#EA580C'];
// 크림(#FDF6E3) 배경 위에서도 또렷하게 보이도록 진하고 선명한 블루/시안으로 올림(사용자 요청)
const SUMMER_TONES = ['#1D74D4', '#0EA5E9', '#0369A1', '#0EA5E9', '#1D74D4'];
const WINTER_TONES = ['#EBF5FF', '#8FC2F0', '#5B8EC9'];
const WINTER_OUTLINE = '#5B8EC9';

interface Leaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  tone: number;
  phase: number;
  sway: number;
  kicked: boolean;
  rot: number;
  vr: number;
}

interface PileItem {
  x: number;
  y: number;
  size: number;
  tone: number;
}

interface Fly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  tone: number;
  phase: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  tone: number;
}

interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  tone: number;
  phase: number;
  burst: boolean;
  life: number;
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function drawTint(ctx: CanvasRenderingContext2D, w: number, h: number, season: SeasonKey) {
  const [top, bottom] = TINTS[season];
  const g1 = ctx.createLinearGradient(0, 0, 0, h * 0.32);
  g1.addColorStop(0, top);
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h * 0.32);
  const g2 = ctx.createLinearGradient(0, h * 0.72, 0, h);
  g2.addColorStop(0, 'rgba(0,0,0,0)');
  g2.addColorStop(1, bottom);
  ctx.fillStyle = g2;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);
}

function drawBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: string,
  sparkle = false,
) {
  const px = Math.round(x - s / 2);
  const py = Math.round(y - s / 2);
  ctx.fillStyle = color;
  ctx.fillRect(px, py, s, s - 1);
  ctx.fillRect(px + 1, py - 1, Math.max(1, s - 2), 1);
  if (s >= 5) ctx.fillRect(px + s - 2, py + s - 2, 1, 1);
  if (sparkle) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(px + 1, py, 1, 1);
  }
}

/** 겨울 눈송이: 딥 슬레이트(#5B8EC9) 테두리 + 아이스 블루/화이트 본체 */
function drawSnowBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: string,
  sparkle = false,
) {
  const px = Math.round(x - s / 2);
  const py = Math.round(y - s / 2);
  // 딥 슬레이트 테두리(한 픽셀 두껍게)
  ctx.fillStyle = WINTER_OUTLINE;
  ctx.fillRect(px - 1, py - 1, s + 2, s + 1);
  ctx.fillRect(px, py + s - 1, s, 1);
  ctx.fillRect(px, py - 1, s, 1);
  // 본체(아이스 블루·화이트)
  ctx.fillStyle = color;
  ctx.fillRect(px, py, s, Math.max(1, s - 1));
  if (s >= 3) {
    ctx.fillStyle = '#EBF5FF';
    ctx.fillRect(px + 1, py, Math.max(1, s - 2), 1);
  }
  if (sparkle) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(px + 1, py, 1, 1);
  }
}

export function SeasonLayer() {
  const { season } = useSeason();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let W = window.innerWidth;
    let H = window.innerHeight;
    let dpr = 1;
    let footerH = 38;

    const coarse =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(W * dpr));
      canvas.height = Math.max(1, Math.floor(H * dpr));
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const footer = document.querySelector('footer');
      if (footer) {
        const h = footer.getBoundingClientRect().height;
        if (h > 0) footerH = h;
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const groundY = () => H - footerH;

    // 포인터 추적 (터치·coarse 포인터에서는 반발 비활성)
    const pointer = { x: -9999, y: -9999, lastX: -9999, lastY: -9999, active: false };
    let velX = 0;
    let velY = 0;
    let speed = 0;
    let lastPointerAt = 0;

    const onPointerMove = (e: PointerEvent) => {
      if (coarse || e.pointerType === 'touch') return;
      if (pointer.x < -9000) {
        pointer.lastX = e.clientX;
        pointer.lastY = e.clientY;
      }
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      lastPointerAt = performance.now();
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let raf = 0;
    let running = true;
    let last = performance.now();
    let t = 0;
    let resumeFrame: (() => void) | null = null;

    const trackPointer = () => {
      const now = performance.now();
      if (pointer.x > -9000) {
        const dx = pointer.x - pointer.lastX;
        const dy = pointer.y - pointer.lastY;
        pointer.lastX = pointer.x;
        pointer.lastY = pointer.y;
        if (Math.abs(dx) < 400 && Math.abs(dy) < 400) {
          velX = velX * 0.72 + dx * 60 * 0.28;
          velY = velY * 0.72 + dy * 60 * 0.28;
        }
        speed = Math.hypot(velX, velY);
        if (now - lastPointerAt > 220) {
          velX *= 0.86;
          velY *= 0.86;
          speed *= 0.86;
        }
      } else {
        speed = 0;
      }
    };

    /* ---------------- 버튼·인풋 윗면 계절 입자 더미 (상호작용) --------------
     * - 화면 안에 보이는 버튼·인풋(최대 30개)의 윗면(top edge)에 얇은 도트 더미(3~6px)를 쌓는다.
     * - 포인터가 스치거나 클릭·포커스하면 그 더미가 포인터 이동 방향으로 흩날려 떨어진다.
     * - DOM 스캔은 0.5초 간격(리사이즈·스크롤 시 120ms 간격)으로만 하고,
     *   캔버스는 pointer-events: none 이라 클릭·텍스트를 가로지 않는다.
     * - coarse(터치)·prefers-reduced-motion 에서는 포인터 반발을 끄다. */
    const SURFACE_SELECTOR = '.pixel-btn, button, input, textarea, select, .pixel-input';
    const MAX_SURFACES = 30;
    const MAX_DOTS_PER_SURFACE = 16;
    const surfaceTones =
      season === 'spring'
        ? SPRING_TONES
        : season === 'summer'
          ? SUMMER_TONES
          : season === 'autumn'
            ? AUTUMN_TONES
            : WINTER_TONES;
    const surfaceMinSize = season === 'summer' || season === 'winter' ? 2 : 3;
    const surfaceMaxSize = season === 'winter' ? 4 : 5;
    const surfaceStep = surfaceMinSize;

    interface SurfaceDot {
      rx: number;
      layer: number;
      size: number;
      tone: number;
      phase: number;
    }
    interface SurfaceTarget {
      el: Element;
      left: number;
      top: number;
      width: number;
      height: number;
      dots: SurfaceDot[];
      wasInside: boolean;
    }
    const surfaces: SurfaceTarget[] = [];
    let lastScanAt = -10000;
    let emitScatter:
      | ((x: number, y: number, vx: number, vy: number, size: number, tone: number) => void)
      | null = null;

    const maxDotsFor = (width: number) => clamp(Math.round(width / 10), 4, MAX_DOTS_PER_SURFACE);
    const makeDot = (size: number, tone: number): SurfaceDot => ({
      rx: 0,
      layer: Math.random() < 0.4 ? 1 : 0,
      size: clamp(size, surfaceMinSize, surfaceMaxSize),
      tone,
      phase: Math.random() * Math.PI * 2,
    });

    const seedDots = (s: SurfaceTarget) => {
      const count = clamp(Math.round(s.width / 20), 2, 9);
      s.dots = [];
      for (let i = 0; i < count; i++) {
        const d = makeDot(
          surfaceMinSize + Math.floor(Math.random() * (surfaceMaxSize - surfaceMinSize + 1)),
          Math.floor(Math.random() * surfaceTones.length),
        );
        d.rx = clamp((i + 0.5 + (Math.random() - 0.5) * 0.7) / count, 0.02, 0.98);
        s.dots.push(d);
      }
    };

    const scanSurfaces = (minGap = 500) => {
      const now = performance.now();
      if (now - lastScanAt < minGap) return;
      lastScanAt = now;
      const els = document.querySelectorAll<HTMLElement>(SURFACE_SELECTOR);
      let count = 0;
      const seen: Array<{ el: Element; left: number; top: number; width: number; height: number }> = [];
      for (const el of Array.from(els)) {
        if (count >= MAX_SURFACES) break;
        if (el.closest('header') || el.closest('.season-layer')) continue;
        if (el.getAttribute('aria-hidden') === 'true') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 16 || r.height < 12) continue;
        if (r.bottom < -4 || r.top > H + 4 || r.right < 0 || r.left > W) continue;
        seen.push({ el, left: r.left, top: r.top, width: r.width, height: r.height });
        count++;
      }
      const kept: SurfaceTarget[] = [];
      for (const r of seen) {
        const prev = surfaces.find((s) => s.el === r.el);
        if (prev) {
          prev.left = r.left;
          prev.top = r.top;
          prev.width = r.width;
          prev.height = r.height;
          kept.push(prev);
        } else {
          const s: SurfaceTarget = { ...r, dots: [], wasInside: false };
          seedDots(s);
          kept.push(s);
        }
      }
      surfaces.length = 0;
      surfaces.push(...kept);
    };

    const scatterDots = (s: SurfaceTarget, maxCount: number, power: number) => {
      if (!emitScatter || s.dots.length === 0) return;
      const n = Math.min(maxCount, s.dots.length);
      for (let i = 0; i < n; i++) {
        if (s.dots.length === 0) break;
        let idx = Math.floor(Math.random() * s.dots.length);
        if (pointer.x > -9000) {
          let best = -1;
          let bestD = Infinity;
          for (let j = 0; j < s.dots.length; j++) {
            const dx = s.left + s.dots[j].rx * s.width - pointer.x;
            const d = Math.abs(dx);
            if (d < bestD) {
              bestD = d;
              best = j;
            }
          }
          if (best >= 0) idx = best;
        }
        const dot = s.dots.splice(idx, 1)[0];
        const x = s.left + dot.rx * s.width;
        const y = s.top - 1 - dot.size / 2 - dot.layer * surfaceStep;
        const dirX = clamp(velX / 260, -3.5, 3.5);
        const dirY = clamp(velY / 260, -2.5, 2.5);
        const jitter = (Math.random() - 0.5) * 70;
        emitScatter(
          x,
          y,
          (dirX * 190 + jitter) * power,
          (dirY * 110 - 35 - Math.random() * 65) * power,
          dot.size,
          dot.tone,
        );
      }
    };

    const hoverScatter = () => {
      if (coarse || reduced) return;
      if (!pointer.active || pointer.x < -9000) return;
      const speedNow = Math.hypot(velX, velY);
      for (const s of surfaces) {
        const inside =
          pointer.x >= s.left - 4 &&
          pointer.x <= s.left + s.width + 4 &&
          pointer.y >= s.top - 10 &&
          pointer.y <= s.top + s.height + 4;
        if (!inside) {
          s.wasInside = false;
          continue;
        }
        if (s.dots.length > 0) {
          if (!s.wasInside) {
            scatterDots(s, Math.min(4, s.dots.length), 0.65);
          } else if (speedNow > 30) {
            scatterDots(s, 1, 0.5);
          }
        }
        s.wasInside = true;
      }
    };

    const drawSurfaces = () => {
      for (const s of surfaces) {
        for (const d of s.dots) {
          const x = s.left + d.rx * s.width;
          const y = s.top - 1 - d.size / 2 - d.layer * surfaceStep;
          drawBlock(ctx, x, y, d.size, surfaceTones[d.tone], d.tone % 3 === 0);
        }
      }
    };

    /** 떨어지는 입자가 버튼·인풋 윗면에 닿으면 더미에 쌓는다(가득 찾면 false → 바닥으로). */
    const trySettleOnSurface = (
      x: number,
      y: number,
      prevY: number,
      size: number,
      tone: number,
    ): boolean => {
      for (const s of surfaces) {
        if (x < s.left + 2 || x > s.left + s.width - 2) continue;
        if (prevY <= s.top && y >= s.top && y <= s.top + 10) {
          if (s.dots.length >= maxDotsFor(s.width)) return false;
          const dot = makeDot(size, tone);
          dot.rx = clamp((x - s.left) / Math.max(1, s.width), 0.02, 0.98);
          s.dots.push(dot);
          return true;
        }
      }
      return false;
    };

    const onSurfacePointerDown = (e: PointerEvent) => {
      if (coarse || reduced || e.pointerType === 'touch') return;
      const target = e.target instanceof Element ? e.target.closest(SURFACE_SELECTOR) : null;
      if (!target) return;
      const s = surfaces.find((x) => x.el === target);
      if (s) scatterDots(s, s.dots.length, 0.85);
    };
    const onSurfaceFocusIn = (e: FocusEvent) => {
      if (coarse || reduced) return;
      const target = e.target instanceof Element ? e.target.closest(SURFACE_SELECTOR) : null;
      if (!target) return;
      const s = surfaces.find((x) => x.el === target);
      if (s) scatterDots(s, Math.min(s.dots.length, 10), 0.7);
    };
    const onSurfaceScrollOrResize = () => scanSurfaces(120);
    window.addEventListener('pointerdown', onSurfacePointerDown, { passive: true, capture: true });
    document.addEventListener('focusin', onSurfaceFocusIn, true);
    window.addEventListener('scroll', onSurfaceScrollOrResize, { passive: true, capture: true });
    window.addEventListener('resize', onSurfaceScrollOrResize);
    scanSurfaces(0);

    /* ---------------- 봄·가을: 흩날리는 잎 + 하단 더미 ---------------- */
    const setupLeafSeason = () => {
      const tones = season === 'spring' ? SPRING_TONES : AUTUMN_TONES;
      const minSize = season === 'spring' ? 4 : 5;
      const maxSize = season === 'spring' ? 8 : 10;
      const count = reduced ? 10 : W < 640 ? 22 : 46;
      const maxPile = reduced ? 18 : 92;
      const pile: PileItem[] = [];
      const leaves: Leaf[] = [];

      const randSize = () => minSize + Math.floor(Math.random() * (maxSize - minSize + 1));
      const makeLeaf = (init: boolean): Leaf => {
        const size = randSize();
        return {
          x: Math.random() * W,
          y: init ? Math.random() * H * 0.85 : -20 - Math.random() * 50,
          vx: 0,
          vy: (season === 'autumn' ? 26 + Math.random() * 34 : 16 + Math.random() * 26) * (reduced ? 0.4 : 1),
          size,
          tone: Math.floor(Math.random() * tones.length),
          phase: Math.random() * Math.PI * 2,
          sway: 12 + Math.random() * 22,
          kicked: false,
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 2,
        };
      };

      for (let i = 0; i < count; i++) leaves.push(makeLeaf(true));

      const addPile = (x: number) => {
        if (pile.length >= maxPile) return;
        const g = groundY();
        pile.push({
          x: clamp(x + (Math.random() - 0.5) * 14, 2, W - 2),
          y: g - 3 - Math.random() * Math.random() * 26,
          size: randSize(),
          tone: Math.floor(Math.random() * tones.length),
        });
      };
      for (let i = 0; i < maxPile * 0.55; i++) {
        addPile(Math.random() * W);
      }

      emitScatter = (x, y, vx, vy, size, tone) => {
        leaves.push({
          x,
          y,
          vx,
          vy,
          size: clamp(size + 1, minSize, maxSize),
          tone,
          phase: Math.random() * Math.PI * 2,
          sway: 0,
          kicked: true,
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 8,
        });
        const cap = count + maxPile + 80;
        if (leaves.length > cap) leaves.splice(0, leaves.length - cap);
      };

      const frame = (now: number) => {
        if (!running) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now;
        t += dt;
        trackPointer();

        ctx.clearRect(0, 0, W, H);
        drawTint(ctx, W, H, season);
        if (performance.now() - lastScanAt > 500) scanSurfaces(500);
        hoverScatter();
        drawSurfaces();

        const g = groundY();

        // 하단 더미 그리기
        for (const it of pile) {
          drawBlock(ctx, it.x, it.y, it.size, tones[it.tone], it.tone % 3 === 0);
        }

        // 포인터가 더미를 스치면 이동 속도·방향으로 흩날림
        if (!coarse && pointer.active && speed > 45) {
          const R = 82;
          const R2 = R * R;
          for (let i = pile.length - 1; i >= 0; i--) {
            const it = pile[i];
            const dx = it.x - pointer.x;
            const dy = it.y - pointer.y;
            if (dx * dx + dy * dy <= R2) {
              pile.splice(i, 1);
              const dist = Math.max(10, Math.hypot(dx, dy));
              leaves.push({
                x: it.x,
                y: it.y,
                vx: clamp(velX * 0.55, -900, 900) + (dx / dist) * (50 + Math.random() * 90),
                vy: clamp(velY * 0.4, -600, 600) - (50 + Math.random() * 120),
                size: it.size,
                tone: it.tone,
                phase: Math.random() * Math.PI * 2,
                sway: 0,
                kicked: true,
                rot: Math.random() * Math.PI,
                vr: (Math.random() - 0.5) * 8,
              });
            }
          }
          if (leaves.length > count + maxPile + 40) {
            leaves.splice(0, leaves.length - (count + maxPile + 40));
          }
        }

        // 잎 입자 업데이트·그리기
        for (const p of leaves) {
          const prevY = p.y;
          if (!p.kicked) {
            p.phase += dt * 1.35;
            p.x += (Math.sin(p.phase) * p.sway + (season === 'autumn' ? 9 : 4)) * dt * (reduced ? 0.4 : 1);
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
          } else {
            p.vx *= 1 - Math.min(0.4, dt * 1.4);
            p.vy += (season === 'autumn' ? 250 : 175) * dt * (reduced ? 0.5 : 1);
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
          }

          if (!p.kicked && trySettleOnSurface(p.x, p.y, prevY, p.size, p.tone)) {
            Object.assign(p, makeLeaf(false));
            continue;
          }
          if (p.y >= g - 3) {
            if (pile.length < maxPile) addPile(p.x);
            Object.assign(p, makeLeaf(false));
            continue;
          }
          if (p.x < -40) p.x = W + 30;
          else if (p.x > W + 40) p.x = -30;

          // 바람에 날리는 잎은 살짝 흔들리는 픽셀 블록으로
          const wobble = p.kicked ? 0 : Math.round(Math.sin(p.phase * 1.7) * 1.5);
          drawBlock(ctx, p.x, p.y + wobble, p.size, tones[p.tone], p.tone % 4 === 0);
        }

        raf = requestAnimationFrame(frame);
      };
      resumeFrame = () => {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      };
      resumeFrame();
    };

    /* ---------------- 여름: 반짝이는 물방울·반딧불이 ---------------- */
    const setupSummerSeason = () => {
      const count = reduced ? 12 : W < 640 ? 22 : 36;
      const flies: Fly[] = [];
      const sparks: Spark[] = [];
      let sparkBudget = 0;

      const makeFly = (init: boolean): Fly => ({
        x: Math.random() * W,
        y: init ? Math.random() * H * 0.92 : H * 0.92 + Math.random() * 20,
        vx: (Math.random() - 0.5) * 24,
        vy: -6 - Math.random() * 14,
        size: 2 + Math.floor(Math.random() * 3),
        tone: Math.floor(Math.random() * SUMMER_TONES.length),
        phase: Math.random() * Math.PI * 2,
      });
      for (let i = 0; i < count; i++) flies.push(makeFly(true));

      emitScatter = (x, y, vx, vy, size, tone) => {
        if (sparks.length > 140) return;
        sparks.push({
          x,
          y,
          vx: vx * 0.9,
          vy: vy * 0.9,
          life: 0.8,
          maxLife: 0.8,
          size: clamp(size, 2, 3),
          tone,
        });
      };

      const frame = (now: number) => {
        if (!running) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now;
        t += dt;
        trackPointer();

        ctx.clearRect(0, 0, W, H);
        drawTint(ctx, W, H, season);
        if (performance.now() - lastScanAt > 500) scanSurfaces(500);
        hoverScatter();
        drawSurfaces();
        // 버튼·인풋 윗면에 물방울이 천천히 맺힌다
        if (!reduced && surfaces.length > 0 && Math.random() < dt * 3) {
          const s = surfaces[Math.floor(Math.random() * surfaces.length)];
          if (s.dots.length < maxDotsFor(s.width)) {
            const d = makeDot(
              2 + Math.floor(Math.random() * 2),
              Math.floor(Math.random() * SUMMER_TONES.length),
            );
            d.rx = Math.random();
            s.dots.push(d);
          }
        }

        const R = 92;
        const maxSparks = reduced ? 26 : 86;
        sparkBudget = Math.min(4, sparkBudget + dt * 30);

        for (const f of flies) {
          f.phase += dt * 1.4;
          f.vx += Math.sin(t * 1.2 + f.phase) * 10 * dt;
          f.vy += Math.cos(t * 0.9 + f.phase * 1.6) * 10 * dt - 4 * dt;

          if (!coarse && pointer.active) {
            const dx = f.x - pointer.x;
            const dy = f.y - pointer.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < R * R) {
              const d = Math.max(8, Math.sqrt(d2));
              const strength = (1 - d / R) * (reduced ? 180 : 460 + Math.min(700, speed) * 0.9);
              f.vx += (dx / d) * strength * dt * 2.4;
              f.vy += (dy / d) * strength * dt * 2.4;
              if (sparks.length < maxSparks && sparkBudget >= 1) {
                sparkBudget -= 1;
                const ang = Math.random() * Math.PI * 2;
                const sp = 50 + Math.random() * 130;
                sparks.push({
                  x: f.x,
                  y: f.y,
                  vx: Math.cos(ang) * sp + clamp(velX, -500, 500) * 0.25,
                  vy: Math.sin(ang) * sp - 20 + clamp(velY, -400, 400) * 0.2,
                  life: 0.55,
                  maxLife: 0.55,
                  size: 2 + Math.floor(Math.random() * 2),
                  tone: f.tone,
                });
              }
            }
          }

          // 속도 제한·감쇠
          const sp = Math.hypot(f.vx, f.vy);
          const maxSp = reduced ? 40 : 260;
          if (sp > maxSp) {
            f.vx = (f.vx / sp) * maxSp;
            f.vy = (f.vy / sp) * maxSp;
          }
          f.vx *= 1 - dt * 0.55;
          f.vy *= 1 - dt * 0.55;

          f.x += f.vx * dt;
          f.y += f.vy * dt;
          if (f.x < -10) f.x = W + 8;
          else if (f.x > W + 10) f.x = -8;
          if (f.y < -12) {
            f.y = -12;
            f.vy = Math.abs(f.vy) + 4;
          } else if (f.y > groundY() + 8) {
            f.y = groundY() + 8;
            f.vy = -Math.abs(f.vy) - 6;
          }
        }

        // 물방울 스파클 업데이트
        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.life -= dt;
          if (s.life <= 0) {
            sparks.splice(i, 1);
            continue;
          }
          s.vy += 150 * dt;
          s.vx *= 1 - dt * 1.6;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
        }

        // 스파클(작은 물방울) 그리기 — 크림 배경 위에서도 선명한 블루/시안
        for (const s of sparks) {
          const a = Math.max(0, s.life / s.maxLife);
          ctx.globalAlpha = Math.min(1, a * 1.1);
          drawBlock(ctx, s.x, s.y, s.size, SUMMER_TONES[s.tone], true);
        }
        ctx.globalAlpha = 1;

        // 반딧불이 그리기 (은은한 글로우 + 반짝임)
        for (const f of flies) {
          const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.3 + f.phase));
          ctx.globalAlpha = 0.3 * tw;
          ctx.fillStyle = SUMMER_TONES[f.tone];
          ctx.fillRect(Math.round(f.x - f.size), Math.round(f.y - f.size), f.size * 2 + 1, f.size * 2 + 1);
          ctx.globalAlpha = 0.85 + 0.15 * tw;
          drawBlock(ctx, f.x, f.y, f.size, SUMMER_TONES[f.tone], tw > 0.8);
        }
        ctx.globalAlpha = 1;

        raf = requestAnimationFrame(frame);
      };
      resumeFrame = () => {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      };
      resumeFrame();
    };

    /* ---------------- 겨울: 눈송이 + 하단 눈 더미 ---------------- */
    const setupWinterSeason = () => {
      const STEP = 6;
      const maxH = reduced ? 26 : 54;
      const flakeCount = reduced ? 16 : W < 640 ? 36 : 74;
      const maxBurst = reduced ? 40 : 150;
      let cols = 0;
      let heights: number[] = [];
      const flakes: Flake[] = [];

      const buildHeights = () => {
        cols = Math.ceil(W / STEP) + 1;
        heights = new Array(cols).fill(0);
        for (let i = 0; i < cols; i++) {
          const base =
            (reduced ? 12 : 20) +
            Math.sin(i * 0.11) * 5 +
            Math.sin(i * 0.037 + 1.3) * 4 +
            Math.random() * 3;
          heights[i] = clamp(base, 6, maxH);
        }
      };
      buildHeights();

      const heightAt = (x: number) => {
        const i = clamp(Math.round(x / STEP), 0, cols - 1);
        return heights[i] || 0;
      };

      const makeFlake = (init: boolean): Flake => ({
        x: Math.random() * W,
        y: init ? Math.random() * H * 0.9 : -12 - Math.random() * 40,
        vx: 0,
        vy: (14 + Math.random() * 30) * (reduced ? 0.45 : 1),
        size: 2 + Math.floor(Math.random() * 3),
        tone: Math.floor(Math.random() * WINTER_TONES.length),
        phase: Math.random() * Math.PI * 2,
        burst: false,
        life: 0,
      });
      for (let i = 0; i < flakeCount; i++) flakes.push(makeFlake(true));

      const spawnBurst = (x: number, y: number, vx: number, vy: number, size: number, tone: number) => {
        let burstCount = 0;
        for (const f of flakes) if (f.burst) burstCount++;
        if (burstCount >= maxBurst) return;
        flakes.push({ x, y, vx, vy, size, tone, phase: Math.random() * 6, burst: true, life: 1.1 });
      };

      const onResize = () => buildHeights();
      window.addEventListener('resize', onResize);

      emitScatter = (x, y, vx, vy, size, tone) => {
        spawnBurst(x, y, vx, vy, size, tone);
      };

      const frame = (now: number) => {
        if (!running) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
        last = now;
        t += dt;
        trackPointer();

        ctx.clearRect(0, 0, W, H);
        drawTint(ctx, W, H, season);
        if (performance.now() - lastScanAt > 500) scanSurfaces(500);
        hoverScatter();
        drawSurfaces();

        const g = groundY();

        // 포인터가 눈 더미에 닿으면 이동 속도·방향으로 눈 입자가 실시간 흩날림
        if (!coarse && pointer.active && pointer.y > g - heightAt(pointer.x) - 34) {
          const R = 72;
          const kickSpeed = speed > 30 ? clamp(speed / 520, 0.35, 2.6) : 0.25;
          let spawned = 0;
          for (let i = 0; i < cols; i++) {
            const cx = i * STEP;
            const d = Math.abs(cx - pointer.x);
            if (d > R) continue;
            const h = heights[i];
            if (h <= 4) continue;
            const falloff = 1 - d / R;
            const cut = falloff * 1.5 * kickSpeed;
            if (cut < 0.05) continue;
            heights[i] = Math.max(3, h - cut);
            if (spawned < 5 && Math.random() < 0.55 + falloff * 0.4) {
              spawned++;
              const dir = cx < pointer.x ? -1 : 1;
              spawnBurst(
                cx + (Math.random() - 0.5) * STEP,
                g - heights[i] - 1 - Math.random() * 4,
                clamp(velX * 0.62, -900, 900) + dir * (30 + Math.random() * 90) + (Math.random() - 0.5) * 60,
                Math.min(0, clamp(velY * 0.35, -500, 500)) - (55 + Math.random() * 150),
                2 + Math.floor(Math.random() * 3),
                Math.floor(Math.random() * WINTER_TONES.length),
              );
            }
          }
        }

        // 눈 더미(높이 맵) 그리기 — 도트 계단 형태
        // 크림 배경 위 시인성을 위해 아이스 블루 본체 + 딥 슬레이트 테두리/그림자(사용자 요청)
        for (let i = 0; i < cols; i++) {
          const qh = Math.floor(heights[i] / 3) * 3;
          if (qh <= 0) continue;
          const x = i * STEP;
          ctx.fillStyle = '#8FC2F0';
          ctx.fillRect(x, g - qh, STEP, qh);
          // 윗면 하이라이트 (#EBF5FF)
          ctx.fillStyle = '#EBF5FF';
          ctx.fillRect(x, g - qh + 1, STEP, Math.min(2, Math.max(0, qh - 1)));
          // 딥 슬레이트 테두리(윗선·아래 그림자·계단 좌우 가장자리)
          ctx.fillStyle = WINTER_OUTLINE;
          ctx.fillRect(x, g - qh, STEP, 1);
          const bottomH = Math.min(3, qh);
          ctx.fillRect(x, g - bottomH, STEP, bottomH);
          const leftH = i > 0 ? Math.floor(heights[i - 1] / 3) * 3 : 0;
          const rightH = i < cols - 1 ? Math.floor(heights[i + 1] / 3) * 3 : 0;
          if (leftH < qh) ctx.fillRect(x, g - qh, 1, qh);
          if (rightH < qh) ctx.fillRect(x + STEP - 1, g - qh, 1, qh);
        }

        // 눈송이 업데이트·그리기
        for (let i = flakes.length - 1; i >= 0; i--) {
          const f = flakes[i];
          if (f.burst) {
            f.life -= dt;
            f.vy += 260 * dt;
            f.vx *= 1 - Math.min(0.3, dt * 1.2);
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            if (f.life <= 0 || f.y > H + 20) {
              flakes.splice(i, 1);
              continue;
            }
            ctx.globalAlpha = clamp(f.life / 1.1, 0, 1) * 0.95;
            drawSnowBlock(ctx, f.x, f.y, f.size, WINTER_TONES[f.tone], true);
            ctx.globalAlpha = 1;
            continue;
          }

          f.phase += dt * 1.2;
          const prevY = f.y;
          f.x += Math.sin(f.phase) * 11 * dt * (reduced ? 0.5 : 1);
          f.y += f.vy * dt;
          if (f.x < -10) f.x = W + 6;
          else if (f.x > W + 10) f.x = -6;

          // 버튼·인풋 윗면에 닿으면 얇은 눈 더미로 쌓인다
          if (trySettleOnSurface(f.x, f.y, prevY, f.size, f.tone)) {
            Object.assign(f, makeFlake(false));
            continue;
          }

          const floor = g - heightAt(f.x);
          if (f.y >= floor) {
            const ci = clamp(Math.round(f.x / STEP), 0, cols - 1);
            const cap = maxH;
            if (heights[ci] < cap) heights[ci] = Math.min(cap, heights[ci] + 1.6);
            if (ci > 0 && heights[ci - 1] < cap) heights[ci - 1] = Math.min(cap, heights[ci - 1] + 0.7);
            if (ci < cols - 1 && heights[ci + 1] < cap) heights[ci + 1] = Math.min(cap, heights[ci + 1] + 0.7);
            // 조금씩 다져져 더미가 화면을 덮지 않도록 완만히 감쇠
            if (!reduced && t > 0) {
              const dri = Math.floor(Math.random() * cols);
              if (heights[dri] > 8) heights[dri] -= 0.04 * dt * 60;
            }
            Object.assign(f, makeFlake(false));
            continue;
          }

          const tw = 0.55 + 0.45 * Math.abs(Math.sin(t * 1.7 + f.phase));
          ctx.globalAlpha = 0.85 + 0.15 * tw;
          drawSnowBlock(ctx, f.x, f.y, f.size, WINTER_TONES[f.tone], f.size >= 4);
        }
        ctx.globalAlpha = 1;

        raf = requestAnimationFrame(frame);
      };
      resumeFrame = () => {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      };
      resumeFrame();
      return () => window.removeEventListener('resize', onResize);
    };

    let extraCleanup: (() => void) | undefined;
    if (season === 'spring' || season === 'autumn') setupLeafSeason();
    else if (season === 'summer') setupSummerSeason();
    else extraCleanup = setupWinterSeason();

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running && resumeFrame) {
        running = true;
        resumeFrame();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      emitScatter = null;
      surfaces.length = 0;
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onSurfacePointerDown, true);
      document.removeEventListener('focusin', onSurfaceFocusIn, true);
      window.removeEventListener('scroll', onSurfaceScrollOrResize, true);
      window.removeEventListener('resize', onSurfaceScrollOrResize);
      document.removeEventListener('visibilitychange', onVisibility);
      if (extraCleanup) extraCleanup();
    };
  }, [season]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="season-layer pointer-events-none fixed inset-0 z-[35]"
      data-season={season}
    />
  );
}
