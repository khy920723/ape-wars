'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { PackageAntLogo } from '@/components/PixelSprite';

export default function AdminLoginPage() {
  const router = useRouter();
  const { adminSession, adminReady, adminLogin, isLive } = useMock();
  const [password, setPassword] = useState('');
  const [actor, setActor] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (adminReady && adminSession) router.replace('/admin');
  }, [adminReady, adminSession, router]);

  // D-115: 30분 만료(401)로 이 화면에 오면 한 번만 재로그인 안내를 보여 준다
  useEffect(() => {
    try {
      if (sessionStorage.getItem('apewars.admin_expired') === '1') {
        sessionStorage.removeItem('apewars.admin_expired');
        setNotice('세션이 만료되었어요. 다시 로그인해 주세요.');
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!blockedUntil) return undefined;
    const t = setInterval(() => setNowTick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, [blockedUntil]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await adminLogin(password, actor);
      if (res.ok) {
        router.replace('/admin');
        return;
      }
      if (res.error === 'blocked') {
        setBlockedUntil(res.blockedUntil ?? Date.now() + 15 * 60 * 1000);
        setError('잠시 후 다시 시도하세요. 15분 동안 로그인이 막혔어요.');
      } else if (res.error === 'not_configured') {
        setError(res.message ?? '관리자 로그인 설정이 아직 완료되지 않았어요.');
      } else {
        setRemaining(res.remaining ?? null);
        setError('비밀번호가 맞지 않아요.');
      }
    } finally {
      setBusy(false);
    }
  };

  const minutesLeft =
    blockedUntil && blockedUntil > Date.now()
      ? Math.ceil((blockedUntil - Date.now()) / 60000)
      : 0;
  void nowTick;

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="pixel-panel px-pop w-full max-w-md space-y-4 p-5 sm:p-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <PackageAntLogo size={70} />
          <h1 className="font-display text-xl font-bold text-navy">개미대전 운영 관리자 로그인</h1>
          <p className="font-pixel text-[11px] text-[#6B5A42]">
            BACK OFFICE (BO) · {isLive ? '실연동' : '목업'}
          </p>
        </div>

        <div>
          <label className="mb-1 block font-bold text-navy" htmlFor="admin-password">
            비밀번호
          </label>
          <input
            id="admin-password"
            type="password"
            className="pixel-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            placeholder="공유 비밀번호"
          />
        </div>
        <div>
          <label className="mb-1 block font-bold text-navy" htmlFor="admin-actor">
            운영자 이름 <span className="text-xs font-normal text-[#6B5A42]">(비우면 admin)</span>
          </label>
          <input
            id="admin-actor"
            className="pixel-input"
            value={actor}
            onChange={(e) => setActor(e.target.value)}
            placeholder="예: admin"
          />
        </div>

        {notice && (
          <div
            role="status"
            className="border-2 border-[#B99A5B] bg-[#FDF1D7] px-3 py-2 text-sm font-bold text-navy"
          >
            {notice}
          </div>
        )}

        {error && (
          <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
            {error}
            {remaining != null && (
              <span className="ml-1 font-normal">(남은 시도 {remaining}회)</span>
            )}
            {minutesLeft > 0 && <span className="ml-1 font-normal">· 약 {minutesLeft}분 남음</span>}
          </div>
        )}

        <button type="submit" disabled={busy} className="pixel-btn w-full py-3 text-lg">
          로그인
        </button>

        <div className="border-2 border-[#B99A5B] bg-[#FDF1D7] p-3 font-pixel text-[11px] leading-relaxed text-[#5A4A35]">
          {!isLive && (
            <div>
              · 목업 비밀번호: <b className="text-navy">admin</b>
            </div>
          )}
          {isLive && (
            <div>
              · 실연동 서버의 관리자 비밀번호 설정값으로 로그인해요.
            </div>
          )}
          <div>· 로그인 후 30분이 지나면 자동으로 로그아웃됩니다(D-062·D-115).</div>
          <div>· 5회 연속 실패하면 15분 동안 막힙니다(S6).</div>
          <div>· 어드민 세션은 게임에 참여할 수 없습니다(D-065·D-087).</div>
        </div>

        <div className="text-center">
          <Link href="/" className="pixel-link font-pixel text-[11px]">
            ← FO(개미대전)로 돌아가기
          </Link>
        </div>
      </form>
    </div>
  );
}
