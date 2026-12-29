'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import { PackageAntLogo } from '@/components/PixelSprite';

export default function StartPage() {
  const router = useRouter();
  const { hydrated, currentUser, isLive, state, updateNickname, linkDevice } = useMock();
  const { t } = useI18n();
  const { showToast } = useToast();
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loggedOut, setLoggedOut] = useState(false);

  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryConfirm, setRecoveryConfirm] = useState(false);

  useEffect(() => {
    if (hydrated) setNickname(currentUser.nickname);
  }, [hydrated, currentUser.nickname]);

  useEffect(() => {
    try {
      setLoggedOut(localStorage.getItem('apewars.logged_out') === '1');
    } catch {
      setLoggedOut(false);
    }
  }, []);

  const trimmed = nickname.trim();
  const nameValid = trimmed.length >= 2 && trimmed.length <= 12;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !nameValid) return;
    setError(null);
    setBusy(true);
    try {
      const res = await updateNickname(trimmed);
      if (res.ok) {
        try {
          localStorage.setItem('apewars.had_profile', '1');
          localStorage.removeItem('apewars.logged_out');
        } catch {
          // ignore
        }
        if (res.recoveryCode) {
          const raw = res.recoveryCode;
          setIssuedCode(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
          setConfirmed(false);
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

  const continueAfterRecovery = () => {
    if (!confirmed) return;
    try {
      localStorage.removeItem('apewars.logged_out');
    } catch {
      // ignore
    }
    router.push('/');
  };

  const normalizedRecovery = recoveryCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const recoveryReady = normalizedRecovery.length === 12;

  const doLinkDevice = async () => {
    if (recoveryBusy || !recoveryReady) return;
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const res = await linkDevice(normalizedRecovery);
      if (res.ok) {
        try {
          localStorage.setItem('apewars.had_profile', '1');
          localStorage.removeItem('apewars.logged_out');
        } catch {
          // ignore
        }
        setRecoveryOpen(false);
        setRecoveryConfirm(false);
        showToast(t('start.recoveryDone'));
        router.push('/');
        return;
      }
      if (res.error === 'blocked') setRecoveryError(t('start.recoveryBlocked'));
      else setRecoveryError(t('start.recoveryInvalid'));
    } finally {
      setRecoveryBusy(false);
    }
  };

  const submitRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryReady || recoveryBusy) return;
    setRecoveryError(null);
    if (isLive && state.nicknameSet && !recoveryConfirm) {
      setRecoveryConfirm(true);
      return;
    }
    await doLinkDevice();
  };

  const openRecovery = () => {
    setRecoveryCode('');
    setRecoveryError(null);
    setRecoveryConfirm(false);
    setRecoveryOpen(true);
  };

  const recoveryModal = (
    <Modal
      open={recoveryOpen}
      onClose={() => {
        if (!recoveryBusy) {
          setRecoveryOpen(false);
          setRecoveryConfirm(false);
        }
      }}
      title={t('start.recoveryTitle')}
      footer={
        recoveryConfirm ? (
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              disabled={recoveryBusy}
              onClick={() => setRecoveryConfirm(false)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="pixel-btn"
              disabled={recoveryBusy}
              onClick={() => void doLinkDevice()}
            >
              {t('common.confirm')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              disabled={recoveryBusy}
              onClick={() => setRecoveryOpen(false)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              form="recovery-form"
              className="pixel-btn"
              disabled={recoveryBusy || !recoveryReady}
            >
              {t('start.recoverySubmit')}
            </button>
          </>
        )
      }
    >
      {recoveryConfirm ? (
        <p className="text-sm text-[#5A4A35]">{t('start.recoveryConfirm')}</p>
      ) : (
        <form id="recovery-form" onSubmit={submitRecovery} className="space-y-3">
          <p className="text-sm text-[#5A4A35]">{t('start.recoveryDesc')}</p>
          <input
            className="pixel-input text-center font-display text-lg uppercase tracking-[0.15em]"
            value={recoveryCode}
            maxLength={14}
            onChange={(e) => setRecoveryCode(e.target.value)}
            placeholder={t('start.recoveryPlaceholder')}
            autoFocus
          />
          {recoveryError && (
            <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
              {recoveryError}
            </div>
          )}
        </form>
      )}
    </Modal>
  );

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
                  showToast(t('me.codeCopied'));
                } catch {
                  // ignore
                }
              }}
            >
              📋 {t('me.codeCopy')}
            </button>
          </div>
          <button
            type="button"
            className={`pixel-btn w-full py-2.5 text-base ${
              confirmed ? 'pixel-btn-cream' : ''
            }`}
            onClick={() => {
              setConfirmed(true);
              showToast(t('me.savedToast'));
            }}
          >
            {confirmed ? `✓ ${t('me.savedCheck')}` : `☐ ${t('start.savedCheck')}`}
          </button>
          {!confirmed && (
            <p className="text-xs font-bold text-[#8A3A1F]">{t('start.needSave')}</p>
          )}
          <button
            type="button"
            disabled={!confirmed}
            className="pixel-btn w-full py-3 text-lg"
            onClick={continueAfterRecovery}
          >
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
          <button
            type="button"
            className="pixel-btn pixel-btn-cream w-full py-2 text-sm"
            onClick={openRecovery}
          >
            🔑 {t('start.recoveryEntry')}
          </button>
        </div>
        {recoveryModal}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-3">
      {loggedOut && (
        <div className="border-[3px] border-[#B8860B] bg-[#FFF3C4] px-3 py-2 text-sm font-bold text-[#7A5A18]">
          ⚠ {t('start.loggedOut')}
        </div>
      )}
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
        <button type="submit" disabled={busy || !nameValid} className="pixel-btn w-full py-3 text-lg">
          {t('start.button')}
        </button>
        <p className="text-xs text-[#6B5A42]">
          <Link href="/terms" className="pixel-link">
            {t('start.terms')}
          </Link>
        </p>
      </form>
      {isLive && (
        <button
          type="button"
          className="pixel-btn pixel-btn-cream w-full py-2.5 text-sm"
          onClick={openRecovery}
        >
          🔑 {t('start.recoveryEntry')}
        </button>
      )}
      {recoveryModal}
    </div>
  );
}
