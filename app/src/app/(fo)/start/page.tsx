'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { PackageAntLogo } from '@/components/PixelSprite';

export default function StartPage() {
  const router = useRouter();
  const { hydrated, currentUser, updateNickname } = useMock();
  const { t } = useI18n();
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated) setNickname(currentUser.nickname);
  }, [hydrated, currentUser.nickname]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = updateNickname(nickname);
    if (res.ok) {
      router.push('/');
    } else {
      setError(t('start.error'));
    }
  };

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
        <button type="submit" className="pixel-btn w-full py-3 text-lg">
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
