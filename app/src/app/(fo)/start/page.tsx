'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { PackageAntLogo } from '@/components/PixelSprite';

export default function StartPage() {
  const router = useRouter();
  const { hydrated, currentUser, isLive, state, updateNickname } = useMock();
  const { t } = useI18n();
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (hydrated) setNickname(currentUser.nickname);
  }, [hydrated, currentUser.nickname]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await updateNickname(nickname);
      if (res.ok) {
        if (res.recoveryCode) {
          const raw = res.recoveryCode;
          setIssuedCode(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
        } else {
          router.push('/');
        }
      } else {
        setError(t('start.error'));
      }
    } finally {
      setBusy(false);
    }
  };

  if (issuedCode) {
    return (
      <div className="mx-auto max-w-md">
        <div className="pixel-panel space-y-4 p-5 text-center">
          <div className="flex justify-center">
            <PackageAntLogo size={70} />
          </div>
          <div className="font-pixel text-[11px] text-[#B8860B]">{t('me.recovery')}</div>
          <div className="border-[3px] border-[#3A2C18] bg-navy p-4 text-center text-cream shadow-[4px_4px_0_0_rgba(58,44,24,0.35)]">
            <div className="font-pixel text-[11px] text-gold">{t('me.codeOnce')}</div>
            <div className="mt-2 select-all font-display text-2xl font-bold tracking-[0.12em] text-cream">
              {issuedCode}
            </div>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream pixel-btn-sm mt-3"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(issuedCode);
                } catch {
                  // ignore
                }
              }}
            >
              📋 {t('me.codeCopy')}
            </button>
          </div>
          <button type="button" className="pixel-btn w-full py-3 text-lg" onClick={() => router.push('/')}>
            {t('start.button')}
          </button>
        </div>
      </div>
    );
  }

  if (isLive && state.nicknameSet) {
    return (
      <div className="mx-auto max-w-md">
        <div className="pixel-panel space-y-4 p-5 text-center">
          <div className="flex justify-center">
            <PackageAntLogo size={86} />
          </div>
          <h1 className="font-display text-2xl font-bold text-navy">{currentUser.nickname}</h1>
          <button type="button" className="pixel-btn w-full py-3 text-lg" onClick={() => router.push('/')}>
            {t('start.button')} →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <form onSubmit={submit} className="pixel-panel space-y-4 p-5 text-center">
        <div className="flex justify-center">
          <PackageAntLogo size={86} />
        </div>
        <h1 className="font-display text-2xl font-bold text-navy">{t('start.title')}</h1>
        <p className="text-sm text-[#5A4A35]">{t('start.desc')}</p>
        <input
          className="pixel-input text-center text-lg"
          value={nickname}
          maxLength={12}
          onChange={(e) => setNickname(e.target.value)}
          placeholder={t('start.placeholder')}
          aria-label={t('me.nickname')}
        />
        {error && <div className="text-sm font-bold text-up">{error}</div>}
        <button type="submit" disabled={busy} className="pixel-btn w-full py-3 text-lg">
          {t('start.button')}
        </button>
        <p className="text-xs text-[#6B5A42]">
          <Link href="/terms" className="pixel-link">
            {t('start.terms')}
          </Link>
        </p>
      </form>
    </div>
  );
}
