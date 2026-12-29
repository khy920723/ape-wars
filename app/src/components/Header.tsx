'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n, LANGS } from '@/lib/i18n/I18nProvider';
import { useAudio } from '@/lib/audio/AudioProvider';
import { useToast } from '@/components/ui';
import { useHowToPlay } from '@/components/HowToPlayModal';
import { PackageAntLogo, SpeakerIcon } from '@/components/PixelSprite';
import { BASE_DATE, type Lang } from '@/lib/mock/data';
import { useSeason } from '@/components/SeasonLayer';

const SEASON_ICON: Record<string, string> = {
  spring: '🌸',
  summer: '💧',
  autumn: '🍁',
  winter: '❄️',
};

export function Header() {
  const pathname = usePathname() || '/';
  const { state, currentUser, switchUser, getLeague, getTheme, isLive } = useMock();
  const { t, lang, setLang } = useI18n();
  const { muted, toggleMuted } = useAudio();
  const { showToast } = useToast();
  const { openHowTo } = useHowToPlay();
  const { mode: seasonMode, season, cycleMode } = useSeason();

  const leagueMatch = pathname.match(/^\/leagues\/([^/]+)(?:\/(.*))?$/);
  const leagueId = leagueMatch?.[1];
  const sub = leagueMatch?.[2] || '';
  const league = leagueId ? getLeague(leagueId) : undefined;
  const theme = league ? getTheme(league.themeId) : undefined;
  const inLeague = !!league && !state.deletedLeagueIds.includes(league.id);

  const priceDate = useMemo(() => {
    if (!isLive) return BASE_DATE;
    let max = '';
    for (const s of state.stocks) {
      if (s.baseDate && s.baseDate > max) max = s.baseDate;
    }
    return max || BASE_DATE;
  }, [isLive, state.stocks]);

  const navItems = inLeague
    ? [
        { href: `/leagues/${league.id}`, label: t('nav.ranking'), active: sub === '' || sub === 'edit' },
        { href: `/leagues/${league.id}/trade`, label: t('nav.trade'), active: sub === 'trade' },
        {
          href: `/leagues/${league.id}/portfolio`,
          label: t('nav.assets'),
          active: sub === 'portfolio' || sub === 'orders',
        },
      ]
    : [
        { href: '/', label: t('nav.lobby'), active: pathname === '/' },
        { href: '/leagues/new', label: t('nav.create'), active: pathname === '/leagues/new' },
        { href: '/me', label: t('nav.me'), active: pathname === '/me' },
      ];

  const copyCode = async () => {
    if (!league) return;
    try {
      await navigator.clipboard.writeText(league.inviteCode);
      showToast(t('league.codeCopied'));
    } catch {
      showToast(t('league.copyFail'));
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b-[4px] border-[#3A2C18] bg-navy text-cream shadow-[0_4px_0_0_#F5C542]">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <Link href="/" className="flex items-center gap-2" aria-label={t('app.name')}>
          <PackageAntLogo size={46} />
          <span className="leading-none">
            <span className="block font-display text-[22px] font-bold tracking-tight text-cream drop-shadow-[2px_2px_0_#7A5A18] sm:text-[26px]">
              {t('app.name')}
            </span>
            <span className="mt-0.5 block font-pixel text-[10px] text-gold">APE WARS</span>
          </span>
        </Link>

        {inLeague && league && theme && (
          <span className="hidden items-center border-2 border-[#3A2C18] bg-gold px-2 py-1 font-pixel text-[11px] font-bold text-navy shadow-[2px_2px_0_0_#7A5A18] sm:inline-flex">
            {theme.name} · {t(`type.${league.leagueType}`)}
          </span>
        )}

        <nav className="order-3 flex w-full items-end gap-1.5 overflow-x-auto pb-0.5 sm:order-none sm:w-auto sm:overflow-visible">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-[44px] items-center whitespace-nowrap border-[3px] border-[#0D1322] px-3 font-bold transition-colors ${
                item.active
                  ? 'bg-gold text-navy shadow-[inset_0_-4px_0_0_#B8860B]'
                  : 'bg-[#2B3858] text-cream hover:bg-[#3A4A72]'
              }`}
            >
              {item.label}
            </Link>
          ))}
          {inLeague && league && (
            <Link
              href={`/leagues/${league.id}/orders`}
              className={`flex min-h-[44px] items-center whitespace-nowrap border-[3px] border-[#0D1322] px-3 text-sm font-bold ${
                sub === 'orders' ? 'bg-gold text-navy' : 'bg-[#2B3858] text-cream hover:bg-[#3A4A72]'
              }`}
            >
              🧾
            </Link>
          )}
        </nav>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <span
            className={`pixel-badge ${
              isLive ? 'pixel-badge-green' : 'pixel-badge-cream'
            } border-2 border-[#3A2C18] text-[10px]`}
            title={isLive ? 'Supabase 실연동' : '하드코딩 예시 데이터(D-096 폴백)'}
          >
            {isLive ? t('data.live') : t('data.example')}
          </span>
          <span className="hidden font-pixel text-[11px] text-cream/85 md:inline">
            {t('head.priceDate', { date: priceDate })}
          </span>
          {inLeague && league && (
            <button
              type="button"
              onClick={copyCode}
              className="pixel-badge pixel-badge-gold min-h-[36px] border-2 border-[#3A2C18] px-2 text-[11px] hover:brightness-110"
              title={t('league.copyCode')}
            >
              {t('head.code', { code: league.inviteCode })}
            </button>
          )}

          {!isLive && (
            <select
              aria-label={t('user.switchLabel')}
              value={currentUser.id}
              onChange={(e) => switchUser(e.target.value)}
              className="pixel-select min-h-[44px] max-w-[120px] cursor-pointer border-[3px] border-[#3A2C18] bg-cream px-2 pr-6 text-sm font-bold text-navy shadow-[2px_2px_0_0_#0A0F1C]"
            >
              {state.users
                .filter((u) => !u.isBot)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nickname}
                  </option>
                ))}
            </select>
          )}

          <Link
            href="/me"
            className="pixel-btn pixel-btn-cream pixel-btn-sm hidden min-h-[44px] sm:inline-flex"
          >
            {t('nav.me')}
          </Link>

          <select
            aria-label={t('lang.label')}
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
            className="pixel-select min-h-[44px] cursor-pointer border-[3px] border-[#3A2C18] bg-cream px-2 pr-6 text-xs font-bold text-navy shadow-[2px_2px_0_0_#0A0F1C]"
          >
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={cycleMode}
            aria-label={t('season.toggle')}
            title={t('season.toggle')}
            className="pixel-btn pixel-btn-navy pixel-btn-sm min-h-[44px] border-[#3A2C18] px-2"
          >
            <span aria-hidden="true" className="text-base leading-none">
              {SEASON_ICON[season]}
            </span>
            <span className="font-pixel text-[10px] text-gold">
              {seasonMode === 'auto' ? t('season.auto') : t(`season.${seasonMode}`)}
            </span>
          </button>

          <button
            type="button"
            onClick={openHowTo}
            aria-label={t('howto.open')}
            title={t('howto.open')}
            className="pixel-btn pixel-btn-navy pixel-btn-sm min-h-[44px] min-w-[44px] border-[#3A2C18] px-2"
          >
            <span aria-hidden="true" className="font-display text-lg font-bold leading-none text-gold">
              ?
            </span>
          </button>

          <button
            type="button"
            onClick={toggleMuted}
            aria-label={muted ? t('mute.off') : t('mute.on')}
            title={muted ? t('mute.off') : t('mute.on')}
            className="pixel-btn pixel-btn-navy pixel-btn-sm min-h-[44px] min-w-[44px] border-[#3A2C18] px-2"
          >
            <SpeakerIcon muted={muted} size={20} />
            <span className="font-pixel text-[10px] text-gold">{muted ? 'OFF' : 'ON'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export default Header;
