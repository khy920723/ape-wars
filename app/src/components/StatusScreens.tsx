'use client';

import React from 'react';

/**
 * QA 2회차: 도트 상태 화면(로딩·404·에러) 공용 컴포넌트.
 * - 5개 국어 문구는 I18nProvider의 t()를 주입받아 사용한다(global-error는 자체 사전 사용).
 * - 스택 트레이스·오류 메시지·민감 정보는 절대 화면에 노출하지 않는다.
 * - 푸터 미리보기 오버레이에서도 같은 컴포넌트를 재사용한다.
 */

export type StatusT = (key: string) => string;

/* ---------------- 도트 개미 걷기 스프라이트 (32×18, 2프레임) ---------------- */

const ANT_PALETTE: Record<string, string> = {
  d: '#3A2C18',
  b: '#A85B2E',
  h: '#C97B45',
  w: '#FFFFFF',
  c: '#2A2318',
  r: '#F0524D',
  a: '#4E2A14',
};

const ANT_FRAME_A = [
  '...........................a....',
  '.......................a..a.....',
  '......................a..a......',
  '......................a..a......',
  '.......................a.dddd...',
  '........................dbbbbd..',
  '......dddddd...........dbbwwwbd.',
  '....ddbbbbbbdd..ddddd..dbbwwwbd.',
  '....dbhhhhhbbd..dbbbd.dbbbwcwd..',
  '...dbhhhhhbbbbddbbbbbddddddddr..',
  '....dbbbbbbbbbddbbbbd....d......',
  '....ddbbbbbbdd.dddddd...........',
  '......dddddd....d...d...........',
  '........d.......d..d............',
  '.......d.........d.d............',
  '.......d..........d.............',
  '......d.........................',
  '................................',
];

const ANT_FRAME_B = [
  '...........................a....',
  '.......................a..a.....',
  '......................a..a......',
  '......................a..a......',
  '.......................a.dddd...',
  '........................dbbbbd..',
  '......dddddd...........dbbwwwbd.',
  '....ddbbbbbbdd..ddddd..dbbwwwbd.',
  '....dbhhhhhbbd..dbbbd.dbbbwcwd..',
  '...dbhhhhhbbbbddbbbbbddddddddr..',
  '....dbbbbbbbbbddbbbbd....d......',
  '....ddbbbbbbdd.dddddd...........',
  '......dddddd..d.....d...........',
  '........d.....d......d..........',
  '.........d...d.......d..........',
  '.........d............d.........',
  '..........d.....................',
  '................................',
];

function buildSpritePaths(rows: string[]): { color: string; d: string }[] {
  const byColor = new Map<string, string>();
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') {
        x += 1;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w] === ch) w += 1;
      const color = ANT_PALETTE[ch] ?? '#3A2C18';
      byColor.set(color, `${byColor.get(color) ?? ''}M${x} ${y}h${w}v1h-${w}z`);
      x += w;
    }
  });
  return Array.from(byColor.entries()).map(([color, d]) => ({ color, d }));
}

const ANT_PATHS_A = buildSpritePaths(ANT_FRAME_A);
const ANT_PATHS_B = buildSpritePaths(ANT_FRAME_B);

export function PixelAntSprite({
  className = '',
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 18"
      className={`aw-ant-sprite ${className}`}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <g className="aw-ant-frame aw-ant-frame-a">
        {ANT_PATHS_A.map((p) => (
          <path key={p.color} d={p.d} fill={p.color} />
        ))}
      </g>
      <g className="aw-ant-frame aw-ant-frame-b">
        {ANT_PATHS_B.map((p) => (
          <path key={p.color} d={p.d} fill={p.color} />
        ))}
      </g>
    </svg>
  );
}

/* ---------------- 자체 완결 스타일 (global-error에서도 동작) ---------------- */

