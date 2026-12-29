'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { ToggleSwitch, useToast } from '@/components/ui';
import { kstDatePlus, type LeagueType } from '@/lib/mock/data';

const RECOMMENDED = [
  { key: 'covid', date: '2020-02-27' },
  { key: 'summer', date: '2020-06-15' },
  { key: 'bull', date: '2021-01-04' },
  { key: 'bear', date: '2022-01-03' },
];

export default function NewLeaguePage() {
  const router = useRouter();
  const { state, isLive, createLeague } = useMock();
  const { t, formatWon } = useI18n();
  const { showToast } = useToast();

  const [leagueType, setLeagueType] = useState<LeagueType>('live');
  const [name, setName] = useState('');
  const [themeId, setThemeId] = useState('');
  const [cash, setCash] = useState('10000000');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [minStart, setMinStart] = useState('');
  const [tmStart, setTmStart] = useState('2020-02-27');
  const [tmDays, setTmDays] = useState('20');
  const [tmMinutes, setTmMinutes] = useState('5');
  const [cardsPerDay, setCardsPerDay] = useState('2');
  const [sameTargetLimit, setSameTargetLimit] = useState('1');
  const [nearbyCount, setNearbyCount] = useState('5');
  const [botFill, setBotFill] = useState(false);
  const [botCount, setBotCount] = useState('1');
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    // D-103: 일반 리그 시작일 = 오늘 허용(최소 시작일은 오늘)
    const today = kstDatePlus(0);
    setMinStart(today);
    setStartDate(kstDatePlus(1));
    setEndDate(kstDatePlus(15));
  }, []);

  const themes = state.themes;

  const cashNum = Number(cash);
  const cashValid =
    Number.isFinite(cashNum) &&
    cashNum >= 1000000 &&
    cashNum <= 100000000 &&
    cashNum % 100000 === 0;
  const nameTrim = name.trim();
  const nameValid = nameTrim.length >= 2 && nameTrim.length <= 20;
  const startValid =
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) && (!minStart || startDate >= minStart);
  const endValid =
    /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
    endDate >= startDate;
  const datesValid =
    leagueType === 'live' ? startValid && endValid : true;
  const tmDaysNum = Number(tmDays);
  const tmDaysValid = leagueType === 'live' || (tmDaysNum >= 5 && tmDaysNum <= 60 && Number.isInteger(tmDaysNum));
  const themeValid = themes.some((th) => th.id === themeId);
  const blocked = !state.admin.allowLeagueCreation;

  const canSubmit = useMemo(
    () =>
      !blocked &&
      nameValid &&
      themeValid &&
      cashValid &&
      datesValid &&
      tmDaysValid,
    [blocked, nameValid, themeValid, cashValid, datesValid, tmDaysValid],
  );

  const chooseType = (next: LeagueType) => {
    setLeagueType(next);
    if (next === 'time_machine') {
      setCardsPerDay('1');
      setSameTargetLimit('1');
    } else {
      setCardsPerDay('2');
    }
  };

  const onCardsPerDayChange = (v: string) => {
    setCardsPerDay(v);
    if (Number(sameTargetLimit) > Number(v)) setSameTargetLimit(v);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!canSubmit) {
      if (blocked) setSubmitError(t('new.blocked'));
      else if (!themeValid) setSubmitError(t('new.themeError'));
      else if (!nameValid) setSubmitError(t('new.nameError'));
      else if (!cashValid) setSubmitError(t('new.cashError'));
      else if (leagueType === 'live' && !startValid) setSubmitError(t('new.startDateError'));
      else if (leagueType === 'live' && !endValid) setSubmitError(t('new.endDateError'));
      else if (!datesValid) setSubmitError(t('new.dateError'));
      else if (!tmDaysValid) setSubmitError(t('new.tmDaysError'));
      return;
    }
    const res = await createLeague({
      name: nameTrim,
      themeId,
      leagueType,
      initialCash: cashNum,
      startDate,
      endDate,
      tmStartDate: tmStart,
      tmTradingDays: tmDaysNum,
      tmDayMinutes: Number(tmMinutes),
      cardsPerDay: Number(cardsPerDay),
      sameTargetLimit: Number(sameTargetLimit),
      nearbyCount: Number(nearbyCount),
      botFill,
      botCount: Number(botCount),
    });
    if (res.ok && res.leagueId) {
      showToast(t('new.submit'));
      router.push(`/leagues/${res.leagueId}`);
      return;
    }
    if (res.error === 'creation_blocked') setSubmitError(t('new.blocked'));
    else if (res.error === 'theme_required') setSubmitError(t('new.themeError'));
    else if (res.error === 'name_invalid') setSubmitError(t('new.nameError'));
    else if (res.error === 'cash_invalid') setSubmitError(t('new.cashError'));
    else if (res.error === 'date_invalid') setSubmitError(t('new.dateError'));
    else if (res.error === 'max_leagues') setSubmitError(t('err.maxActiveLeagues'));
    else setSubmitError(t('trade.err.generic'));
  };

  const cashPresets = [1000000, 5000000, 10000000, 30000000, 100000000];

  if (isLive && !state.nicknameSet) {
    return (
      <div className="pixel-panel mx-auto max-w-lg space-y-3 p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{t('start.title')}</h1>
        <p className="text-sm text-[#5A4A35]">{t('start.desc')}</p>
        <Link href="/start" className="pixel-btn">
          {t('start.button')} →
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-navy">＋ {t('new.title')}</h1>
        <Link href="/" className="pixel-btn pixel-btn-cream pixel-btn-sm">
          ← {t('common.backLobby')}
        </Link>
      </div>

      {blocked && (
        <div className="border-[3px] border-up bg-[#FFE9E8] px-4 py-3 font-bold text-up">
          {t('new.blocked')}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          {/* Type */}
          <section className="pixel-panel p-4">
            <div className="mb-2 font-bold text-navy">{t('new.type')}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['live', 'time_machine'] as LeagueType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => chooseType(type)}
                  className={`min-h-[64px] border-[3px] border-[#3A2C18] p-3 text-left ${
                    leagueType === type
                      ? 'bg-gold text-navy shadow-[inset_0_0_0_2px_#FFF9E8]'
                      : 'bg-[#FDF1D7] text-[#5A4A35] hover:brightness-105'
                  }`}
                >
                  <div className="font-display font-bold">
                    {leagueType === type ? '● ' : '○ '}
                    {t(`type.${type}`)}
                  </div>
                  <div className="mt-0.5 text-xs">
                    {t(type === 'live' ? 'new.type.liveDesc' : 'new.type.tmDesc')}
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Basic info */}
          <section className="pixel-panel space-y-4 p-4">
            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="league-name">
                {t('new.name')}
              </label>
              <input
                id="league-name"
                className="pixel-input"
                value={name}
                maxLength={20}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('new.namePlaceholder')}
              />
              {name.length > 0 && !nameValid && (
                <div className="mt-1 text-xs font-bold text-up">{t('new.nameError')}</div>
              )}
            </div>

            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="league-theme">
                {t('new.theme')}
              </label>
              <select
                id="league-theme"
                className="pixel-input pixel-select"
                value={themeId}
                onChange={(e) => setThemeId(e.target.value)}
              >
                <option value="">{t('new.themePlaceholder')}</option>
                {themes.map((th) => (
                  <option key={th.id} value={th.id}>
                    {t('new.themeOption', { name: th.name, count: th.stockIds.length })}
                  </option>
                ))}
              </select>
              <div className="mt-1 text-xs text-[#6B5A42]">{t('new.themeHint')}</div>
              {!themeValid && (
                <div className="mt-1 text-xs font-bold text-[#B8860B]">{t('new.themeError')}</div>
              )}
            </div>

            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="league-cash">
                {t('new.cash')}{' '}
                <span className="font-pixel text-xs font-normal text-[#8A6A1F]">
                  {cashValid ? formatWon(cashNum) : ''}
                </span>
              </label>
              <input
                id="league-cash"
                type="number"
                inputMode="numeric"
                min={1000000}
                max={100000000}
                step={100000}
                className="pixel-input"
                value={cash}
                onChange={(e) => setCash(e.target.value)}
              />
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {cashPresets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setCash(String(p))}
                    className={`pixel-chip min-h-[36px] cursor-pointer ${
                      Number(cash) === p ? 'bg-gold font-bold' : ''
                    }`}
                  >
                    {formatWon(p)}
                  </button>
                ))}
              </div>
              <div className="mt-1 text-xs text-[#6B5A42]">{t('new.cashHint')}</div>
              {cash.length > 0 && !cashValid && (
                <div className="mt-1 text-xs font-bold text-up">{t('new.cashError')}</div>
              )}
            </div>

            {leagueType === 'live' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-bold text-navy" htmlFor="start-date">
                    {t('new.start')}
                  </label>
                  <input
                    id="start-date"
                    type="date"
                    className="pixel-input"
                    value={startDate}
                    min={minStart || undefined}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                  {startDate.length > 0 && !startValid && (
                    <div className="mt-1 text-xs font-bold text-up">
                      {t('new.startDateError')}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block font-bold text-navy" htmlFor="end-date">
                    {t('new.end')}
                  </label>
                  <input
                    id="end-date"
                    type="date"
                    className="pixel-input"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                  {endDate.length > 0 && !endValid && (
                    <div className="mt-1 text-xs font-bold text-up">
                      {t('new.endDateError')}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block font-bold text-navy" htmlFor="tm-start">
                    {t('new.tmStart')}
                  </label>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {RECOMMENDED.map((r) => (
                      <button
                        key={r.date}
                        type="button"
                        onClick={() => setTmStart(r.date)}
                        className={`pixel-chip min-h-[36px] cursor-pointer ${
                          tmStart === r.date ? 'bg-gold font-bold' : ''
                        }`}
                      >
                        {t(`new.rec.${r.key}`)}
                      </button>
                    ))}
                  </div>
                  <input
                    id="tm-start"
                    type="date"
                    className="pixel-input"
                    min="2020-01-02"
                    value={tmStart}
                    onChange={(e) => setTmStart(e.target.value)}
                  />
                  <div className="mt-1 text-xs text-[#6B5A42]">{t('new.tmStartHint')}</div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-bold text-navy" htmlFor="tm-days">
                      {t('new.tmDays')}
                    </label>
                    <input
                      id="tm-days"
                      type="number"
                      min={5}
                      max={60}
                      step={1}
                      className="pixel-input"
                      value={tmDays}
                      onChange={(e) => setTmDays(e.target.value)}
                    />
                    <div className="mt-1 text-xs text-[#6B5A42]">{t('new.tmDaysHint')}</div>
                    {!tmDaysValid && (
                      <div className="mt-1 text-xs font-bold text-up">{t('new.tmDaysError')}</div>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-bold text-navy" htmlFor="tm-min">
                      {t('new.tmMinutes')}
                    </label>
                    <select
                      id="tm-min"
                      className="pixel-input pixel-select"
                      value={tmMinutes}
                      onChange={(e) => setTmMinutes(e.target.value)}
                    >
                      {[1, 3, 5, 10].map((m) => (
                        <option key={m} value={m}>
                          {m}
                          {t('common.min')}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-xs text-[#6B5A42]">{t('new.tmMinutesHint')}</div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right column: card + bot settings */}
        <div className="space-y-4">
          <section className="pixel-panel space-y-3 p-4">
            <div className="font-bold text-navy">🃏 {t('new.cardsTitle')}</div>
            <div>
              <label className="mb-1 block text-sm font-bold text-navy" htmlFor="cards-per-day">
                {t('new.cardsPerDay')}
              </label>
              <select
                id="cards-per-day"
                className="pixel-input pixel-select"
                value={cardsPerDay}
                onChange={(e) => onCardsPerDayChange(e.target.value)}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {t('new.unit.cards')}
                  </option>
                ))}
              </select>
              <div className="mt-1 text-xs text-[#6B5A42]">{t('new.cardsPerDayHint')}</div>
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold text-navy" htmlFor="same-target">
                {t('new.sameTarget')}
              </label>
              <select
                id="same-target"
                className="pixel-input pixel-select"
                value={sameTargetLimit}
                onChange={(e) => setSameTargetLimit(e.target.value)}
              >
                {Array.from({ length: Number(cardsPerDay) }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {t('new.unit.cards')}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold text-navy" htmlFor="nearby">
                {t('new.nearby')}
              </label>
              <select
                id="nearby"
                className="pixel-input pixel-select"
                value={nearbyCount}
                onChange={(e) => setNearbyCount(e.target.value)}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {t('new.unit.people')}
                  </option>
                ))}
              </select>
              <div className="mt-1 text-xs text-[#6B5A42]">{t('new.nearbyHint')}</div>
            </div>
          </section>

          <section className="pixel-panel space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold text-navy">🤖 {t('new.botsTitle')}</div>
                <div className="mt-0.5 text-xs text-[#6B5A42]">{t('new.botsHint')}</div>
              </div>
              <ToggleSwitch checked={botFill} onChange={setBotFill} label={t('new.botsTitle')} />
            </div>
            {botFill && (
              <div>
                <label className="mb-1 block text-sm font-bold text-navy" htmlFor="bot-count">
                  {t('new.botsCount')}
                </label>
                <select
                  id="bot-count"
                  className="pixel-input pixel-select"
                  value={botCount}
                  onChange={(e) => setBotCount(e.target.value)}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                      {t('new.unit.people')}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </section>

          {submitError && (
            <div className="border-[3px] border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
              {submitError}
            </div>
          )}

          <button type="submit" disabled={!canSubmit} className="pixel-btn w-full py-3 text-lg">
            {t('new.submit')}
          </button>
        </div>
      </div>
    </form>
  );
}
