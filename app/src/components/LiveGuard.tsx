'use client';

import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';

/**
 * 실연동 모드에서 프로필(닉네임)이 없는 브라우저가 홈·내 정보·리그 화면에
 * 바로 들어오면 /start로 보낸다(FO-01·FO-04). /start, /terms, /join/[code]는 예외.
 */
export function LiveGuard({ children }: { children: React.ReactNode }) {
  const { hydrated, isLive, state } = useMock();
  const pathname = usePathname() || '/';
  const router = useRouter();
  const publicPath =
    pathname === '/start' || pathname === '/terms' || pathname.startsWith('/join/');
  const needsAuth = isLive && hydrated && !state.nicknameSet && !publicPath;

  useEffect(() => {
    if (needsAuth) router.replace('/start');
  }, [needsAuth, router]);

  if (isLive && hydrated && needsAuth) {
    return (
      <div className="pixel-panel p-8 text-center text-[#6B5A42]">···</div>
    );
  }
  return <>{children}</>;
}
