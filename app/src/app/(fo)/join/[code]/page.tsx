'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import { AntAvatar, PackageAntLogo } from '@/components/PixelSprite';

export default function JoinPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const rawCode = typeof params?.code === 'string' ? params.code : '';
  const code = decodeURIComponent(rawCode).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  const {
    state,
    hydrated,
    currentUser,
    getLeague,
    getTheme,
    getMembers,
    getMember,
    updateNickname,
    joinLeague,
  } = useMock();
  const { t, formatWon } = useI18n();
  const { showToast } = useToast();

  const [nickname, setNickname] = useState('');
  const [nickError, setNickError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const league = state.leagues.find(
    (l) => l.inviteCode.toUpperCase() === code && !state.deletedLeagueIds.includes(l.id),
  );

  useEffect(() => {
    setNickname('');
    setNickError(null);
    setJoinError(null);
  }, [code]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center text-[#6B5A42]">···</div>;
  }

  if (!league) {
    return (
      <div className="pixel-panel mx-auto max-w-lg space-y-3 p-8 text-center">
        <div className="flex justify-center">
          <PackageAntLogo size={64} />
        </div>
        <h1 className="font-display text-xl font-bold text-navy">{t('join.notFound')}</h1>
        <p className="font-pixel text-[11px] text-[#6B5A42]">
          {t('join.inviteCode')}: {code || '—'}
        </p>
        <Link href="/" className="pixel-btn pixel-btn-cream">
          {t('join.backLobby')}
        </Link>
      </div>
    );
  }

  const theme = getTheme(league.themeId);
  const members = getMembers(league.id);
  const isMember = !!getMember(league.id);
  const isScheduled = league.status === 'scheduled';
  const isFull = members.length >= 6;
  const needNickname = !state.nicknameSet;
  const period =
    league.leagueType === 'time_machine'
      ? t('lobby.tmPeriod', {
          start: league.tmStartDate ?? '',
          days: league.tmTradingDays ?? 0,
          min: league.tmDayMinutes ?? 0,
        })
      : `${league.startDate ?? ''} ~ ${league.endDate ?? ''}`;

  const finishJoin = () => {
    const res = joinLeague(code);
    if (res.ok && res.leagueId) {
      showToast(t('join.joined'));
      router.push(`/leagues/${res.leagueId}`);
      return;
    }
    if (res.error === 'already' && res.leagueId) {
      showToast(t('join.already'));
      router.push(`/leagues/${res.leagueId}`);
      return;
    }
    if (res.error === 'started') setJoinError(t('join.started'));
    else if (res.error === 'full') setJoinError(t('join.full'));
    else if (res.error === 'not_found') setJoinError(t('join.notFound'));
    else setJoinError(t('trade.err.generic'));
  };

  const submitNickname = (e: React.FormEvent) => {
    e.preventDefault();
    setNickError(null);
    const name = nickname.trim();
    if (name.length < 2 || name.length > 12) {
      setNickError(t('join.errName'));
      return;
    }
    const nickRes = updateNickname(name);
    if (!nickRes.ok) {
      setNickError(t('join.errName'));
      return;
    }
    finishJoin();
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="pixel-panel relative overflow-hidden p-5 pt-8 text-center sm:p-6 sm:pt-9">
        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
          <div className="ribbon whitespace-nowrap font-display text-sm sm:text-base">
            🎟 {t('join.title')}
          </div>
        </div>
        <div className="mt-1 flex justify-center">
          <PackageAntLogo size={76} />
        </div>
        <h1 className="mt-2 font-display text-2xl font-bold text-navy">{league.name}</h1>
        <p className="mt-1 text-sm text-[#5A4A35]">{t('join.desc', { code })}</p>

        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          <span className="pixel-badge pixel-badge-gold">{t(`status.${league.status}`)}</span>
          <span className="pixel-badge pixel-badge-cream">{t(`type.${league.leagueType}`)}</span>
          {theme && <span className="pixel-badge pixel-badge-navy">{theme.name}</span>}
        </div>

        <dl className="pixel-inset mx-auto mt-4 grid max-w-sm grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 px-4 py-3 text-left text-sm">
          <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.period')}</dt>
          <dd className="font-bold text-navy">{period}</dd>
          <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.initialCash')}</dt>
          <dd className="font-bold text-navy">{formatWon(league.initialCash)}</dd>
          <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.members')}</dt>
          <dd className="font-bold text-navy">
            {members.length} / 6
            {league.botFill && isScheduled && (
              <span className="ml-1 font-pixel text-[10px] font-normal text-[#6B5A42]">
                (+{t('common.bot')} {Math.min(league.botCount, Math.max(0, 6 - members.length))})
              </span>
            )}
          </dd>
          <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.inviteCode')}</dt>
          <dd>
            <span className="border-2 border-[#3A2C18] bg-gold px-2 py-0.5 font-display font-bold tracking-widest text-navy">
              {league.inviteCode}
            </span>
          </dd>
        </dl>

        <div className="mt-5 space-y-2">
          {isMember ? (
            <>
              <div className="text-sm font-bold text-[#2E7D32]">✓ {t('join.already')}</div>
              <Link href={`/leagues/${league.id}`} className="pixel-btn w-full py-3 text-lg">
                {t('join.goLeague')} →
              </Link>
            </>
          ) : !isScheduled ? (
            <div className="space-y-2">
              <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
                {t('join.started')}
              </div>
              <Link href="/" className="pixel-btn pixel-btn-cream">
                {t('join.backLobby')}
              </Link>
            </div>
          ) : isFull ? (
            <div className="space-y-2">
              <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
                {t('join.full')}
              </div>
              <Link href="/" className="pixel-btn pixel-btn-cream">
                {t('join.backLobby')}
              </Link>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-2 text-sm text-[#5A4A35]">
                <AntAvatar size={28} />
                <span className="font-bold text-navy">{currentUser.nickname}</span>
                {state.nicknameSet && (
                  <span className="font-pixel text-[10px] text-[#6B5A42]">
                    ({t('me.nickname')})
                  </span>
                )}
              </div>
              {state.nicknameSet ? (
                <button type="button" className="pixel-btn w-full py-3 text-lg" onClick={finishJoin}>
                  {t('join.enter', { name: league.name })} →
                </button>
              ) : (
                <div className="font-pixel text-[11px] text-[#6B5A42]">{t('join.firstTime')}</div>
              )}
              {joinError && (
                <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
                  {joinError}
                </div>
              )}
            </>
          )}

          <Link href="/" className="inline-block font-pixel text-[11px] text-[#6B5A42] underline decoration-dotted">
            ← {t('join.backLobby')}
          </Link>
        </div>
      </div>

      <Modal
        open={!!league && isScheduled && !isMember && !isFull && needNickname}
        onClose={() => router.push('/')}
        title={t('join.nicknameTitle')}
      >
        <form onSubmit={submitNickname} className="space-y-3">
          <p className="text-sm text-[#5A4A35]">{t('join.nicknameDesc')}</p>
          <input
            className="pixel-input text-center text-lg"
            value={nickname}
            maxLength={12}
            onChange={(e) => setNickname(e.target.value)}
            placeholder={t('join.nicknamePlaceholder')}
            autoFocus
          />
          {nickError && <div className="text-sm font-bold text-up">{nickError}</div>}
          <div className="text-[11px] text-[#6B5A42]">
            <Link href="/terms" className="pixel-link">
              {t('notice.terms')}
            </Link>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              onClick={() => router.push('/')}
            >
              {t('common.cancel')}
            </button>
            <button type="submit" className="pixel-btn">
              {t('join.nicknameSubmit')} →
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
