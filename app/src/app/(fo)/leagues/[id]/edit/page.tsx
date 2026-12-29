'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import { kstDatePlus } from '@/lib/mock/data';

const RECOMMENDED = [
  { key: 'covid', date: '2020-02-27' },
  { key: 'summer', date: '2020-06-15' },
  { key: 'bull', date: '2021-01-04' },
  { key: 'bear', date: '2022-01-03' },
];

export default function EditLeaguePage() {
  const params = useParams<{ id: string }>();
  const leagueId = typeof params?.id === 'string' ? params.id : '';
  const router = useRouter();
  const { state, hydrated, currentUser, getLeague, editLeague, deleteLeague } = useMock();
  const { t, formatWon } = useI18n();
  const { showToast } = useToast();

  const league = getLeague(leagueId);
  const deleted = state.deletedLeagueIds.includes(leagueId);

  const [name, setName] = useState('');
  const [cash, setCash] = useState('10000000');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [tmStart, setTmStart] = useState('2020-02-27');
  const [tmDays, setTmDays] = useState('20');
  const [today, setToday] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setToday(kstDatePlus(0));
  }, []);

  useEffect(() => {
    if (!league || initialized) return;
    setName(league.name);
    setCash(String(league.initialCash));
    setStartDate(league.startDate ?? '');
    setEndDate(league.endDate ?? '');
    setTmStart(league.tmStartDate ?? '2020-02-27');
    setTmDays(String(league.tmTradingDays ?? 20));
    setInitialized(true);
  }, [league, initialized]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center text-[#6B5A42]">···</div>;
  }
  if (deleted || !league) {
    return (
      <div className="pixel-panel mx-auto max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">
          {deleted ? t('league.deleted') : t('edit.err.not_found')}
        </h1>
        <Link href="/" className="pixel-btn mt-4">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }
  if (league.ownerId !== currentUser.id) {
    return (
      <div className="pixel-panel mx-auto max-w-lg space-y-3 p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{t('edit.title')}</h1>
        <p className="text-sm font-bold text-up">{t('edit.err.not_owner')}</p>
        <Link href={`/leagues/${leagueId}`} className="pixel-btn">
          ← {league.name}
        </Link>
      </div>
    );
  }
  if (league.status !== 'scheduled') {
    return (
      <div className="pixel-panel mx-auto max-w-lg space-y-3 p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{t('edit.title')}</h1>
        <p className="text-sm font-bold text-up">{t('edit.err.not_scheduled')}</p>
        <Link href={`/leagues/${leagueId}`} className="pixel-btn">
          ← {league.name}
        </Link>
      </div>
    );
  }

  const cashNum = Number(cash);
  const cashValid =
    Number.isFinite(cashNum) &&
    cashNum >= 1000000 &&
    cashNum <= 100000000 &&
    cashNum % 100000 === 0;
  const nameTrim = name.trim();
  const nameValid = nameTrim.length >= 2 && nameTrim.length <= 20;
  const tmDaysNum = Number(tmDays);
  // D-103: 시작일 = 오늘 허용(오늘 이상), 종료일은 시작일 이상 — 오류 문구도 분리
  const startValid =
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) && (!today || startDate >= today);
  const endValid =
    /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
    endDate >= startDate;
  const tmValid =
    /^\d{4}-\d{2}-\d{2}$/.test(tmStart) &&
    tmStart >= '2020-01-02' &&
    tmDaysNum >= 5 &&
    tmDaysNum <= 60 &&
    Number.isInteger(tmDaysNum);
  const datesValid =
    league.leagueType === 'live' ? startValid && endValid : tmValid;
  const canSubmit = nameValid && cashValid && datesValid;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);
    if (!canSubmit) {
      if (!nameValid) setErrorMsg(t('edit.err.name_invalid'));
      else if (!cashValid) setErrorMsg(t('edit.err.cash_invalid'));
      else if (league.leagueType === 'live' && !startValid) {
        setErrorMsg(t('edit.err.start_invalid'));
      } else if (league.leagueType === 'live' && !endValid) {
        setErrorMsg(t('edit.err.end_invalid'));
      } else if (!datesValid) setErrorMsg(t('edit.err.date_invalid'));
      return;
    }
    setSaving(true);
    try {
      const res = await editLeague(leagueId, {
        name: nameTrim,
        initialCash: cashNum,
        startDate,
        endDate,
        tmStartDate: tmStart,
        tmTradingDays: tmDaysNum,
      });
      if (res.ok) {
        showToast(t('edit.saved'));
        router.push(`/leagues/${leagueId}`);
      } else if (res.error === 'history_failed') {
        setErrorMsg(t('edit.historyError'));
      } else if (res.error === 'not_owner') {
        setErrorMsg(t('edit.err.not_owner'));
      } else if (res.error === 'not_scheduled') {
        setErrorMsg(t('edit.err.not_scheduled'));
      } else if (res.error === 'name_invalid') {
        setErrorMsg(t('edit.err.name_invalid'));
      } else if (res.error === 'cash_invalid') {
        setErrorMsg(t('edit.err.cash_invalid'));
      } else if (res.error === 'date_invalid') {
        setErrorMsg(t('edit.err.date_invalid'));
      } else {
        setErrorMsg(t('edit.err.generic'));
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const res = await deleteLeague(leagueId);
    setDeleteBusy(false);
    if (res.ok) {
      setDeleteOpen(false);
      showToast(t('edit.deleteDone'));
      router.replace('/');
      return;
    }
    if (res.error === 'not_owner') setDeleteError(t('edit.err.not_owner'));
    else if (res.error === 'not_scheduled' || res.error === 'started') {
      setDeleteError(t('edit.err.not_scheduled'));
    } else if (res.error === 'not_found') setDeleteError(t('edit.err.not_found'));
    else setDeleteError(t('edit.deleteFailed'));
  };

  const cashPresets = [1000000, 5000000, 10000000, 30000000, 100000000];

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-navy">✎ {t('edit.title')}</h1>
        <Link href={`/leagues/${leagueId}`} className="pixel-btn pixel-btn-cream pixel-btn-sm">
          ← {league.name}
        </Link>
      </div>

      <div className="pixel-panel space-y-4 p-4 sm:p-5">
        <p className="border-2 border-[#B99A5B] bg-[#FDF1D7] px-3 py-2 text-xs text-[#5A4A35]">
          {t('edit.hint')}
        </p>

        <div>
          <label className="mb-1 block font-bold text-navy" htmlFor="edit-name">
            {t('new.name')}
          </label>
          <input
            id="edit-name"
            className="pixel-input"
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
          />
          {name.length > 0 && !nameValid && (
            <div className="mt-1 text-xs font-bold text-up">{t('edit.err.name_invalid')}</div>
          )}
        </div>

        <div>
          <label className="mb-1 block font-bold text-navy" htmlFor="edit-cash">
            {t('new.cash')}{' '}
            <span className="font-pixel text-xs font-normal text-[#8A6A1F]">
              {cashValid ? formatWon(cashNum) : ''}
            </span>
          </label>
          <input
            id="edit-cash"
            type="number"
            inputMode="numeric"
            min={1000000}
            max={100000000}
            step={100000}
            className="pixel-input"
            value={cash}
            onChange={(e) => setCash(e.target.value)}
          />
          <div className="mt-1 flex flex-wrap gap-1.5">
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
          {cash.length > 0 && !cashValid && (
            <div className="mt-1 text-xs font-bold text-up">{t('edit.err.cash_invalid')}</div>
          )}
          <div className="mt-1 text-xs text-[#6B5A42]">{t('edit.cashNotice')}</div>
        </div>

        {league.leagueType === 'live' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="edit-start">
                {t('new.start')}
              </label>
              <input
                id="edit-start"
                type="date"
                className="pixel-input"
                value={startDate}
                min={today || undefined}
                onChange={(e) => setStartDate(e.target.value)}
              />
              {startDate.length > 0 && !startValid && (
                <div className="mt-1 text-xs font-bold text-up">
                  {t('edit.err.start_invalid')}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="edit-end">
                {t('new.end')}
              </label>
              <input
                id="edit-end"
                type="date"
                className="pixel-input"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
              />
              {endDate.length > 0 && !endValid && (
                <div className="mt-1 text-xs font-bold text-up">
                  {t('edit.err.end_invalid')}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="edit-tm-start">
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
                id="edit-tm-start"
                type="date"
                className="pixel-input"
                min="2020-01-02"
                value={tmStart}
                onChange={(e) => setTmStart(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block font-bold text-navy" htmlFor="edit-tm-days">
                {t('new.tmDays')}
              </label>
              <input
                id="edit-tm-days"
                type="number"
                min={5}
                max={60}
                step={1}
                className="pixel-input"
                value={tmDays}
                onChange={(e) => setTmDays(e.target.value)}
              />
              {!datesValid && (
                <div className="mt-1 text-xs font-bold text-up">{t('edit.err.date_invalid')}</div>
              )}
            </div>
          </div>
        )}

        <div className="text-xs text-[#6B5A42]">{t('edit.fixedNote')}</div>

        {errorMsg && (
          <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Link href={`/leagues/${leagueId}`} className="pixel-btn pixel-btn-cream">
            {t('common.cancel')}
          </Link>
          <button type="submit" className="pixel-btn" disabled={!canSubmit || saving}>
            {saving ? '···' : t('edit.save')}
          </button>
        </div>
      </div>

      {/* D-104: 방장 본인 · 시작 전(scheduled) 방만 삭제할 수 있다 */}
      {league.status === 'scheduled' && league.ownerId === currentUser.id && (
        <div className="pixel-panel flex flex-wrap items-center justify-between gap-2 p-4">
          <div className="text-xs text-[#5A4A35]">{t('edit.deleteDesc')}</div>
          <button
            type="button"
            className="pixel-btn pixel-btn-red"
            onClick={() => {
              setDeleteError(null);
              setDeleteOpen(true);
            }}
          >
            🗑 {t('edit.delete')}
          </button>
        </div>
      )}

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleteBusy) setDeleteOpen(false);
        }}
        title={`${t('edit.deleteTitle')} · ${league.name}`}
        footer={
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteBusy}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="pixel-btn pixel-btn-red"
              onClick={confirmDelete}
              disabled={deleteBusy}
            >
              {t('edit.deleteConfirm')}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm font-bold text-navy">{t('edit.deleteTitle')}</p>
          <p className="text-sm text-[#5A4A35]">{t('edit.deleteDesc')}</p>
          {deleteError && (
            <div className="border-2 border-up bg-[#FFE9E8] px-3 py-2 text-sm font-bold text-up">
              {deleteError}
            </div>
          )}
        </div>
      </Modal>
    </form>
  );
}
