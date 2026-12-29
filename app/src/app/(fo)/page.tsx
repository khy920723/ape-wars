'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import { AntAvatar, UserAvatar } from '@/components/PixelSprite';
import { CountUpPct, CountUpWon, LobbyAntMascot } from '@/components/Juice';
import type { League, LeagueStatus } from '@/lib/mock/data';

export default function LobbyPage() {
  const router = useRouter();
  const {
    state,
    currentUser,
    isLive,
    updateNickname,
    joinLeague,
    getTheme,
    getMembers,
    getRanking,
    getUser,
  } = useMock();
  const { t, formatWon, formatPct, changeClass } = useI18n();
  const { showToast } = useToast();

  const [nickname, setNickname] = useState(currentUser.nickname);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [code, setCode] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteLeagueId, setInviteLeagueId] = useState<string | null>(null);

  useEffect(() => {
    setNickname(currentUser.nickname);
  }, [currentUser.id, currentUser.nickname]);

  const myLeagues = useMemo(() => {
    return state.leagues.filter(
      (l) =>
        !state.deletedLeagueIds.includes(l.id) &&
        state.members.some((m) => m.leagueId === l.id && m.userId === currentUser.id),
    );
  }, [state.leagues, state.members, state.deletedLeagueIds, currentUser.id]);

  const groups: { status: LeagueStatus; label: string }[] = [
    { status: 'active', label: t('lobby.sectionActive') },
    { status: 'scheduled', label: t('lobby.sectionScheduled') },
    { status: 'closed', label: t('lobby.sectionClosed') },
  ];

  const saveNickname = async () => {
    const res = await updateNickname(nickname);
    if (res.ok) {
      showToast(t('lobby.nicknameSaved'));
    } else {
      showToast(t('lobby.nicknameError'));
    }
  };

  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setInviteLeagueId(null);
    const res = await joinLeague(code);
    if (res.ok && res.leagueId) {
      showToast(t('lobby.inviteJoined'));
      setInviteOpen(false);
      setCode('');
      router.push(`/leagues/${res.leagueId}`);
      return;
    }
    if (res.error === 'already') {
      setInviteError(t('lobby.inviteAlready'));
      if (res.leagueId) setInviteLeagueId(res.leagueId);
    } else if (res.error === 'started') {
      setInviteError(t('lobby.inviteStarted'));
    } else if (res.error === 'full') {
      setInviteError(t('lobby.inviteFull'));
    } else if (res.error === 'max_leagues') {
      setInviteError(t('err.maxActiveLeagues'));
    } else {
      setInviteError(t('lobby.inviteNotFound'));
    }
  };

  return (
    <div className="space-y-5">
      {/* Nickname start banner */}
      <section className="pixel-panel relative overflow-hidden p-4 sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="hidden sm:block">
              <LobbyAntMascot size={84} />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <div className="border-[3px] border-[#3A2C18] bg-[#FDF1D7] p-1.5 shadow-[2px_2px_0_0_#B8860B]">
                  <UserAvatar avatarKey={currentUser.avatarKey} size={46} />
                </div>
                <div>
                  <div className="font-pixel text-[11px] tracking-widest text-[#B8860B]">
                    {t('app.subtitle')}
                  </div>
                  <h1 className="mt-1 font-display text-xl font-bold text-navy sm:text-2xl">
                    {t('lobby.hello', { name: currentUser.nickname })}
                  </h1>
                </div>
              </div>
              <p className="mt-1 max-w-xl text-sm text-[#5A4A35]">{t('lobby.nicknameDesc')}</p>
            </div>
          </div>

          {(!isLive || !state.nicknameSet) && (
            <div className="pixel-inset w-full max-w-md p-3">
              <label className="mb-1 block font-bold text-navy" htmlFor="lobby-nickname">
                {t('lobby.nicknameTitle')}
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="lobby-nickname"
                  className="pixel-input min-w-[150px] flex-1"
                  value={nickname}
                  maxLength={12}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder={t('lobby.nicknamePlaceholder')}
                />
                <button type="button" className="pixel-btn pixel-btn-sm" onClick={saveNickname}>
                  {t('lobby.nicknameSave')}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link href="/leagues/new" className="pixel-btn px-btn">
            ＋ {t('lobby.create')}
          </Link>
          <button
            type="button"
            className="pixel-btn px-btn pixel-btn-navy"
            onClick={() => {
              setInviteOpen(true);
              setInviteError(null);
              setInviteLeagueId(null);
              setCode('');
            }}
          >
            🎟 {t('lobby.invite')}
          </button>
          <Link href="/me" className="pixel-btn pixel-btn-cream hidden sm:inline-flex">
            {t('nav.me')}
          </Link>
        </div>
      </section>

      {/* My leagues */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-xl font-bold text-navy">{t('lobby.title')}</h2>
          <span className="pixel-badge pixel-badge-gold">{myLeagues.length}</span>
        </div>

        {myLeagues.length === 0 && (
          <div className="pixel-panel flex flex-col items-center gap-3 p-8 text-center">
            <AntAvatar size={54} />
            <div className="font-display text-lg font-bold text-navy">{t('lobby.empty')}</div>
            <div className="text-sm text-[#6B5A42]">{t('lobby.emptyDesc')}</div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Link href="/leagues/new" className="pixel-btn">
                {t('lobby.create')}
              </Link>
              <button type="button" className="pixel-btn pixel-btn-navy" onClick={() => setInviteOpen(true)}>
                {t('lobby.invite')}
              </button>
            </div>
          </div>
        )}

        {groups.map((g) => {
          const list = myLeagues.filter((l) => l.status === g.status);
          if (list.length === 0) return null;
          return (
            <div key={g.status} className="space-y-3">
              <div className="flex items-center gap-2">
                <span
                  className={`pixel-badge ${
                    g.status === 'active'
                      ? 'pixel-badge-red'
                      : g.status === 'scheduled'
                        ? 'pixel-badge-gold'
                        : 'pixel-badge-navy'
                  }`}
                >
                  {g.label}
                </span>
                <span className="font-pixel text-xs text-[#6B5A42]">{list.length}</span>
                <div className="pixel-divider flex-1" />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {list.map((league) => (
                  <LobbyLeagueCard
                    key={league.id}
                    league={league}
                    themeName={getTheme(league.themeId)?.name ?? ''}
                    memberCount={getMembers(league.id).length}
                    people={getMembers(league.id).filter((m) => !getUser(m.userId)?.isBot).length}
                    bots={getMembers(league.id).filter((m) => getUser(m.userId)?.isBot).length}
                    ranking={getRanking(league.id)}
                    myAvatarKey={currentUser.avatarKey}
                    formatWon={formatWon}
                    formatPct={formatPct}
                    changeClass={changeClass}
                    t={t}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </section>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title={t('lobby.inviteTitle')}
        footer={
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              onClick={() => setInviteOpen(false)}
            >
              {t('common.cancel')}
            </button>
            <button type="submit" form="invite-form" className="pixel-btn">
              {t('lobby.inviteSubmit')}
            </button>
          </>
        }
      >
        <form id="invite-form" onSubmit={submitInvite} className="space-y-3">
          <p className="text-sm text-[#5A4A35]">{t('lobby.inviteDesc')}</p>
          <input
            className="pixel-input text-center font-display text-xl uppercase tracking-[0.25em]"
            value={code}
            maxLength={8}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder={t('lobby.invitePlaceholder')}
            autoFocus
          />
          {inviteError && (
            <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
              {inviteError}
              {inviteLeagueId && (
                <Link
                  href={`/leagues/${inviteLeagueId}`}
                  className="pixel-link ml-2 inline-block"
                  onClick={() => setInviteOpen(false)}
                >
                  {t('lobby.inviteGo')} →
                </Link>
              )}
            </div>
          )}
          <div className="pixel-inset px-3 py-2 text-center font-pixel text-[11px] text-[#6B5A42]">
            {t('lobby.inviteDemo', { code: 'KS5X7Q9M' })}
          </div>
        </form>
      </Modal>
    </div>
  );
}

function LobbyLeagueCard({
  league,
  themeName,
  people,
  bots,
  ranking,
  myAvatarKey,
  formatWon,
  formatPct,
  changeClass,
  t,
}: {
  league: League;
  themeName: string;
  memberCount: number;
  people: number;
  bots: number;
  ranking: ReturnType<ReturnType<typeof useMock>['getRanking']>;
  myAvatarKey?: string;
  formatWon: (n: number) => string;
  formatPct: (n: number) => string;
  changeClass: (n: number) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const me = ranking.find((r) => r.isMe);
  const period =
    league.leagueType === 'time_machine'
      ? t('lobby.tmPeriod', {
          start: league.tmStartDate ?? '',
          days: league.tmTradingDays ?? 0,
          min: league.tmDayMinutes ?? 0,
        })
      : `${league.startDate ?? ''} ~ ${league.endDate ?? ''}`;

  const statusClass =
    league.status === 'active'
      ? 'pixel-badge-red'
      : league.status === 'scheduled'
        ? 'pixel-badge-gold'
        : 'pixel-badge-navy';

  return (
    <Link
      href={`/leagues/${league.id}`}
      className="pixel-panel group block p-4 transition-transform hover:-translate-y-0.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`pixel-badge ${statusClass}`}>{t(`status.${league.status}`)}</span>
            <span className="pixel-badge pixel-badge-cream">{t(`type.${league.leagueType}`)}</span>
          </div>
          <div className="mt-2 truncate font-display text-lg font-bold text-navy group-hover:text-[#8A6A1F]">
            {league.name}
          </div>
          <div className="mt-0.5 font-pixel text-[11px] text-[#6B5A42]">
            {t('lobby.theme')}: {themeName} · {period}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-sm border-2 border-[#3A2C18] bg-[#FDF1D7] px-1.5 py-1">
          <AntAvatar size={22} />
          <span className="font-pixel text-[11px] text-[#5A4A35]">
            {t('lobby.peopleBots', { people, bots })}
          </span>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2 border-t-2 border-dashed border-[#B99A5B] pt-2">
        {me ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <UserAvatar avatarKey={me.user.avatarKey ?? myAvatarKey} size={24} />
            <span className="font-pixel text-xs text-[#6B5A42]">
              {t('lobby.myRank', { rank: me.rank, total: ranking.length })}
            </span>
            {league.status !== 'scheduled' ? (
              <CountUpPct
                value={me.returnPct}
                className={`font-display text-lg font-bold ${changeClass(me.returnPct)}`}
              />
            ) : (
              <span className="text-sm text-muted">{t('lobby.noPeriod')}</span>
            )}
            {league.status !== 'scheduled' && (
              <CountUpWon value={me.total} className="font-pixel text-xs text-[#5A4A35]" />
            )}
          </div>
        ) : (
          <span className="text-sm text-muted">—</span>
        )}
        <span className="font-pixel text-[11px] text-[#8A6A1F] group-hover:underline">
          {t('lobby.open')} →
        </span>
      </div>
    </Link>
  );
}