export const STATUS_CSS = `
.aw-status-wrap {
  position: relative;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px 36px;
  box-sizing: border-box;
  color: #2A2318;
  background-color: #FDF6E3;
  background-image: radial-gradient(rgba(58, 44, 24, 0.08) 1px, transparent 1px),
    radial-gradient(rgba(58, 44, 24, 0.06) 1px, transparent 1px);
  background-size: 16px 16px, 16px 16px;
  background-position: 0 0, 8px 8px;
  font-family: 'Galmuri11', 'Galmuri14', 'DungGeunMo', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif;
  font-weight: 700;
}
.aw-status-wrap *, .aw-overlay * { box-sizing: border-box; }
.aw-status-wrap-embedded {
  min-height: 0;
  padding: 0;
  width: 100%;
  background: transparent;
  background-image: none;
}
.aw-status-panel {
  position: relative;
  width: 100%;
  max-width: 420px;
  background: #FFF9E8;
  color: #2A2318;
  border: 3px solid #3A2C18;
  border-radius: 2px;
  box-shadow: inset 0 0 0 2px #F5C542, 6px 6px 0 0 rgba(58, 44, 24, 0.35);
  padding: 26px 20px 22px;
  text-align: center;
  animation: awPop 220ms steps(4, end) both;
}
.aw-status-wrap-embedded .aw-status-panel { max-width: 400px; margin: 0 auto; }
.aw-status-code {
  font-family: 'Galmuri11', 'Galmuri14', monospace;
  font-size: 54px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: 3px;
  color: #1B243B;
  text-shadow: 3px 3px 0 #F5C542;
  margin-bottom: 6px;
}
.aw-status-title {
  margin: 4px 0 8px;
  font-family: 'Galmuri11', 'Galmuri14', monospace;
  font-size: 19px;
  line-height: 1.35;
  font-weight: 700;
  color: #1B243B;
  word-break: keep-all;
}
.aw-status-desc {
  margin: 0 auto 18px;
  max-width: 320px;
  font-size: 13px;
  line-height: 1.6;
  color: #5A4A35;
  word-break: keep-all;
}
.aw-loading-text {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: #1B243B;
}
.aw-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
.aw-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 120px;
  padding: 8px 16px;
  border: 3px solid #3A2C18;
  border-radius: 2px;
  font-family: inherit;
  font-weight: 700;
  font-size: 14px;
  line-height: 1.2;
  cursor: pointer;
  text-decoration: none;
  transition: transform 90ms steps(2, end), filter 90ms linear;
}
.aw-btn-gold {
  background: #F5C542;
  color: #1B243B;
  box-shadow: inset 0 -4px 0 0 #B8860B, 0 3px 0 0 #3A2C18;
}
.aw-btn-gold:hover { filter: brightness(1.06); transform: translateY(-1px); }
.aw-btn-gold:active { transform: translateY(2px); box-shadow: inset 0 -2px 0 0 #B8860B, 0 1px 0 0 #3A2C18; }
.aw-btn-navy {
  background: #1B243B;
  color: #FDF6E3;
  box-shadow: inset 0 -4px 0 0 #0D1322, 0 3px 0 0 #3A2C18;
}
.aw-btn-navy:hover { filter: brightness(1.12); transform: translateY(-1px); }
.aw-btn-navy:active { transform: translateY(2px); box-shadow: inset 0 -2px 0 0 #0D1322, 0 1px 0 0 #3A2C18; }
.aw-btn:focus-visible { outline: 3px solid #F5C542; outline-offset: 2px; }
.aw-close {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 2px solid #3A2C18;
  background: #FFF9E8;
  color: #1B243B;
  font-family: 'Galmuri11', 'Galmuri14', monospace;
  font-size: 16px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 2px 0 0 #3A2C18;
}
.aw-close:hover { background: #F5C542; }
.aw-close:active { transform: translateY(2px); box-shadow: none; }
.aw-ant-sprite { display: block; image-rendering: pixelated; }
.aw-ant-frame { animation-duration: 0.34s; animation-iteration-count: infinite; animation-timing-function: steps(1, end); }
.aw-ant-frame-a { animation-name: awFrameA; }
.aw-ant-frame-b { animation-name: awFrameB; opacity: 0; }
.aw-ant-track {
  position: relative;
  height: 64px;
  width: 100%;
  max-width: 300px;
  margin: 4px auto 12px;
  overflow: hidden;
  border-bottom: 3px solid #E2D2AF;
}
.aw-ant-track::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -3px;
  height: 3px;
  background: repeating-linear-gradient(90deg, #D9C79A 0 8px, transparent 8px 16px);
}
.aw-ant-walker {
  position: absolute;
  bottom: 2px;
  left: -100px;
  height: 50px;
  width: auto;
  animation: awMarch 2.6s steps(26, end) infinite;
}
.aw-ant-walker-2 { height: 32px; animation-duration: 3.1s; animation-delay: -1.35s; opacity: 0.9; }
.aw-ant-lost { position: relative; display: inline-block; margin: 0 auto 6px; }
.aw-ant-lost .aw-ant-sprite { height: 74px; width: auto; animation: awAntBob 1.5s steps(2, end) infinite; }
.aw-bubble {
  position: absolute;
  top: -12px;
  right: -20px;
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #F5C542;
  border: 2px solid #3A2C18;
  color: #1B243B;
  font-family: 'Galmuri11', 'Galmuri14', monospace;
  font-weight: 700;
  font-size: 15px;
  line-height: 1;
  box-shadow: 0 2px 0 0 #3A2C18;
  animation: awBubble 1.5s steps(2, end) infinite;
}
.aw-error-badge {
  width: 54px;
  height: 54px;
  margin: 0 auto 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #E53935;
  border: 3px solid #3A2C18;
  box-shadow: inset 0 0 0 2px #FFF9E8, 0 3px 0 0 #3A2C18;
  font-family: 'Galmuri11', 'Galmuri14', monospace;
  font-size: 30px;
  font-weight: 700;
  color: #FFF9E8;
  line-height: 1;
}
.aw-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(13, 19, 34, 0.74);
  animation: awFadeIn 140ms steps(3, end) both;
  overflow-y: auto;
}
.aw-overlay-inner { width: 100%; max-width: 420px; }
.aw-overlay .aw-status-panel { max-width: 400px; margin: 0 auto; }
@keyframes awFrameA { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
@keyframes awFrameB { 0%, 49% { opacity: 0; } 50%, 100% { opacity: 1; } }
@keyframes awMarch { from { left: -100px; } to { left: 100%; } }
@keyframes awAntBob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
@keyframes awBubble { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-2px) rotate(4deg); } }
@keyframes awPop { 0% { opacity: 0; transform: translateY(6px) scale(0.985); } 100% { opacity: 1; transform: none; } }
@keyframes awFadeIn { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .aw-status-panel, .aw-overlay, .aw-ant-walker, .aw-ant-frame,
  .aw-ant-lost .aw-ant-sprite, .aw-bubble { animation: none !important; }
  .aw-ant-frame-a { opacity: 1 !important; }
  .aw-ant-frame-b { opacity: 0 !important; }
  .aw-ant-walker { left: 50%; transform: translateX(-50%); }
  .aw-ant-walker-2 { display: none; }
}
`;

