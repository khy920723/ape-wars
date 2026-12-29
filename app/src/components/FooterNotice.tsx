'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { useMock } from '@/lib/mock/MockProvider';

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

export function FooterNotice() {
  const { t } = useI18n();
  const { isLive } = useMock();
  const pathname = usePathname() || '';

  // BO(/admin*)에서는 비상구 버튼을 숨긴다 — FO 하단 푸터에만 노출
  if (pathname.startsWith('/admin')) return null;

  return (
    <footer className="fixed inset-x-0 bottom-0 z-[45] border-t-[3px] border-gold bg-navy py-2 pl-3 pr-[88px] text-center text-[12px] text-cream shadow-[0_-3px_0_0_#3A2C18] sm:pl-4 sm:pr-24 sm:text-[13px]">
      <span className="font-bold">{t('notice.short')}</span>
      <span className="mx-2 text-gold">✦</span>
      <Link href="/terms" className="text-gold underline decoration-dotted underline-offset-2">
        {t('notice.terms')}
      </Link>
      <span className="mx-2 text-gold/70">·</span>
      <span
        className={`font-pixel text-[10px] ${isLive ? 'text-[#9BE7B0]' : 'text-cream/70'}`}
        title={isLive ? 'Supabase 실연동' : '하드코딩 예시 데이터(D-096 폴백)'}
      >
        {isLive ? t('data.live') : t('data.example')}
      </span>

      <span className="absolute right-2 top-1/2 -translate-y-1/2 sm:right-3">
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
      </span>
    </footer>
  );
}

export default FooterNotice;
