'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMock } from '@/lib/mock/MockProvider';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { Modal, useToast } from '@/components/ui';
import {
  CardBackArt,
  CardIcon,
  RobotAvatar,
  UserAvatar,
} from '@/components/PixelSprite';
import {
  CardEffectOverlay,
  type OverlayPayload,
  type PeekHolding,
} from '@/components/CardEffectOverlay';
import {
  CARD_CODES,
  CARD_META,
  MOCK_CARD_DAY,
  formatKstDateTime,
  type CardCode,
  type CardSlot,
} from '@/lib/mock/data';
import { CountUpPct, CountUpWon, CrownIcon } from '@/components/Juice';
import { TmDayTimer } from '@/components/TmDayTimer';

function addDays(dateStr: string, days: number) {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatDateTimeShort(iso: string) {
  return formatKstDateTime(iso);
}

/** D-108: 카드 선택·사용 마감 시각(ms). 일반은 카드 하루 D+1 15:00 KST, 타임머신은 가상 하루의 1/3 */
function cardDeadlineMs(league: {
  leagueType: 'live' | 'time_machine';
  tmDayMinutes?: number;
  startedAt?: string | null;
}, cardDay: string | null): number | null {
  if (league.leagueType === 'time_machine') {
    if (!league.startedAt || !league.tmDayMinutes) return null;
    const start = Date.parse(league.startedAt);
    if (!Number.isFinite(start)) return null;
    const len = league.tmDayMinutes * 60 * 1000;
    const seq = Math.floor((Date.now() - start) / len) + 1;
    return start + (seq - 1) * len + len / 3;
  }
  if (!cardDay) return null;
  const t = Date.parse(`${addDays(cardDay, 1)}T15:00:00+09:00`);
  return Number.isFinite(t) ? t : null;
}

function formatRemain(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export default function LeagueDetailPage() {
  const params = useParams<{ id: string }>();
  const leagueId = typeof params?.id === 'string' ? params.id : '';
  const {
    state,
    hydrated,
    isLive,
    currentUser,
    getLeague,
    getTheme,
    getStock,
    getMembers,
    getMember,
    getUser,
    getRanking,
    getCardState,
    getActiveEffects,
    ensureCards,
    pickCard,
    pickCards,
    useCard,
    resetCards,
    closeLeagueByOwner,
    startTmLeague,
    advanceTm,
    addBots,
    removeBot,
    readyTm,
    tmReadyStatus,
  } = useMock();
  const { t, formatWon, formatPct, changeClass } = useI18n();
  const { showToast } = useToast();

  const [overlay, setOverlay] = useState<OverlayPayload | null>(null);
  const [targetSlot, setTargetSlot] = useState<number | null>(null);
  const [testMode, setTestMode] = useState<'use' | 'receive'>('use');
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [origin, setOrigin] = useState('');
  const [selectedSlots, setSelectedSlots] = useState<number[]>([]);
  const [picking, setPicking] = useState(false);
  const [addingBots, setAddingBots] = useState(false);
  const [removingBot, setRemovingBot] = useState<string | null>(null);
  const [startingTm, setStartingTm] = useState(false);
  // D-108: 타임머신 준비 완료(Ready) 상태·틱
  const [readyBusy, setReadyBusy] = useState(false);
  const [myReady, setMyReady] = useState(false);
  const [tmStatus, setTmStatus] = useState<{
    seq?: number;
    need?: number;
    ready?: number;
    allDone?: boolean;
    baseDate?: string | null;
  } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const lastSeqRef = useRef<number | null>(null);
  // D-108 보완: 타임머신 1/3 정산 요청을 (리그, 카드 하루)마다 한 번만 보내기 위한 키
  const tmSettledRef = useRef<string | null>(null);
  // D-111: 결과 공유 카드(마감 리그) — 미리보기·공유·이미지 저장
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareBlob, setShareBlob] = useState<Blob | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const shareUrlRef = useRef<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    return () => {
      if (shareUrlRef.current) URL.revokeObjectURL(shareUrlRef.current);
    };
  }, []);

  const deleted = state.deletedLeagueIds.includes(leagueId);
  const league = getLeague(leagueId);

  const leagueStatus = league?.status;
  const leagueType = league?.leagueType;

  useEffect(() => {
    if (!hydrated || leagueStatus !== 'active') return undefined;
    if (isLive && leagueType === 'time_machine') {
      // 타임머신: advance_tm(리그 행 FOR UPDATE)이 끝난 뒤 카드 배분을 요청해 draw_cards와의 교착을 막는다
      let cancelled = false;
      (async () => {
        try {
          await advanceTm(leagueId);
        } finally {
          if (!cancelled) await ensureCards(leagueId);
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    void ensureCards(leagueId);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, leagueId, leagueStatus, leagueType, ensureCards, currentUser.id, isLive, advanceTm]);

  // 타임머신: 화면 진입·가상 날짜 진행 시 advance_tm으로 봇 매매·카드·자동 마감을 반영
  useEffect(() => {
    if (!hydrated || !isLive || !league) return undefined;
    if (league.leagueType !== 'time_machine' || league.status === 'scheduled' || league.closedAt) {
      return undefined;
    }
    void advanceTm(leagueId);
    const timer = window.setInterval(() => {
      void advanceTm(leagueId);
    }, 15000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, isLive, leagueId, league?.leagueType, league?.status, league?.closedAt, advanceTm]);

  // D-108: 마감 카운트다운·준비 상태를 시간 흐름에 맞춰 갱신(타임머신 1/3 정산을 빨리 감지하려고 5초)
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  // D-108: 타임머신은 몇 초 간격으로 준비 상태만 가볍게 확인해 다음 가상일 전환을 반영
  useEffect(() => {
    if (!hydrated || !isLive || !league) return undefined;
    if (league.leagueType !== 'time_machine' || league.status !== 'active') return undefined;
    let cancelled = false;
    const poll = async () => {
      const st = await tmReadyStatus(leagueId);
      if (cancelled || !st || st.active === false) return;
      setTmStatus(st);
      if (lastSeqRef.current !== null && st.seq != null && st.seq !== lastSeqRef.current) {
        lastSeqRef.current = st.seq;
        setMyReady(false);
        void advanceTm(leagueId);
      } else if (lastSeqRef.current === null && st.seq != null) {
        lastSeqRef.current = st.seq;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, isLive, leagueId, league?.leagueType, league?.status, tmReadyStatus, advanceTm]);

  // D-108 보완: 타임머신 가상일 1/3 마감이 지나면 서버에 일괄 정산을 요청하고 상태를 다시 읽는다
  useEffect(() => {
    if (!hydrated || !isLive || !league) return undefined;
    if (league.leagueType !== 'time_machine' || league.status !== 'active') return undefined;
    const cardDay = getCardState(leagueId)?.cardDay ?? null;
    const deadline = cardDeadlineMs(league, cardDay);
    if (deadline == null || nowTick < deadline) return undefined;
    const key = `${leagueId}:${cardDay ?? ''}`;
    if (tmSettledRef.current === key) return undefined;
    tmSettledRef.current = key;
    let cancelled = false;
    (async () => {
      try {
        const { getSupabaseBrowserClient } = await import('@/lib/supabase/client');
        const sb = getSupabaseBrowserClient();
        const { data } = await sb.auth.getSession();
        const token = data.session?.access_token ?? null;
        if (!token) return;
        const res = await fetch(`/api/leagues/${encodeURIComponent(leagueId)}/settle-tm`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && !cancelled) await advanceTm(leagueId);
      } catch {
        tmSettledRef.current = null;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, isLive, leagueId, league?.leagueType, league?.status, nowTick, getCardState, advanceTm]);

  // D-117·D-118: 타임머신 하루 경계(00:00)에 advance_tm을 즉시 호출하고, 새 가상일 카드·준비 상태를 바로 반영한다
  const handleTmDayEnd = useCallback(() => {
    if (!isLive) return;
    void (async () => {
      await advanceTm(leagueId);
      const st = await tmReadyStatus(leagueId);
      if (st) {
        if (st.seq != null && lastSeqRef.current !== null && st.seq !== lastSeqRef.current) {
          setMyReady(false);
        }
        if (st.seq != null) lastSeqRef.current = st.seq;
        setTmStatus(st);
      }
    })();
  }, [advanceTm, isLive, leagueId, tmReadyStatus]);

  const ranking = useMemo(() => getRanking(leagueId), [getRanking, leagueId, state.members, state.orders, state.stocks, state.currentUserId]);  const me = ranking.find((r) => r.isMe);
  const theme = league ? getTheme(league.themeId) : undefined;
  const members = league ? getMembers(league.id) : [];
  const cardState = getCardState(leagueId);
  // D-118: 카드 하루가 바뀌면 이전 날 선택 표시(selectedSlots)를 비운다
  const cardDayForReset = cardState?.cardDay ?? '';
  useEffect(() => {
    setSelectedSlots([]);
  }, [cardDayForReset]);
  const tmToday =
    league?.leagueType === 'time_machine' && league.status === 'active'
      ? cardState?.cardDay ?? Object.values(state.tmPriceMap?.[leagueId] ?? {})[0]?.baseDate ?? null
      : null;
  const myEffects = getActiveEffects(leagueId);

  const todayCardDay = cardState?.cardDay ?? MOCK_CARD_DAY;
  const cardHandlers = useMemo(() => {
    const todayEvents = state.events.filter(
      (e) => e.leagueId === leagueId && e.cardDay === todayCardDay,
    );
    return {
      sameTargetUsed: (targetUserId: string, code: CardCode) => {
        if (code === 'peek') return 0;
        return todayEvents.filter(
          (e) =>
            (e.kind === 'applied' || e.kind === 'blocked') &&
            e.actorUserId === currentUser.id &&
            e.targetUserId === targetUserId,
        ).length;
      },
    };
  }, [state.events, leagueId, currentUser.id, todayCardDay]);

  // D-111: 결과 공유 카드 로더 — 조건부 조기 반환보다 위에서 훅 호출 순서를 고정한다(React #310 방지)
  const loadShareCard = useCallback(async () => {
    if (shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    try {
      let token: string | null = null;
      if (isLive) {
        const { getSupabaseBrowserClient } = await import('@/lib/supabase/client');
        const sb = getSupabaseBrowserClient();
        const { data } = await sb.auth.getSession();
        token = data.session?.access_token ?? null;
      }
      const res = await fetch(`/api/share/${encodeURIComponent(leagueId)}`, {
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        setShareError(
          res.status === 409
            ? t('league.shareNotClosed')
            : res.status === 401 || res.status === 403
              ? t('league.shareForbidden')
              : t('league.shareError'),
        );
        return;
      }
      const blob = await res.blob();
      if (shareUrlRef.current) URL.revokeObjectURL(shareUrlRef.current);
      const url = URL.createObjectURL(blob);
      shareUrlRef.current = url;
      setShareBlob(blob);
      setShareUrl(url);
    } catch {
      setShareError(t('league.shareError'));
    } finally {
      setShareBusy(false);
    }
  }, [isLive, leagueId, shareBusy, t]);

  if (!hydrated) {
    return <div className="pixel-panel p-8 text-center text-[#6B5A42]">···</div>;
  }

  if (deleted) {
    return (
      <div className="pixel-panel mx-auto max-w-lg p-8 text-center">
        <div className="mb-3 flex justify-center">
          <RobotAvatar size={58} />
        </div>
        <h1 className="font-display text-xl font-bold text-navy">{t('league.deleted')}</h1>
        <Link href="/" className="pixel-btn mt-4">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }

  if (!league) {
    return (
      <div className="pixel-panel mx-auto max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{t('league.notFound')}</h1>
        <Link href="/" className="pixel-btn mt-4">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }

  const myMember = getMember(leagueId);
  if (!myMember) {
    return (
      <div className="pixel-panel mx-auto max-w-lg space-y-3 p-8 text-center">
        <h1 className="font-display text-xl font-bold text-navy">{league.name}</h1>
        {league.status === 'scheduled' ? (
          <>
            <p className="text-sm text-[#5A4A35]">{t('join.desc', { code: league.inviteCode })}</p>
            <Link href={`/join/${league.inviteCode}`} className="pixel-btn">
              {t('join.enter', { name: league.name })}
            </Link>
          </>
        ) : (
          <p className="text-sm text-[#5A4A35]">{t('trade.err.closed')}</p>
        )}
        <Link href="/" className="pixel-btn pixel-btn-cream">
          {t('common.backLobby')}
        </Link>
      </div>
    );
  }
  if (!me) return null;

  const pickedCount = cardState ? cardState.slots.filter((s) => s.picked).length : 0;
  const isOwner = league.ownerId === currentUser.id;
  // D-108: 선택·사용 마감 시각과 남은 시간
  const deadlineMs = cardDeadlineMs(league, cardState?.cardDay ?? null);
  const cardClosed = deadlineMs != null && nowTick >= deadlineMs;
  const cardRemainMs = deadlineMs != null ? deadlineMs - nowTick : null;

  const handleReady = async () => {
    if (readyBusy) return;
    setReadyBusy(true);
    try {
      const res = await readyTm(leagueId);
      if (!res.ok) {
        showToast(t('league.readyFailed'));
        return;
      }
      setMyReady(true);
      const st = await tmReadyStatus(leagueId);
      if (st) setTmStatus(st);
      if (res.advanced) showToast(t('league.readyAdvanced'));
      else showToast(t('league.readyWaiting'));
    } finally {
      setReadyBusy(false);
    }
  };
  // D-105·D-113: 참가 슬롯 6칸 (실제 참가자 사람·대기 방에서 넣은 봇 + 빈 자리). 자동 합류 예정 봇은 없다
  const emptySeatCount = Math.max(0, 6 - members.length);

  const handleAddBots = async (count: number) => {
    if (addingBots) return;
    setAddingBots(true);
    try {
      const res = await addBots(leagueId, count);
      if (res.ok) {
        if ((res.added ?? 0) > 0) showToast(t('league.botAdded', { n: res.added ?? 0 }));
        else showToast(t('league.botFull'));
      } else if (res.error === 'not_owner') {
        showToast(t('edit.err.not_owner'));
      } else if (res.error === 'not_scheduled') {
        showToast(t('edit.err.not_scheduled'));
      } else {
        showToast(t('league.botAddFailed'));
      }
    } finally {
      setAddingBots(false);
    }
  };
  const handleRemoveBot = async (botUserId: string) => {
    if (removingBot) return;
    setRemovingBot(botUserId);
    try {
      const res = await removeBot(leagueId, botUserId);
      if (res.ok) {
        showToast(t('league.botRemoved'));
      } else if (res.error === 'not_owner') {
        showToast(t('edit.err.not_owner'));
      } else if (res.error === 'not_scheduled') {
        showToast(t('edit.err.not_scheduled'));
      } else {
        showToast(t('league.botRemoveFailed'));
      }
    } finally {
      setRemovingBot(null);
    }
  };
  const inviteLink = origin ? `${origin}/join/${league.inviteCode}` : `/join/${league.inviteCode}`;
  const deleteDate =
    league.status === 'closed'
      ? addDays(league.closedAt || league.endDate || '2026-12-29', 30)
      : null;

  const copyText = async (text: string, toastKey: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t(toastKey));
    } catch {
      showToast(t('league.copyFail'));
    }
  };

  const cardErrMessage = (error?: string) => {
    if (!error) return t('cardErr.unknown');
    if (error === 'pick_limit') return t('cardErr.pick_limit', { n: league.cardsPerDay });
    const key = `cardErr.${error}`;
    const msg = t(key);
    return msg === key ? t('cardErr.unknown') : msg;
  };

  const toastPickedCards = (cards: { slot: number; cardCode: CardCode }[]) => {
    for (const c of cards) {
      showToast(t('league.cardPicked', { name: t(`card.${c.cardCode}.name`) }));
    }
    if (cards.some((c) => c.cardCode === 'shield')) {
      setTimeout(() => showToast(t('league.shieldOn')), 1000);
    }
  };

  const handlePick = async (slot: CardSlot) => {
    if (slot.picked || picking) return;
    if (cardClosed) {
      showToast(t('cardErr.card_closed'));
      return;
    }
    if (isLive) {
      // 실연동: pick_cards(p_slots)는 하루 한 번 N장을 한꺼번에 확정한다 → 선택 후 확인
      if (pickedCount > 0) return;
      setSelectedSlots((prev) => {
        if (prev.includes(slot.slot)) return prev.filter((s) => s !== slot.slot);
        if (prev.length >= league.cardsPerDay) return prev;
        return [...prev, slot.slot];
      });
      return;
    }
    const res = await pickCard(leagueId, slot.slot);
    if (res.ok && res.cardCode) {
      toastPickedCards([{ slot: slot.slot, cardCode: res.cardCode }]);
    } else {
      showToast(cardErrMessage(res.error));
    }
  };

  const confirmPick = async () => {
    if (!isLive || picking || selectedSlots.length === 0) return;
    setPicking(true);
    try {
      const res = await pickCards(leagueId, selectedSlots);
      if (res.ok) {
        const cards = res.cards ?? [];
        setSelectedSlots([]);
        if (cards.length > 0) toastPickedCards(cards);
      } else {
        showToast(cardErrMessage(res.error));
      }
    } finally {
      setPicking(false);
    }
  };

  const openTargetModal = (slotNum: number) => {
    setTargetSlot(slotNum);
  };

  const peekHoldingsFor = (targetUserId: string): PeekHolding[] => {
    const targetMember = getMember(leagueId, targetUserId);
    if (!targetMember) return [];
    return targetMember.holdings.map((h) => ({
      name: getStock(h.stockId, leagueId)?.name ?? h.stockId,
      quantity: h.quantity,
    }));
  };

  const handleUseOn = async (targetUserId: string) => {
    if (targetSlot == null) return;
    if (cardClosed) {
      showToast(t('cardErr.card_closed'));
      return;
    }
    const slot = cardState?.slots.find((s) => s.slot === targetSlot);
    if (!slot) return;
    const res = await useCard(leagueId, targetSlot, targetUserId);
    if (!res.ok) {
      showToast(cardErrMessage(res.error));
      return;
    }
    const targetUser = getUser(targetUserId);
    const botSuffix = targetUser?.isBot ? ` [${t('common.bot')}]` : '';
    const code = res.cardCode ?? slot.cardCode;
    setOverlay({
      id: Date.now(),
      cardCode: code,
      mode: 'use',
      fromName: currentUser.nickname,
      targetName: `${targetUser?.nickname ?? ''}${botSuffix}`,
      blocked: res.blocked,
      lockedStockName: res.lockedStockName,
      peekHoldings: code === 'peek' ? peekHoldingsFor(targetUserId) : undefined,
      peekTargetName: targetUser?.nickname,
    });
    setTargetSlot(null);
  };

  const runTest = (code: CardCode) => {
    const opponents = ranking.filter((r) => !r.isMe);
    const firstOpponent = opponents[0];
    if (testMode === 'use') {
      const botSuffix = firstOpponent?.user.isBot ? ` [${t('common.bot')}]` : '';
      setOverlay({
        id: Date.now(),
        cardCode: code,
        mode: 'test',
        fromName: currentUser.nickname,
        targetName: code === 'shield' ? currentUser.nickname : `${firstOpponent?.user.nickname ?? ''}${botSuffix}`,
        lockedStockName:
          code === 'stock_lock'
            ? getStock(firstOpponent?.member.holdings[0]?.stockId ?? '', leagueId)?.name ?? '삼성전자'
            : undefined,
        peekHoldings:
          code === 'peek' && firstOpponent
            ? peekHoldingsFor(firstOpponent.member.userId)
            : undefined,
        peekTargetName: firstOpponent?.user.nickname,
      });
    } else {
      setOverlay({
        id: Date.now(),
        cardCode: code,
        mode: 'receive',
        fromName: firstOpponent ? `${firstOpponent.user.nickname}${firstOpponent.user.isBot ? ` [${t('common.bot')}]` : ''}` : '상대',
        targetName: currentUser.nickname,
        blocked: false,
        lockedStockName: code === 'stock_lock' ? '삼성전자' : undefined,
      });
    }
  };

  const targetSlotData = targetSlot != null ? cardState?.slots.find((s) => s.slot === targetSlot) : null;
  const targetOpponents = ranking.filter((r) => !r.isMe);

  const handleCloseByOwner = async () => {
    const res = await closeLeagueByOwner(leagueId);
    setCloseConfirm(false);
    if (res.ok) showToast(t('league.closeDone'));
    else showToast(t(res.error === 'not_owner' ? 'edit.err.not_owner' : 'league.closedMsg'));
  };

  const openShare = () => {
    setShareOpen(true);
    if (!shareUrl) void loadShareCard();
  };

  const shareFileName = `ape-wars-${league.name.replace(/[^\p{L}\p{N}_-]+/gu, '-')}-${league.closedAt?.slice(0, 10) ?? league.endDate ?? 'result'}.png`;

  const saveShareImage = () => {
    if (!shareBlob || !shareUrl) return;
    const a = document.createElement('a');
    a.href = shareUrl;
    a.download = shareFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(t('league.shareSaved'));
  };

  const shareImage = async () => {
    if (!shareBlob) return;
    const file = new File([shareBlob], shareFileName, { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    try {
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: t('league.shareTitle') });
      } else if (nav.share) {
        await nav.share({ title: t('league.shareTitle'), url: window.location.href });
      } else {
        saveShareImage();
      }
    } catch {
      // 사용자가 공유를 취소한 경우는 오류로 보지 않는다
    }
  };

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof (navigator as Navigator).share === 'function';

  const handleStartTm = async () => {
    if (startingTm) return;
    setStartingTm(true);
    try {
      const res = await startTmLeague(leagueId);
      if (res.ok) showToast(t('league.startTmDone'));
      else showToast(res.error === 'history_failed' ? t('new.historyError') : t('league.startTmFailed'));
    } finally {
      setStartingTm(false);
    }
  };

  const statusBadgeClass =
    league.status === 'active'
      ? 'pixel-badge-red'
      : league.status === 'scheduled'
        ? 'pixel-badge-gold'
        : 'pixel-badge-navy';

  return (
    <div className="space-y-4">
      {/* Top summary row */}
      <div className="grid gap-4 lg:grid-cols-[1.44fr_1fr]">
        <div className="space-y-4">
          {/* My ranking summary */}
          <section className="pixel-panel p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="mr-1 font-display text-xl font-bold text-navy sm:text-2xl">
                  {league.name}
                </h1>
                <span className={`pixel-badge ${statusBadgeClass}`}>{t(`status.${league.status}`)}</span>
                <span className="pixel-badge pixel-badge-cream">{t(`type.${league.leagueType}`)}</span>
                {theme && (
                  <span className="pixel-badge pixel-badge-gold">{theme.name}</span>
                )}
              </div>
              <div className="font-pixel text-[11px] text-[#6B5A42]">
                {t('league.myRank', { rank: me.rank, total: ranking.length })}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
              <CountUpWon
                value={me.total}
                className="font-display text-[26px] font-bold text-up sm:text-[34px]"
              />
              <CountUpPct
                value={me.returnPct}
                className={`font-display text-xl font-bold sm:text-2xl ${changeClass(me.returnPct)}`}
              />
              <span className="mb-1 font-pixel text-[11px] text-[#6B5A42]">
                {league.status === 'closed' ? t('league.finalRanking') : t('league.totalAsset')}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 font-pixel text-[11px] text-[#6B5A42]">
              <span>
                {t('league.initialCash')}: {formatWon(league.initialCash)}
              </span>
              <span>·</span>
              <span>{t('league.settingsSummary', { n: league.cardsPerDay, limit: league.sameTargetLimit, nearby: league.nearbyCount })}</span>
            </div>
            {league.editedAt && (
              <div className="mt-2 inline-flex border-2 border-[#B8860B] bg-[#FFF3C4] px-2 py-1 font-pixel text-[11px] font-bold text-[#7A5A18]">
                ✎ {t('league.edited', { date: formatDateTimeShort(league.editedAt) })}
              </div>
            )}
            {league.leagueType === 'time_machine' && league.status === 'active' && tmToday && (
              <div className="mt-2 inline-flex border-2 border-[#3A2C18] bg-[#EBF5FF] px-2 py-1 font-pixel text-[11px] font-bold text-[#0369A1]">
                🗓 {t('league.tmToday', { date: tmToday })}
              </div>
            )}
            {league.status === 'scheduled' && (
              <div className="mt-3 border-2 border-[#B99A5B] bg-[#FDF1D7] px-3 py-2 text-sm">
                <div className="font-bold text-navy">
                  {t('league.startPending', {
                    date:
                      league.leagueType === 'live'
                        ? league.startDate ?? ''
                        : `${league.tmStartDate ?? ''} (${league.tmTradingDays}${t('common.days')})`,
                  })}
                </div>
                {/* D-105(2안): 6칸 도트 참가 슬롯 그리드 — 나 1 + 봇/빈 자리 5 */}
                <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6" aria-label={t('league.members')}>
                  {members.map((m) => {
                    const u = getUser(m.userId);
                    const isBot = !!u?.isBot;
                    const isMeSlot = m.userId === currentUser.id;
                    return (
                      <div
                        key={m.id}
                        className={`flex min-w-0 flex-col items-center gap-0.5 border-2 px-1 py-1.5 ${
                          isBot
                            ? 'border-dashed border-[#38BDF8] bg-[#EFF8FF]'
                            : 'border-[#B8860B] bg-[#FFF3C4] shadow-[2px_2px_0_0_#B8860B]'
                        }`}
                      >
                        {isBot ? <RobotAvatar size={30} /> : <UserAvatar avatarKey={u?.avatarKey} size={30} />}
                        <span className="w-full truncate text-center font-pixel text-[10px] font-bold text-navy">
                          {u?.nickname ?? '?'}
                        </span>
                        <span className="flex min-h-[16px] items-center gap-1">
                          {isBot && (
                            <span className="pixel-badge pixel-badge-blue px-1 py-0 text-[9px]">
                              BOT
                            </span>
                          )}
                          {isMeSlot && (
                            <span className="font-pixel text-[9px] font-bold text-[#8A6A1F]">
                              ({t('common.me')})
                            </span>
                          )}
                        </span>
                        {isBot && isOwner && league.status === 'scheduled' && (
                          <button
                            type="button"
                            disabled={removingBot === m.userId}
                            onClick={() => void handleRemoveBot(m.userId)}
                            aria-label={t('league.botRemove')}
                            title={t('league.botRemove')}
                            className="mt-0.5 border border-[#B91C1C] bg-[#FFF1F0] px-1 py-0.5 font-pixel text-[9px] font-bold text-[#B91C1C] hover:bg-[#FFE0DE] disabled:opacity-50"
                          >
                            × {t('league.botRemove')}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {Array.from({ length: emptySeatCount }).map((_, i) =>
                    isOwner && league.status === 'scheduled' ? (
                      <button
                        key={`empty-${i}`}
                        type="button"
                        disabled={addingBots}
                        onClick={() => void handleAddBots(1)}
                        aria-label={t('league.botAdd')}
                        title={t('league.botAdd')}
                        className="flex min-h-[72px] min-w-0 flex-col items-center justify-center gap-0.5 border-2 border-dashed border-[#B8AE9A] bg-[#F5EFE0] px-1 py-1.5 font-pixel text-[10px] text-[#8A7A62] hover:border-[#5B8EC9] hover:bg-[#EFF8FF] hover:text-[#0369A1] disabled:opacity-50"
                      >
                        <span className="text-base leading-none">＋</span>
                        <span>{t('league.botAdd')}</span>
                      </button>
                    ) : (
                      <div
                        key={`empty-${i}`}
                        className="flex min-h-[72px] min-w-0 flex-col items-center justify-center gap-0.5 border-2 border-dashed border-[#B8AE9A] bg-[#F5EFE0] px-1 py-1.5 font-pixel text-[10px] text-[#8A7A62]"
                      >
                        {t('league.emptySeat')}
                      </div>
                    ),
                  )}
                </div>
                {members.length <= 1 && (
                  <div className="mt-1 text-[#8A6A1F]">🎟 {t('league.inviteShare')}</div>
                )}
                {/* D-114: 슬롯 아래 별도 `봇 추가`·`남은 자리 채우기` 버튼은 제거 — 빈 자리 슬롯 `＋ 봇 추가` 클릭으로만 1명씩 추가한다 */}
                <div className="mt-2 flex flex-wrap gap-2">
                  {isOwner && league.leagueType === 'time_machine' && (
                    <button
                      type="button"
                      className="pixel-btn pixel-btn-blue pixel-btn-sm"
                      disabled={startingTm}
                      onClick={() => void handleStartTm()}
                    >
                      🚀 {startingTm ? '···' : t('league.startTm')}
                    </button>
                  )}
                  {isOwner && (
                    <Link href={`/leagues/${league.id}/edit`} className="pixel-btn pixel-btn-sm">
                      ✎ {t('league.edit')}
                    </Link>
                  )}
                  <Link href={`/leagues/${league.id}/trade`} className="pixel-btn pixel-btn-navy pixel-btn-sm">
                    {t('nav.trade')} →
                  </Link>
                </div>
              </div>
            )}
            {league.status === 'active' && isOwner && (
              <div className="mt-3">
                <button type="button" className="pixel-btn pixel-btn-red pixel-btn-sm" onClick={() => setCloseConfirm(true)}>
                  ⏹ {t('league.closeByOwner')}
                </button>
              </div>
            )}
            {league.status === 'closed' && (
              <div className="mt-3 border-2 border-[#1B243B] bg-[#E7EAF3] px-3 py-2 text-sm">
                <div className="font-bold text-navy">
                  🏁 {t('league.finalRanking')} ·{' '}
                  {t(
                    league.closedReason === 'admin'
                      ? 'league.closedReason.admin'
                      : league.closedReason === 'owner'
                        ? 'league.closedReason.owner'
                        : 'league.closedReason.auto',
                  )}
                </div>
                {league.closedAt && (
                  <div className="mt-0.5 font-pixel text-[11px] text-[#5A4A35]">
                    {t('league.closedAt', { date: formatDateTimeShort(league.closedAt) })}
                  </div>
                )}
                {deleteDate && (
                  <div className="mt-1 text-xs text-[#8A3A1F]">
                    🗑 {t('league.deleteNotice', { date: deleteDate })}
                  </div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="pixel-btn pixel-btn-navy pixel-btn-sm"
                    onClick={openShare}
                  >
                    🖼 {t('league.shareCard')}
                  </button>
                  <span className="font-pixel text-[10px] text-[#5A4A35]">
                    {t('league.shareNote')}
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* D-117: 타임머신 실시간 시간 경과 — Day N/M·단계 배지·MM:SS·도트 프로그레스 바 */}
          {league.leagueType === 'time_machine' && league.status === 'active' && league.startedAt && (
            <TmDayTimer
              startedAt={league.startedAt}
              dayMinutes={league.tmDayMinutes ?? 5}
              tradingDays={league.tmTradingDays ?? 20}
              dateLabel={tmToday ?? tmStatus?.baseDate ?? null}
              onDayEnd={handleTmDayEnd}
            />
          )}

          {/* Today's cards */}
          {league.status === 'active' && (
            <section className="pixel-panel relative p-4 pt-7 sm:p-5 sm:pt-8">
              <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                <div className="ribbon whitespace-nowrap font-display text-sm sm:text-base">
                  {t('league.todayCards', { n: league.cardsPerDay })}
                </div>
              </div>

              <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                {cardRemainMs != null && !cardClosed && (
                  <span className="pixel-badge pixel-badge-gold">
                    ⏰ {t('league.cardDeadline', { time: formatRemain(cardRemainMs) })}
                  </span>
                )}
                {cardClosed && (
                  <span className="pixel-badge pixel-badge-navy">{t('league.cardClosed')}</span>
                )}
                {league.leagueType === 'time_machine' && (
                  <span className="pixel-badge pixel-badge-cream">
                    🤝 {t('league.readyCount', {
                      ready: tmStatus?.ready ?? 0,
                      need: tmStatus?.need ?? members.filter((m) => !getUser(m.userId)?.isBot).length,
                    })}
                  </span>
                )}
              </div>

              <div className="mt-1 grid grid-cols-5 gap-1.5 sm:gap-3">
                {(cardState?.slots ?? []).map((slot) => {
                  const picked = slot.picked;
                  const code = slot.cardCode;
                  const selected = isLive && selectedSlots.includes(slot.slot);
                  // D-118: 정산 상태 배지 — card_events.draw_id로 내 카드 슬롯과 매칭한다
                  const settleEvent =
                    slot.used && slot.drawId
                      ? state.events
                          .filter(
                            (e) =>
                              e.drawId === slot.drawId &&
                              (e.kind === 'applied' ||
                                e.kind === 'blocked' ||
                                e.kind === 'expired'),
                          )
                          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]
                      : undefined;
                  const settleBlocked = slot.blockedByShield || settleEvent?.kind === 'blocked';
                  const settleApplied = settleEvent?.kind === 'applied';
                  const settleVoided = settleEvent?.kind === 'expired';
                  const settleState = settleBlocked
                    ? 'blocked'
                    : code === 'shield' || code === 'peek'
                      ? 'auto'
                      : settleApplied
                        ? 'applied'
                        : settleVoided
                          ? 'expired'
                          : 'pending';
                  return (
                    <div key={slot.slot} className="flex flex-col items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePick(slot)}
                        disabled={picked || picking}
                        aria-pressed={isLive ? selected : undefined}
                        aria-label={
                          picked
                            ? t(`card.${code}.name`)
                            : t('league.pickHint')
                        }
                        className={`card-slot group relative aspect-[2/3] w-full [perspective:900px] disabled:cursor-default ${
                          selected ? '-translate-y-2' : ''
                        }`}
                      >
                        <div
                          className={`relative h-full w-full ${picked ? '' : 'card-float-on'}`}
                          style={
                            picked ? undefined : { animationDelay: `${(slot.slot % 5) * 0.22}s` }
                          }
                        >
                          {selected && (
                            <div className="pointer-events-none absolute -inset-1 z-10 border-[4px] border-gold shadow-[0_0_0_3px_#1B243B]" />
                          )}
                          <div
                            className={`card-flip relative h-full w-full [transform-style:preserve-3d] ${
                              picked ? 'is-flipped' : ''
                            }`}
                          >
                            {/* back */}
                            <div className="absolute inset-0 overflow-hidden border-[3px] border-[#3A2C18] bg-[#1B2A52] p-1 shadow-[3px_3px_0_0_rgba(58,44,24,0.4)] [backface-visibility:hidden]">
                              <CardBackArt />
                            </div>
                            {/* front */}
                            <div
                              className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 overflow-hidden border-[3px] bg-[#FFF9E8] p-1 shadow-[3px_3px_0_0_rgba(58,44,24,0.4)] [backface-visibility:hidden] [transform:rotateY(180deg)] sm:gap-1 sm:p-2"
                              style={{ borderColor: CARD_META[code].color }}
                            >
                              <CardIcon code={code} size={34} />
                              <div className="text-center font-pixel text-[10px] font-bold leading-tight text-navy sm:text-[12px]">
                                {t(`card.${code}.name`)}
                              </div>
                              <div className="hidden text-center text-[9px] leading-tight text-[#5A4A35] sm:line-clamp-3 sm:block">
                                {t(`card.${code}.desc`)}
                              </div>
                            </div>
                          </div>
                        </div>
                      </button>

                      <div className="flex min-h-[34px] w-full flex-col items-center gap-1">
                        {picked && !slot.used && code !== 'shield' && (
                          <button
                            type="button"
                            className="pixel-btn px-btn pixel-btn-sm min-h-[34px] w-full px-1 py-0.5 text-[11px] sm:text-xs"
                            disabled={cardClosed}
                            onClick={() => openTargetModal(slot.slot)}
                          >
                            {t('league.useCard')}
                          </button>
                        )}
                        {picked && !slot.used && code === 'shield' && (
                          <span className="pixel-badge pixel-badge-gold w-full justify-center text-center text-[10px]">
                            {t('card.shield.name')} ON
                          </span>
                        )}
                        {picked && slot.used && (
                          <span
                            className={`pixel-badge w-full justify-center text-center text-[9px] ${
                              settleState === 'blocked'
                                ? 'pixel-badge-blue'
                                : settleState === 'auto'
                                  ? 'pixel-badge-navy'
                                  : settleState === 'applied'
                                    ? 'pixel-badge-gold'
                                    : settleState === 'expired'
                                      ? 'pixel-badge-navy'
                                      : 'pixel-badge-gold'
                            }`}
                            title={
                              settleState === 'pending' ? t('league.cardPendingHint') : undefined
                            }
                            data-card-settle={settleState}
                          >
                            {settleState === 'blocked'
                              ? t('overlay.blockedTitle')
                              : settleState === 'auto'
                                ? '✓'
                                : settleState === 'applied'
                                  ? t('league.cardApplied')
                                  : settleState === 'expired'
                                    ? t('league.cardVoid')
                                    : `⏳ ${t('league.cardPending')}`}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <span className="pixel-badge pixel-badge-cream">
                  {t('league.pickedCount', { picked: pickedCount, n: league.cardsPerDay })}
                </span>
                {isLive && pickedCount === 0 && (
                  <button
                    type="button"
                    className="pixel-btn pixel-btn-sm"
                    disabled={selectedSlots.length === 0 || picking || cardClosed}
                    onClick={confirmPick}
                  >
                    {t('common.confirm')} ({selectedSlots.length}/{league.cardsPerDay})
                  </button>
                )}
                {pickedCount < league.cardsPerDay && (
                  <span className="font-pixel text-[11px] text-[#6B5A42]">{t('league.pickHint')}</span>
                )}
                {!isLive && pickedCount === 0 && (
                  <button
                    type="button"
                    className="pixel-btn pixel-btn-cream pixel-btn-sm"
                    onClick={() => {
                      void resetCards(leagueId);
                      showToast(t('league.dealAgainToast'));
                    }}
                  >
                    ↻ {t('league.dealAgain')}
                  </button>
                )}
              </div>

              {/* Probability disclosure */}
              <div className="pixel-inset mt-3 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-pixel text-[11px] font-bold text-navy">
                    {t('league.probTitle')}
                  </span>
                  <span className="font-pixel text-[10px] text-[#6B5A42]">{t('league.refreshHint')}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {state.cardTypes
                    .filter((c) => c.isEnabled)
                    .map((c) => (
                      <span key={c.code} className="pixel-chip bg-cream">
                        <CardIcon code={c.code} size={18} />
                        <span className="font-pixel text-[11px]">
                          {t(`card.${c.code}.name`)} <b>{c.probability}%</b>
                        </span>
                      </span>
                    ))}
                </div>
              </div>
            </section>
          )}

          {/* D-108: 타임머신 준비 완료(Ready) */}
          {league.status === 'active' && league.leagueType === 'time_machine' && (
            <section className="pixel-panel p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display font-bold text-navy">🤝 {t('league.readyTitle')}</div>
                  <div className="text-xs text-[#6B5A42]">{t('league.readyDesc')}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="pixel-badge pixel-badge-cream">
                    {t('league.readyCount', {
                      ready: tmStatus?.ready ?? 0,
                      need: tmStatus?.need ?? members.filter((m) => !getUser(m.userId)?.isBot).length,
                    })}
                  </span>
                  <button
                    type="button"
                    className="pixel-btn pixel-btn-navy pixel-btn-sm"
                    disabled={readyBusy || myReady}
                    onClick={() => void handleReady()}
                  >
                    {myReady ? `✓ ${t('league.readyDone')}` : `🤝 ${t('league.readyButton')}`}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Card test & effects (active only) */}
          {league.status === 'active' && (
            <section className="pixel-panel p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-display font-bold text-navy">✨ {t('league.cardTestTitle')}</div>
                  <div className="text-xs text-[#6B5A42]">{t('league.cardTestDesc')}</div>
                </div>
                <div className="flex gap-1">
                  {(['use', 'receive'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTestMode(m)}
                      className={`min-h-[40px] border-2 border-[#3A2C18] px-2.5 text-xs font-bold ${
                        testMode === m ? 'bg-gold text-navy' : 'bg-[#FDF1D7] text-[#5A4A35]'
                      }`}
                    >
                      {t(m === 'use' ? 'league.modeUse' : 'league.modeReceive')}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {CARD_CODES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => runTest(code)}
                    className="flex min-h-[76px] flex-col items-center justify-center gap-1 border-[3px] border-[#3A2C18] bg-[#FFFDF5] px-1 py-2 shadow-[0_3px_0_0_#B99A5B] hover:-translate-y-0.5 hover:bg-[#FFF3C4] active:translate-y-0.5"
                    style={{ borderBottomColor: '#3A2C18' }}
                  >
                    <CardIcon code={code} size={36} />
                    <span className="font-pixel text-[10px] font-bold leading-tight text-navy">
                      {t(`card.${code}.name`)}
                    </span>
                  </button>
                ))}
              </div>

              <div className="pixel-divider my-4" />

              <div className="font-display text-sm font-bold text-navy">
                ⚡ {t('league.todayEffects')}
              </div>
              {myEffects.length === 0 ? (
                <div className="mt-1 text-xs text-[#6B5A42]">{t('league.effectsEmpty')}</div>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {myEffects.map((eff) => {
                    const from = getUser(eff.fromUserId);
                    const isShield = eff.cardCode === 'shield';
                    return (
                      <li
                        key={eff.id}
                        className="flex flex-wrap items-center gap-2 border-2 border-[#B99A5B] bg-[#FDF1D7] px-2 py-1.5 text-sm"
                      >
                        <CardIcon code={eff.cardCode} size={22} />
                        <span className="font-bold text-navy">{t(`card.${eff.cardCode}.name`)}</span>
                        <span className="text-xs text-[#5A4A35]">
                          {isShield
                            ? t('league.shieldReady', { n: 1 })
                            : t('league.effectFrom', { name: from?.nickname ?? '?' })}
                        </span>
                        <span className="ml-auto font-pixel text-[10px] text-[#8A6A1F]">
                          {t('league.effectsExpire')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>

        {/* Right column: ranking + info */}
        <div className="space-y-4">
          <section className="pixel-panel p-4 sm:p-5">
            <div className="mb-2 flex items-center gap-2">
              <span className="font-display text-lg font-bold text-navy">
                🏆 {t('league.returnRanking')}
              </span>
              {league.status === 'closed' && (
                <span className="pixel-badge pixel-badge-navy">{t('league.finalRanking')}</span>
              )}
            </div>
            <ol className="space-y-1.5">
              {ranking.map((row) => {
                const highlight = row.isMe;
                return (
                  <li
                    key={row.member.id}
                    className={`flex items-center gap-2 border-2 px-2 py-1.5 ${
                      highlight
                        ? 'border-[#B8860B] bg-[#FFF3C4] shadow-[2px_2px_0_0_#B8860B]'
                        : 'border-transparent border-b-[#D8C79E]'
                    }`}
                  >
                    <RankMark rank={row.rank} />
                    {row.user.isBot ? <RobotAvatar size={34} /> : <UserAvatar avatarKey={row.user.avatarKey} size={34} />}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1 font-bold text-navy">
                        <span className="truncate">{row.user.nickname}</span>
                        {highlight && (
                          <span className="font-pixel text-xs text-[#8A6A1F]">
                            ({t('common.me')})
                          </span>
                        )}
                        {row.user.isBot && (
                          <span className="pixel-badge pixel-badge-blue text-[10px]">
                            [{t('common.bot')}]
                          </span>
                        )}
                      </div>
                      {row.user.isBot && row.user.botStrategy && (
                        <div className="font-pixel text-[10px] text-[#6B5A42]">
                          {t(`league.botStrategy.${row.user.botStrategy}`)}
                        </div>
                      )}
                      {league.status !== 'scheduled' && (
                        <div className="font-pixel text-[10px] text-[#6B5A42]">
                          {formatWon(row.total)}
                        </div>
                      )}
                    </div>
                    <span className={`font-display text-lg font-bold ${changeClass(row.returnPct)}`}>
                      {league.status === 'scheduled' ? '—' : formatPct(row.returnPct)}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="pixel-panel space-y-2 p-4 sm:p-5">
            <div className="font-display text-lg font-bold text-navy">📋 {t('league.info')}</div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.period')}</dt>
              <dd className="font-bold text-navy">
                {league.leagueType === 'live'
                  ? `${league.startDate} ~ ${league.endDate}`
                  : t('league.tmPeriod', {
                      start: league.tmStartDate ?? '',
                      days: league.tmTradingDays ?? 0,
                      min: league.tmDayMinutes ?? 0,
                    })}
              </dd>
              <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.status')}</dt>
              <dd>
                <span className={`pixel-badge ${statusBadgeClass}`}>{t(`status.${league.status}`)}</span>
              </dd>
              <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.members')}</dt>
              <dd className="font-bold text-navy">{members.length} / 6</dd>
              <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.initialCash')}</dt>
              <dd className="font-bold text-navy">{formatWon(league.initialCash)}</dd>
              <dt className="font-pixel text-[11px] text-[#6B5A42]">{t('league.inviteCode')}</dt>
              <dd>
                <span className="inline-block border-2 border-[#3A2C18] bg-gold px-2 py-0.5 font-display font-bold tracking-widest text-navy">
                  {league.inviteCode}
                </span>
              </dd>
            </dl>
            <div className="pixel-inset p-2 font-pixel text-[10px] break-all text-[#5A4A35]">
              {inviteLink}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="pixel-btn pixel-btn-sm"
                onClick={() => copyText(league.inviteCode, 'league.codeCopied')}
              >
                📋 {t('league.copyCode')}
              </button>
              <button
                type="button"
                className="pixel-btn pixel-btn-navy pixel-btn-sm"
                onClick={() =>
                  copyText(
                    `${window.location.origin}/join/${league.inviteCode}`,
                    'league.linkCopied',
                  )
                }
              >
                🔗 {t('league.copyLink')}
              </button>
            </div>
            <div className="pt-1 text-[11px] text-[#6B5A42]">{t('trade.priceNote')}</div>
          </section>
        </div>
      </div>

      {/* Target modal */}
      <Modal
        open={targetSlot != null && targetSlotData != null}
        onClose={() => setTargetSlot(null)}
        title={
          targetSlotData
            ? `${t('league.chooseTarget')} · ${t(`card.${targetSlotData.cardCode}.name`)}`
            : t('league.chooseTarget')
        }
      >
        {targetSlotData && (
          <div className="space-y-2">
            <p className="text-sm text-[#5A4A35]">{t('league.targetNearby')}</p>
            <ul className="space-y-1.5">
              {targetOpponents.map((row) => {
                const code = targetSlotData.cardCode;
                const targetMember = row.member;
                const activeTargetEffects = state.effects.filter(
                  (e) =>
                    e.leagueId === leagueId &&
                    e.targetMemberId === targetMember.id &&
                    e.cardDay === MOCK_CARD_DAY &&
                    !e.consumed,
                );
                let disableReason: string | null = null;
                if (code !== 'peek' && cardHandlers.sameTargetUsed(row.user.id, code) >= league.sameTargetLimit) {
                  disableReason = t('league.targetLimit', { limit: league.sameTargetLimit });
                } else if (isLive) {
                  // 실연동: 상대 보유 종목·걸린 효과는 비공개다. 최종 판정은 use_card RPC가 한다.
                  disableReason = null;
                } else if (code === 'stock_lock') {
                  const available = targetMember.holdings.some(
                    (h) =>
                      !activeTargetEffects.some(
                        (e) => e.cardCode === 'stock_lock' && e.stockId === h.stockId,
                      ),
                  );
                  if (!available) disableReason = t('league.targetNoHolding');
                } else {
                  const same =
                    code === 'peek'
                      ? activeTargetEffects.some(
                          (e) => e.cardCode === 'peek' && e.fromUserId === currentUser.id,
                        )
                      : activeTargetEffects.some((e) => e.cardCode === code);
                  if (same) disableReason = t('league.targetSame');
                }
                return (
                  <li key={row.member.id}>
                    <button
                      type="button"
                      disabled={!!disableReason}
                      onClick={() => handleUseOn(row.user.id)}
                      className="flex min-h-[54px] w-full items-center gap-2 border-[3px] border-[#3A2C18] bg-[#FFFDF5] px-3 py-2 text-left shadow-[0_3px_0_0_#B99A5B] disabled:cursor-not-allowed disabled:bg-[#E8DFC8] disabled:opacity-70"
                    >
                      {row.user.isBot ? <RobotAvatar size={32} /> : <UserAvatar avatarKey={row.user.avatarKey} size={32} />}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1 font-bold text-navy">
                          <span>{row.user.nickname}</span>
                          {row.user.isBot && (
                            <span className="pixel-badge pixel-badge-blue text-[10px]">
                              [{t('common.bot')}]
                            </span>
                          )}
                          <span className="font-pixel text-[10px] text-[#6B5A42]">
                            #{row.rank}
                          </span>
                        </div>
                        <div className="font-pixel text-[10px] text-[#6B5A42]">
                          {disableReason ?? `${formatPct(row.returnPct)} · ${formatWon(row.total)}`}
                        </div>
                      </div>
                      <span className="font-pixel text-xs text-[#8A6A1F]">
                        {disableReason ? '✕' : '→'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-end">
              <button
                type="button"
                className="pixel-btn pixel-btn-cream pixel-btn-sm"
                onClick={() => setTargetSlot(null)}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Close confirm modal */}
      <Modal
        open={closeConfirm}
        onClose={() => setCloseConfirm(false)}
        title={t('league.closeByOwner')}
        footer={
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream"
              onClick={() => setCloseConfirm(false)}
            >
              {t('common.cancel')}
            </button>
            <button type="button" className="pixel-btn pixel-btn-red" onClick={handleCloseByOwner}>
              {t('common.confirm')}
            </button>
          </>
        }
      >
        <p className="text-sm text-[#5A4A35]">{t('league.closeConfirm')}</p>
      </Modal>

      {overlay && <CardEffectOverlay payload={overlay} onClose={() => setOverlay(null)} />}

      {/* D-111: 결과 공유 카드 모달 */}
      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={`🖼 ${t('league.shareTitle')}`}
        maxWidth="max-w-sm"
        footer={
          <>
            <button
              type="button"
              className="pixel-btn pixel-btn-cream pixel-btn-sm"
              onClick={() => setShareOpen(false)}
            >
              {t('common.close')}
            </button>
            {canNativeShare && shareBlob && (
              <button
                type="button"
                className="pixel-btn pixel-btn-sm"
                onClick={() => void shareImage()}
              >
                {t('league.shareAction')}
              </button>
            )}
            <button
              type="button"
              className="pixel-btn pixel-btn-navy pixel-btn-sm"
              disabled={!shareBlob}
              onClick={saveShareImage}
            >
              ⬇ {t('league.saveImage')}
            </button>
          </>
        }
      >
        <div className="space-y-2">
          {shareBusy && (
            <div className="pixel-inset flex min-h-[320px] items-center justify-center p-6 text-center font-pixel text-xs text-[#5A4A35]">
              {t('league.shareLoading')}
            </div>
          )}
          {!shareBusy && shareError && (
            <div className="pixel-inset space-y-2 p-4 text-center">
              <div className="text-sm text-[#8A3A1F]">{shareError}</div>
              <button type="button" className="pixel-btn pixel-btn-sm" onClick={() => void loadShareCard()}>
                ↻ {t('common.retry')}
              </button>
            </div>
          )}
          {shareUrl && !shareError && (
            <div className="border-[3px] border-[#3A2C18] bg-[#FFFDF5] p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={shareUrl}
                alt={t('league.shareTitle')}
                className="block h-auto w-full"
              />
            </div>
          )}
          <div className="font-pixel text-[10px] text-[#6B5A42]">{t('league.shareNote')}</div>
        </div>
      </Modal>
    </div>
  );
}

function RankMark({ rank }: { rank: number }) {
  if (rank <= 3) {
    const bg =
      rank === 1 ? '#F5C542' : rank === 2 ? '#C7D0E0' : '#D08A4E';
    const border = rank === 1 ? '#B8860B' : rank === 2 ? '#7A8599' : '#8A4B1E';
    return (
      <div
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-[3px] font-display text-sm font-bold text-[#2A2318] shadow-[2px_2px_0_0_rgba(0,0,0,0.3)]"
        style={{ backgroundColor: bg, borderColor: border }}
      >
        {rank === 1 && (
          <>
            <span className="animate-crown pointer-events-none absolute -top-[19px] left-1/2 -translate-x-1/2">
              <CrownIcon size={24} />
            </span>
            <span className="animate-twinkle pointer-events-none absolute -left-1.5 -top-2 h-1.5 w-1.5 bg-[#FFF1B8]" />
            <span
              className="animate-twinkle pointer-events-none absolute -right-1.5 -top-3 h-1.5 w-1.5 bg-gold"
              style={{ animationDelay: '0.45s' }}
            />
          </>
        )}
        {rank}
      </div>
    );
  }
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center border-[3px] border-[#3A2C18] bg-[#FDF1D7] font-display text-sm font-bold text-[#5A4A35]">
      {rank}
    </div>
  );
}