export function StatusStyle() {
  return <style dangerouslySetInnerHTML={{ __html: STATUS_CSS }} />;
}

/* ---------------- 상태 화면 3종 ---------------- */

export function LoadingScreen({
  t,
  onClose,
  embedded = false,
}: {
  t: StatusT;
  onClose?: () => void;
  embedded?: boolean;
}) {
  return (
    <div className={`aw-status-wrap${embedded ? ' aw-status-wrap-embedded' : ''}`}>
      <StatusStyle />
      <div className="aw-status-panel" role="status" aria-live="polite">
        {onClose && (
          <button type="button" className="aw-close" onClick={onClose} aria-label={t('common.close')}>
            ×
          </button>
        )}
        <div className="aw-ant-track" aria-hidden="true">
          <PixelAntSprite className="aw-ant-walker" />
          <PixelAntSprite className="aw-ant-walker aw-ant-walker-2" />
        </div>
        <p className="aw-loading-text">{t('status.loading')}</p>
      </div>
    </div>
  );
}

export function NotFoundScreen({ t }: { t: StatusT }) {
  return (
    <div className="aw-status-wrap">
      <StatusStyle />
      <div className="aw-status-panel" role="main">
        <div className="aw-status-code">404</div>
        <div className="aw-ant-lost" aria-hidden="true">
          <span className="aw-bubble">?</span>
          <PixelAntSprite />
        </div>
        <h1 className="aw-status-title">{t('status.notFound.title')}</h1>
        <p className="aw-status-desc">{t('status.notFound.desc')}</p>
        <div className="aw-actions">
          <a href="/" className="aw-btn aw-btn-gold">
            {t('status.home')}
          </a>
        </div>
      </div>
    </div>
  );
}

export function ErrorScreen({
  t,
  onRetry,
  onClose,
  embedded = false,
}: {
  t: StatusT;
  onRetry: () => void;
  onClose?: () => void;
  embedded?: boolean;
}) {
  return (
    <div className={`aw-status-wrap${embedded ? ' aw-status-wrap-embedded' : ''}`}>
      <StatusStyle />
      <div className="aw-status-panel" role="alert">
        {onClose && (
          <button type="button" className="aw-close" onClick={onClose} aria-label={t('common.close')}>
            ×
          </button>
        )}
        <div className="aw-error-badge" aria-hidden="true">
          !
        </div>
        <div className="aw-ant-lost" aria-hidden="true">
          <PixelAntSprite />
        </div>
        <h1 className="aw-status-title">{t('status.error.title')}</h1>
        <p className="aw-status-desc">{t('status.error.desc')}</p>
        <div className="aw-actions">
          <button type="button" className="aw-btn aw-btn-gold" onClick={onRetry}>
            {t('status.retry')}
          </button>
          <a href="/" className="aw-btn aw-btn-navy">
            {t('status.home')}
          </a>
        </div>
      </div>
    </div>
  );
}
