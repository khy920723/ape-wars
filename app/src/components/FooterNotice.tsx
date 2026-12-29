'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { useMock } from '@/lib/mock/MockProvider';
import { PixelSprite } from '@/components/PixelSprite';
import { ErrorScreen, LoadingScreen } from '@/components/StatusScreens';

/* D-099: 20×16 도트 비상구(EXIT) 픽셀 아이콘 — 초록 판 + 달리는 사람 + 열린 문 */
const EXIT_PALETTE: Record<string, string> = {
  o: '#072b16',
  g: '#1fa957',
  w: '#fffbe8',
  y: '#ffe066',
};

const EXIT_PIXELS = [
  'oooooooooooooooooooo',
  'oggggggggggggggggggo',
  'ogggggggggggoooooooo',
  'ogggggwwggggowwwwwoo',
  'ogggggwwggggowwwwwoo',
  'ogggwwwwwwggowwwwwoo',
  'ogggggwwgwwgowwwwwoo',
  'oggggwwgggggowwwwwoo',
  'oggggwwgggggowwwywoo',
  'oggwwggwwgggowwwwwoo',
  'ogwwggggwwggowwwwwoo',
  'owwggggggwwgowwwwwoo',
  'owwwgggggwwwowwwwwoo',
  'ogggggggggggowwwwwoo',
  'ogggggggggggowwwwwoo',
  'oooooooooooooooooooo',
];

function buildExitPath(rows: string[], ch: string): string {
  let d = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] === ch) {
        let w = 1;
        while (x + w < row.length && row[x + w] === ch) w += 1;
        d += `M${x} ${y}h${w}v1h-${w}z`;
        x += w;
      } else {
        x += 1;
      }
    }
  });
  return d;
}

const EXIT_PATHS: { color: string; d: string }[] = ['o', 'g', 'w', 'y'].map((ch) => ({
  color: EXIT_PALETTE[ch],
  d: buildExitPath(EXIT_PIXELS, ch),
}));

/* 푸터 미리보기 버튼용 작은 도트 아이콘 */
const PREVIEW_ICON_PALETTE: Record<string, string> = {
  y: '#F5C542',
  w: '#FFF9E8',
  r: '#E53935',
};

const LOADING_ICON_ROWS = [
  '.yyyyy.',
  '.ywwwy.',
  '..ywy..',
  '...y...',
  '..ywy..',
  '.ywwwy.',
  '.yyyyy.',
];

const ERROR_ICON_ROWS = [
  '.rrrrr.',
  '.rwwwr.',
  '.rwwwr.',
  '.rwwwr.',
  '.rwwwr.',
  '.rrwrr.',
  '.rwwwr.',
  '.rrrrr.',
];

