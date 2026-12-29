'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n, LANGS } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import { PackageAntLogo, UserAvatar } from '@/components/PixelSprite';
import {
  AVATAR_KEYS,
  normalizeAvatarKey,
  type AvatarKey,
  type Lang,
} from '@/lib/mock/data';

function generateRecoveryCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';
  const chars: string[] = [];
  for (let i = 0; i < 12; i++) {
    chars.push(alphabet[Math.floor(Math.random() * alphabet.length)]);
  }
  const raw = chars.join('');
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export default function MePage() {
  const {
    hydrated,
    currentUser,
    state,
    updateNickname,
    updateAvatar,
    switchUser,
    isLive,
    reissueRecoveryCode,
  } = useMock();
  const { t, lang, setLang } = useI18n();
  const { showToast } = useToast();

  const [code, setCode] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [reissueOpen, setReissueOpen] = useState(false);
  const [nickname, setNickname] = useState(currentUser.nickname);
  const [nickError, setNickError] = useState<string | null>(null);
  const [avatarChoice, setAvatarChoice] = useState<AvatarKey>(
    normalizeAvatarKey(currentUser.avatarKey),
  );
  const [savingAvatar, setSavingAvatar] = useState(false);

  React.useEffect(() => {
    setNickname(currentUser.nickname);
  }, [currentUser.id, currentUser.nickname]);

  React.useEffect(() => {
    setAvatarChoice(normalizeAvatarKey(currentUser.avatarKey));
  }, [currentUser.id, currentUser.avatarKey]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center text-[#6B5A42]">···</div>;
  }

  const issueCode = async () => {
    if (isLive) {
      const res = await reissueRecoveryCode();
      if (res.ok && res.code) {
        const raw = res.code;
        setCode(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
        setConfirmed(false);
        setReissueOpen(false);
        showToast(t('me.codeOnce'));
      } else {
        showToast(t('trade.err.generic'));
      }
      return;
    }
    const next = generateRecoveryCode();
    setCode(next);
    setConfirmed(false);
    setReissueOpen(false);
    showToast(t('me.codeOnce'));
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(t('me.codeCopied'));
    } catch {
      showToast(t('league.copyFail'));
    }
  };

  const confirmSaved = () => {
    setConfirmed(true);
    showToast(t('me.savedToast'));
  };

  const saveNickname = async () => {
    setNickError(null);
    const res = await updateNickname(nickname);
    if (res.ok) showToast(t('lobby.nicknameSaved'));
    else setNickError(t('lobby.nicknameError'));
  };

  const saveAvatar = async () => {
    if (savingAvatar) return;
    setSavingAvatar(true);
    try {
      const res = await updateAvatar(avatarChoice);
      if (res.ok) showToast(t('me.avatarSaved'));
      else showToast(t('me.avatarError'));
    } finally {
      setSavingAvatar(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">👤 {t('me.title')}</h1>
        <Link href="/" className="pixel-btn pixel-btn-cream pixel-btn-sm">
          ← {t('common.backLobby')}
        </Link>
      </div>

      {/* Profile */}
      <section className="pixel-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="border-[3px] border-[#3A2C18] bg-[#FDF1D7] p-2">
            <UserAvatar avatarKey={currentUser.avatarKey} size={58} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-pixel text-[11px] text-[#6B5A42]">{t('me.nickname')}</div>
            <div className="font-display text-2xl font-bold text-navy">{currentUser.nickname}</div>
          </div>
          <PackageAntLogo size={46} />
        </div>

        {(!isLive || !state.nicknameSet) && (
          <>
            <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto]">
              <input
                className="pixel-input"
                value={nickname}
                maxLength={12}
                onChange={(e) => setNickname(e.target.value)}
                aria-label={t('me.nickname')}
              />
              <button type="button" className="pixel-btn" onClick={saveNickname}>
                {t('lobby.nicknameSave')}
              </button>
            </div>
            {nickError && <div className="mt-1 text-xs font-bold text-up">{nickError}</div>}
            <div className="mt-2 text-xs text-[#6B5A42]">{t('lobby.nicknameDesc')}</div>
          </>
        )}

        {!isLive && (
          <div className="mt-4">
            <label className="mb-1 block font-pixel text-[11px] text-[#6B5A42]" htmlFor="me-mock-user">
              {t('me.mockUser')} ({t('user.switchLabel')})
            </label>
            <select
              id="me-mock-user"
              className="pixel-input pixel-select"
              value={currentUser.id}
              onChange={(e) => switchUser(e.target.value)}
            >
              {state.users
                .filter((u) => !u.isBot)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nickname}
                  </option>
                ))}
            </select>
          </div>
        )}
      </section>

      {/* D-107: 캐릭터 선택 (6종) */}
      <section className="pixel-panel p-4 sm:p-5">
        <div className="mb-1 font-display font-bold text-navy">🎭 {t('me.avatarTitle')}</div>
        <p className="text-sm text-[#5A4A35]">{t('me.avatarDesc')}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6" role="radiogroup" aria-label={t('me.avatarTitle')}>
          {AVATAR_KEYS.map((key) => {
            const selected = avatarChoice === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setAvatarChoice(key)}
                className={`flex min-h-[88px] flex-col items-center justify-center gap-1 border-[3px] px-1 py-2 transition-transform ${
                  selected
                    ? 'border-gold bg-[#FFF3C4] shadow-[0_0_0_3px_#1B243B] -translate-y-0.5'
                    : 'border-[#3A2C18] bg-[#FFFDF5] shadow-[0_3px_0_0_#B99A5B] hover:-translate-y-0.5'
                }`}
              >
                <UserAvatar avatarKey={key} size={44} />
                <span className="font-pixel text-[10px] font-bold leading-tight text-navy">
                  {t(`avatar.${key}`)}
                </span>
                {selected && (
                  <span className="font-pixel text-[9px] text-[#8A6A1F]">✓</span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="pixel-btn mt-3 w-full"
          disabled={savingAvatar || avatarChoice === normalizeAvatarKey(currentUser.avatarKey)}
          onClick={() => void saveAvatar()}
        >
          {savingAvatar ? '···' : `💾 ${t('common.save')}`}
        </button>
      </section>

      {/* Language */}
      <section className="pixel-panel p-4 sm:p-5">
        <div className="mb-2 font-display font-bold text-navy">🌐 {t('me.language')}</div>
        <div className="flex flex-wrap gap-2">
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLang(l.code as Lang)}
              className={`min-h-[44px] border-[3px] border-[#3A2C18] px-4 font-bold ${
                lang === l.code
                  ? 'bg-gold text-navy shadow-[0_4px_0_0_#8A6A1F]'
                  : 'bg-[#FDF1D7] text-[#5A4A35] shadow-[0_3px_0_0_#B99A5B]'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </section>

      {/* Recovery code */}
      <section className="pixel-panel p-4 sm:p-5">
        <div className="mb-1 font-display font-bold text-navy">🔑 {t('me.recovery')}</div>
        <p className="text-sm text-[#5A4A35]">{t('me.recoveryDesc')}</p>

        <div className="mt-3 border-2 border-[#B8860B] bg-[#FFF3C4] p-2.5 text-xs text-[#5A4A35]">
          <div>• {t('me.deviceNote')}</div>
          <div>• {t('me.failNote')}</div>
          {!isLive && <div>• {t('me.mockNote')}</div>}
        </div>

        {code && !confirmed && (
          <div className="mt-3 border-[3px] border-[#3A2C18] bg-navy p-4 text-center text-cream shadow-[4px_4px_0_0_rgba(58,44,24,0.35)]">
            <div className="font-pixel text-[11px] text-gold">{t('me.codeOnce')}</div>
            <div className="mt-2 select-all font-display text-2xl font-bold tracking-[0.12em] text-cream sm:text-3xl">
              {code}
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button type="button" className="pixel-btn pixel-btn-cream pixel-btn-sm" onClick={copyCode}>
                📋 {t('me.codeCopy')}
              </button>
              <button type="button" className="pixel-btn pixel-btn-sm" onClick={confirmSaved}>
                ✓ {t('me.savedCheck')}
              </button>
            </div>
          </div>
        )}

        {confirmed && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-2 border-[#2E7D32] bg-[#E8F5E9] px-3 py-2 font-bold text-[#1B5E20]">
            ✓ {t('me.claimed')}
            <button
              type="button"
              className="pixel-btn pixel-btn-cream pixel-btn-sm ml-auto"
              onClick={() => setReissueOpen(true)}
            >
              {t('me.reissueAgain')}
            </button>
          </div>
        )}

        {(!code || confirmed) && !confirmed && (
          <button type="button" className="pixel-btn mt-3 w-full" onClick={issueCode}>
            {t('me.issue')}
          </button>
        )}

        {code && !confirmed && (
          <button
            type="button"
            className="pixel-btn pixel-btn-cream mt-3 w-full"
            onClick={() => setReissueOpen(true)}
          >
            ↻ {t('me.reissue')}
          </button>
        )}
      </section>

      <Modal
        open={reissueOpen}
        onClose={() => setReissueOpen(false)}
        title={t('me.reissue')}
        footer={
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              onClick={() => setReissueOpen(false)}
            >
              {t('common.cancel')}
            </button>
            <button type="button" className="pixel-btn pixel-btn-red" onClick={issueCode}>
              {t('common.confirm')}
            </button>
          </>
        }
      >
        <p className="text-sm text-[#5A4A35]">{t('me.reissueConfirm')}</p>
      </Modal>
    </div>
  );
}
