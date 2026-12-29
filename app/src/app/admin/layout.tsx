'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { PackageAntLogo } from '@/components/PixelSprite';

const NAV = [
  { href: '/admin', label: '대시보드' },
  { href: '/admin/leagues', label: '리그 관리' },
  { href: '/admin/stocks', label: '종목·거래정지' },
  { href: '/admin/cards', label: '카드 확률 설정' },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '';
  const router = useRouter();
  const { adminSession, adminReady, adminLogout } = useMock();
  const isLogin = pathname === '/admin/login';

  useEffect(() => {
    if (!isLogin && adminReady && !adminSession) {
      router.replace('/admin/login');
    }
  }, [isLogin, adminReady, adminSession, router]);

  if (isLogin) {
    return <div className="min-h-screen bg-[#EDE6D3] text-[#2A2318]">{children}</div>;
  }

  if (!adminReady || !adminSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#EDE6D3] font-pixel text-sm text-[#6B5A42]">
        관리자 세션 확인 중...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#EDE6D3] text-[#2A2318]">
      <header className="border-b-[4px] border-[#3A2C18] bg-navy text-cream shadow-[0_4px_0_0_#F5C542]">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <Link href="/admin" className="flex items-center gap-2">
            <PackageAntLogo size={38} />
            <span className="leading-none">
              <span className="block font-display text-lg font-bold text-cream">
                개미대전 운영 관리자
              </span>
              <span className="mt-0.5 block font-pixel text-[10px] text-gold">BACK OFFICE (BO) · 무음</span>
            </span>
          </Link>
          <nav className="flex flex-wrap items-end gap-1.5">
            {NAV.map((n) => {
              const active =
                n.href === '/admin' ? pathname === '/admin' : pathname.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`flex min-h-[44px] items-center border-[3px] border-[#0D1322] px-3 text-sm font-bold ${
                    active
                      ? 'bg-gold text-navy shadow-[inset_0_-4px_0_0_#B8860B]'
                      : 'bg-[#2B3858] text-cream hover:bg-[#3A4A72]'
                  }`}
                >
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="pixel-badge pixel-badge-gold border-2 border-[#3A2C18]">
              운영자: {adminSession.actor}
            </span>
            <Link href="/" className="pixel-btn pixel-btn-cream pixel-btn-sm min-h-[44px]">
              FO로 돌아가기
            </Link>
            <button
              type="button"
              className="pixel-btn pixel-btn-navy pixel-btn-sm min-h-[44px] border-[#3A2C18]"
              onClick={() => {
                adminLogout();
                router.replace('/admin/login');
              }}
            >
              로그아웃
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] space-y-4 px-4 py-5">{children}</main>
      <footer className="pb-6 text-center font-pixel text-[10px] text-[#7A6A52]">
        BO 목업 · 개입 기록은 추가만 되고 수정·삭제하지 않습니다 · 어드민 세션은 게임에 참여할 수 없습니다(D-065·D-087)
      </footer>
    </div>
  );
}