export function FooterNotice() {
  const { t } = useI18n();
  const { isLive } = useMock();
  const pathname = usePathname() || '';
  const [preview, setPreview] = useState<'loading' | 'error' | null>(null);

  // 로딩 미리보기는 2초 뒤 자동으로 닫힌다(닫기 버튼·배경 클릭으로 즉시 해제 가능).
  useEffect(() => {
    if (preview !== 'loading') return undefined;
    const timer = window.setTimeout(() => setPreview(null), 2000);
    return () => window.clearTimeout(timer);
  }, [preview]);

  // BO(/admin*)에서는 푸터 버튼·미리보기를 숨긴다 — FO 하단 푸터에만 노출
  if (pathname.startsWith('/admin')) return null;

  const previewBtnClass =
    'inline-flex min-h-[30px] items-center gap-1 border-2 border-[#0d1322] bg-[#2b3858] px-1.5 py-0.5 font-pixel text-[10px] font-bold leading-none text-cream shadow-[0_2px_0_0_#0d1322] transition-transform duration-100 hover:-translate-y-[2px] hover:bg-[#3a4a72] hover:text-gold active:translate-y-0 active:shadow-none';

  return (
    <>
      <footer className="fixed inset-x-0 bottom-0 z-[45] border-t-[3px] border-gold bg-navy px-2 py-1.5 text-center text-[11px] text-cream shadow-[0_-3px_0_0_#3A2C18] sm:px-3 sm:text-[13px]">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:flex-nowrap">
          {/* 좌측 하단: 도트 비상구 EXIT 버튼 (/admin/login) */}
          <div className="flex shrink-0 items-center">
            <Link
              href="/admin/login"
              aria-label={t('footer.adminExit')}
              title={t('footer.adminExit')}
              className="group inline-flex items-center gap-1 rounded-[2px] border-2 border-[#072b16] bg-[#0e4a2a] px-1.5 py-1 shadow-[inset_0_0_0_1px_#3fd47a,0_2px_0_0_#05190d] transition-transform duration-100 hover:-translate-y-[3px] hover:brightness-110 active:translate-y-0"
            >
              <svg
                viewBox="0 0 20 16"
                className="h-[20px] w-auto pixelated sm:h-[22px]"
                shapeRendering="crispEdges"
                aria-hidden="true"
                focusable="false"
              >
                {EXIT_PATHS.map((p) => (
                  <path key={p.color} d={p.d} fill={p.color} />
                ))}
              </svg>
              <span className="font-pixel text-[10px] font-bold leading-none tracking-[0.1em] text-[#d9ffe6] sm:text-[11px]">
                EXIT
              </span>
              <span
                className="exit-sparkle font-pixel text-[9px] leading-none text-[#ffe066]"
                aria-hidden="true"
              >
                ✦
              </span>
            </Link>
          </div>

          {/* 고지 문구: 모바일에서는 아래 줄 전체 폭, 데스크톱에서는 가운데 */}
          <div className="order-3 w-full min-w-0 flex-1 break-keep text-center leading-snug sm:order-2 sm:w-auto">
            <span className="font-bold">{t('notice.short')}</span>
            <span className="mx-1.5 text-gold">✦</span>
            <Link
              href="/terms"
              className="text-gold underline decoration-dotted underline-offset-2"
            >
              {t('notice.terms')}
            </Link>
            <span className="mx-1.5 text-gold/70">·</span>
            <span
              className={`font-pixel text-[10px] ${isLive ? 'text-[#9BE7B0]' : 'text-cream/70'}`}
              title={isLive ? 'Supabase 실연동' : '하드코딩 예시 데이터(D-096 폴백)'}
            >
              {isLive ? t('data.live') : t('data.example')}
            </span>
          </div>

          {/* 우측 하단: 작은 도트 미리보기 버튼 2개 (로딩 · 에러) */}
          <div className="order-2 flex shrink-0 items-center gap-1 sm:order-3">
            <button
              type="button"
              className={previewBtnClass}
              onClick={() => setPreview('loading')}
              aria-label={t('footer.previewLoading')}
              title={t('footer.previewLoading')}
            >
              <PixelSprite
                rows={LOADING_ICON_ROWS}
                palette={PREVIEW_ICON_PALETTE}
                size={11}
                className="pixelated"
              />
              <span>{t('footer.previewLoading')}</span>
            </button>
            <button
              type="button"
              className={previewBtnClass}
              onClick={() => setPreview('error')}
              aria-label={t('footer.previewError')}
              title={t('footer.previewError')}
            >
              <PixelSprite
                rows={ERROR_ICON_ROWS}
                palette={PREVIEW_ICON_PALETTE}
                size={11}
                className="pixelated"
              />
              <span>{t('footer.previewError')}</span>
            </button>
          </div>
        </div>
      </footer>

      {preview && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="aw-overlay"
              role="dialog"
              aria-modal="true"
              aria-label={
                preview === 'loading' ? t('footer.previewLoading') : t('footer.previewError')
              }
              onClick={() => setPreview(null)}
            >
              <div className="aw-overlay-inner" onClick={(e) => e.stopPropagation()}>
                {preview === 'loading' ? (
                  <LoadingScreen t={t} embedded onClose={() => setPreview(null)} />
                ) : (
                  <ErrorScreen
                    t={t}
                    embedded
                    onRetry={() => setPreview(null)}
                    onClose={() => setPreview(null)}
                  />
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export default FooterNotice;
