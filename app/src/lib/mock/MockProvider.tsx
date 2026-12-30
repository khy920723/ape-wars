'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { useLiveBackend } from '@/lib/supabase/live';
import type { AdminDashboardData, AdminRange } from '@/lib/admin/dashboard';
import type { ManualSyncResult } from '@/lib/admin/sync';
import {
  AdminAction,
  AdminActionType,
  AVATAR_STORAGE_KEY,
  AvatarKey,
  CardCode,
  CardEvent,
  CardSlot,
  CardState,
  CardType,
  Holding,
  League,
  LeagueStatus,
  LeagueType,
  Member,
  MOCK_CARD_DAY,
  MockState,
  Order,
  STORAGE_KEY,
  Stock,
  User,
  createInitialState,
  isAvatarKey,
  memberIdOf,
  nowKstIso,
} from './data';

const ADMIN_SESSION_KEY = 'apewars.admin_session';
/** D-115: 목업(BO) 세션도 로그인 후 30분 만료 — 실연동 admin/session.ts의 값과 동일(클라이언트 번들이라 따로 둠) */
const ADMIN_SESSION_MAX_AGE_MS = 30 * 60 * 1000;
const ADMIN_SESSION_CLOCK_SKEW_MS = 60 * 1000;

export interface MemberStats {
  cash: number;
  holdingsValue: number;
  total: number;
  returnPct: number;
}

export interface RankedMember extends MemberStats {
  member: Member;
  user: User;
  rank: number;
  isMe: boolean;
}

export type SimpleError =
  | 'not_found'
  | 'deleted'
  | 'not_member'
  | 'blocked'
  | 'wrong'
  | 'already'
  | 'full'
  | 'started'
  | 'not_owner'
  | 'not_scheduled'
  | 'name_invalid'
  | 'theme_required'
  | 'date_invalid'
  | 'cash_invalid'
  | 'creation_blocked'
  | 'already_closed'
  | 'reason_required'
  | 'not_forced'
  | 'prob_sum'
  | 'no_card'
  | 'already_picked'
  | 'card_closed'
  | 'pick_limit'
  | 'not_held'
  | 'already_used'
  | 'shield_no_target'
  | 'self_target'
  | 'target_limit'
  | 'same_effect'
  | 'no_holding'
  | 'max_leagues'
  | 'avatar_invalid'
  | 'history_failed'
  | 'not_bot'
  | 'not_configured';

export type OrderError =
  | 'not_found'
  | 'not_member'
  | 'before_start'
  | 'closed'
  | 'suspended'
  | 'not_in_theme'
  | 'invalid_qty'
  | 'insufficient_cash'
  | 'insufficient_shares'
  | 'order_block'
  | 'stock_lock';

export type OrderResult =
  | { ok: true; order: Order; fee: number }
  | {
      ok: false;
      error: OrderError;
      max?: number;
      held?: number;
      cardCode?: CardCode;
      fromName?: string;
      stockName?: string;
    };

export interface PickCardResult {
  ok: boolean;
  error?: SimpleError;
  cardCode?: CardCode;
  cards?: { slot: number; cardCode: CardCode }[];
}

export interface AdminSession {
  actor: string;
  loggedInAt: string;
}

export interface AdminLoginResult {
  ok: boolean;
  error?: 'wrong' | 'blocked' | 'not_configured';
  remaining?: number;
  blockedUntil?: number;
  message?: string;
}

export interface UpdateNicknameResult {
  ok: boolean;
  error?: SimpleError;
  recoveryCode?: string;
}

export interface UseCardResult {
  ok: boolean;
  error?: SimpleError;
  cardCode?: CardCode;
  blocked?: boolean;
  targetName?: string;
  lockedStockName?: string;
  targetUserId?: string;
}

export interface CreateLeagueInput {
  name: string;
  themeId: string;
  leagueType: LeagueType;
  initialCash: number;
  startDate: string;
  endDate: string;
  tmStartDate?: string;
  tmTradingDays?: number;
  tmDayMinutes?: number;
  cardsPerDay: number;
  sameTargetLimit: number;
  nearbyCount: number;
  botFill: boolean;
  botCount: number;
}

export interface JoinResult {
  ok: boolean;
  leagueId?: string;
  error?: SimpleError;
  leagueName?: string;
}

export interface MockContextValue {
  state: MockState;
  hydrated: boolean;
  currentUser: User;
  adminSession: AdminSession | null;
  adminReady: boolean;
  /** D-096: true = 실제 Supabase 실연동, false = 하드코딩 예시 데이터 폴백 */
  isLive: boolean;
  liveError?: string | null;
  refreshLive?: () => Promise<void>;
  reissueRecoveryCode: () => Promise<{ ok: boolean; code?: string; error?: SimpleError }>;
  linkDevice: (code: string) => Promise<{ ok: boolean; nickname?: string; error?: SimpleError }>;
  getUser: (userId: string) => User | undefined;
  getStock: (stockId: string, leagueId?: string) => Stock | undefined;
  getTheme: (themeId: string) => { id: string; name: string; stockIds: string[] } | undefined;
  getLeague: (leagueId: string) => League | undefined;
  getMembers: (leagueId: string) => Member[];
  getMember: (leagueId: string, userId?: string) => Member | undefined;
  getRanking: (leagueId: string) => RankedMember[];
  getMemberStats: (league: League, member: Member) => MemberStats;
  getCardState: (leagueId: string, userId?: string) => CardState | undefined;
  getActiveEffects: (leagueId: string, userId?: string) => MockState['effects'];
  getLeagueOrders: (leagueId: string, userId?: string) => Order[];
  ensureCards: (leagueId: string) => Promise<void>;
  switchUser: (userId: string) => void;
  updateNickname: (name: string) => Promise<UpdateNicknameResult>;
  /** D-107: 내 프로필 캐릭터 저장 (실연동 set_my_avatar RPC, 오프라인·미연결은 localStorage) */
  updateAvatar: (key: AvatarKey) => Promise<{ ok: boolean; error?: SimpleError }>;
  createLeague: (input: CreateLeagueInput) => Promise<{ ok: boolean; leagueId?: string; error?: SimpleError }>;
  joinLeague: (code: string) => Promise<JoinResult>;
  editLeague: (
    leagueId: string,
    patch: {
      name: string;
      initialCash: number;
      startDate: string;
      endDate: string;
      tmStartDate?: string;
      tmTradingDays?: number;
    },
  ) => Promise<{ ok: boolean; error?: SimpleError }>;
  placeOrder: (
    leagueId: string,
    stockId: string,
    side: 'buy' | 'sell',
    quantity: number,
  ) => Promise<OrderResult>;
  pickCard: (leagueId: string, slot: number) => Promise<PickCardResult>;
  pickCards: (leagueId: string, slots: number[]) => Promise<PickCardResult>;
  useCard: (leagueId: string, slot: number, targetUserId: string) => Promise<UseCardResult>;
  resetCards: (leagueId: string) => Promise<void>;
  closeLeagueByOwner: (leagueId: string) => Promise<{ ok: boolean; error?: SimpleError }>;
  startTmLeague: (leagueId: string) => Promise<{ ok: boolean; error?: SimpleError }>;
  advanceTm: (leagueId: string) => Promise<{ ok: boolean; error?: SimpleError }>;
  addBots: (leagueId: string, count?: number) => Promise<{ ok: boolean; added?: number; error?: SimpleError }>;
  removeBot: (leagueId: string, botUserId: string) => Promise<{ ok: boolean; removed?: number; error?: SimpleError }>;
  /** BO 운영 대시보드 실데이터(/api/admin/dashboard). 실연동에서만 채워지고 목업은 null */
  adminDashboard: AdminDashboardData | null;
  loadAdminDashboard: (range?: AdminRange) => Promise<void>;
  adminLogin: (password: string, actor: string) => Promise<AdminLoginResult>;
  adminLogout: () => Promise<void>;
  toggleAllowLeagueCreation: () => Promise<void>;
  toggleStockSuspend: (stockId: string) => Promise<{ ok: boolean }>;
  forceCloseLeague: (leagueId: string, reason: string) => Promise<{ ok: boolean; error?: SimpleError }>;
  deleteLeague: (leagueId: string, reason?: string) => Promise<{ ok: boolean; error?: SimpleError }>;
  saveCardTypes: (next: CardType[]) => Promise<{ ok: boolean; error?: SimpleError }>;
  /** D-109: BO에서 지정한 기준일(YYYY-MM-DD)의 배치를 수동 1회 실행 */
  runManualSync: (date: string) => Promise<ManualSyncResult>;
  /** D-108: 타임머신 Ready(다음 가상일로) */
  readyTm: (leagueId: string) => Promise<{ ok: boolean; error?: SimpleError; allDone?: boolean; advanced?: boolean }>;
  /** D-108: 타임머신 준비 상태(부수효과 없음) */
  tmReadyStatus: (leagueId: string) => Promise<{ active: boolean; seq?: number; need?: number; ready?: number; allDone?: boolean; baseDate?: string | null } | null>;
  resetMockData: () => void;
}

const MockContext = createContext<MockContextValue | null>(null);

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function drawCardCode(cardTypes: CardType[], rng: () => number = Math.random): CardCode {
  const enabled = cardTypes.filter((c) => c.isEnabled && c.probability > 0);
  if (enabled.length === 0) return 'order_block';
  const total = enabled.reduce((s, c) => s + c.probability, 0);
  let r = rng() * total;
  for (const c of enabled) {
    r -= c.probability;
    if (r < 0) return c.code;
  }
  return enabled[enabled.length - 1].code;
}

function makeInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function freshSlots(cardTypes: CardType[]): CardSlot[] {
  return [1, 2, 3, 4, 5].map((slot) => ({
    slot,
    cardCode: drawCardCode(cardTypes),
    picked: false,
    used: false,
    targetMemberId: null,
    targetStockId: null,
    blockedByShield: false,
  }));
}

function buildAction(
  prev: MockState,
  action: AdminActionType,
  targetType: AdminAction['targetType'],
  targetId: string | null,
  targetLabel: string,
  reason: string,
  detail: string,
  actor: string,
): AdminAction {
  return {
    id: `act-${prev.seq + 1}`,
    action,
    targetType,
    targetId,
    targetLabel,
    reason,
    detail,
    actor: actor || 'admin',
    createdAt: nowKstIso(),
  };
}

export function MockProvider({ children }: { children: React.ReactNode }) {
  const liveEnabled = isSupabaseConfigured();
  const liveValue = useLiveBackend(liveEnabled);
  const [state, setState] = useState<MockState>(() => createInitialState());
  const stateRef = useRef<MockState>(state);
  const [hydrated, setHydrated] = useState(false);
  const [adminSession, setAdminSession] = useState<{ actor: string; loggedInAt: string } | null>(
    null,
  );
  const [adminReady, setAdminReady] = useState(false);

  const commit = useCallback((next: MockState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (liveEnabled) {
      setHydrated(true);
      return;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MockState;
        if (parsed && parsed.version === 1) {
          const base = createInitialState();
          const loaded: MockState = {
            ...base,
            ...parsed,
            nicknameSet: parsed.nicknameSet ?? false,
            admin: { ...base.admin, ...parsed.admin },
            syncStats: { ...base.syncStats, ...parsed.syncStats },
          };
          stateRef.current = loaded;
          setState(loaded);
        }
      }
    } catch {
      // ignore corrupted storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || liveEnabled) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // storage may be unavailable
    }
  }, [state, hydrated]);

  // D-107: 미연결 모드에서 캐릭터가 아직 없으면 localStorage 값으로 보강
  useEffect(() => {
    if (!hydrated || liveEnabled) return;
    try {
      const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
      if (!isAvatarKey(raw)) return;
      const prev = stateRef.current;
      const cur = prev.users.find((u) => u.id === prev.currentUserId);
      if (!cur || cur.isBot || cur.avatarKey) return;
      commit({
        ...prev,
        users: prev.users.map((u) =>
          u.id === prev.currentUserId && !u.isBot ? { ...u, avatarKey: raw } : u,
        ),
      });
    } catch {
      // ignore
    }
  }, [hydrated, liveEnabled, commit]);

  useEffect(() => {
    if (liveEnabled) {
      setAdminReady(true);
      return;
    }
    try {
      const raw = sessionStorage.getItem(ADMIN_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { actor?: unknown; loggedInAt?: unknown } | null;
        const loggedInMs = typeof parsed?.loggedInAt === 'string' ? Date.parse(parsed.loggedInAt) : NaN;
        const now = Date.now();
        // D-115: 30분이 지났거나 1분 넘게 미래 시각인 목업 세션은 버린다
        const valid =
          !!parsed &&
          typeof parsed.actor === 'string' &&
          Number.isFinite(loggedInMs) &&
          loggedInMs - now <= ADMIN_SESSION_CLOCK_SKEW_MS &&
          now - loggedInMs <= ADMIN_SESSION_MAX_AGE_MS;
        if (valid) setAdminSession(parsed as { actor: string; loggedInAt: string });
        else sessionStorage.removeItem(ADMIN_SESSION_KEY);
      }
    } catch {
      // ignore
    }
    setAdminReady(true);
  }, []);

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.currentUserId) ?? state.users[0],
    [state.users, state.currentUserId],
  );

  // ---------- synchronous getters (state is the rendered snapshot) ----------
  const getUser = useCallback(
    (userId: string) => state.users.find((u) => u.id === userId),
    [state.users],
  );
  const getStock = useCallback(
    (stockId: string, _leagueId?: string) => state.stocks.find((s) => s.id === stockId),
    [state.stocks],
  );
  const getTheme = useCallback(
    (themeId: string) => state.themes.find((t) => t.id === themeId),
    [state.themes],
  );
  const getLeague = useCallback(
    (leagueId: string) => state.leagues.find((l) => l.id === leagueId),
    [state.leagues],
  );
  const getMembers = useCallback(
    (leagueId: string) => state.members.filter((m) => m.leagueId === leagueId),
    [state.members],
  );
  const getMember = useCallback(
    (leagueId: string, userId?: string) => {
      const uid = userId ?? state.currentUserId;
      return state.members.find((m) => m.leagueId === leagueId && m.userId === uid);
    },
    [state.members, state.currentUserId],
  );

  const getMemberStats = useCallback(
    (league: League, member: Member): MemberStats => {
      if (league.status === 'closed' && member.finalReturn != null) {
        const total = Math.round(league.initialCash * (1 + member.finalReturn / 100));
        return { cash: 0, holdingsValue: total, total, returnPct: member.finalReturn };
      }
      const holdingsValue = member.holdings.reduce((sum, h) => {
        const st = state.stocks.find((s) => s.id === h.stockId);
        return sum + h.quantity * (st?.price ?? 0);
      }, 0);
      const total = member.cash + holdingsValue;
      const returnPct = round2(((total - league.initialCash) / league.initialCash) * 100);
      return { cash: member.cash, holdingsValue, total, returnPct };
    },
    [state.stocks],
  );

  const getRanking = useCallback(
    (leagueId: string): RankedMember[] => {
      const league = state.leagues.find((l) => l.id === leagueId);
      if (!league) return [];
      const members = state.members.filter((m) => m.leagueId === leagueId);
      const rows = members.map((member) => {
        const user = state.users.find((u) => u.id === member.userId) ?? {
          id: member.userId,
          nickname: member.userId,
          isBot: false,
        };
        const stats = getMemberStats(league, member);
        const lastOrder = state.orders
          .filter((o) => o.memberId === member.id)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
        return {
          member,
          user,
          rank: 0,
          isMe: member.userId === state.currentUserId,
          ...stats,
          lastAt: lastOrder ? lastOrder.createdAt : '9999',
        };
      });
      rows.sort((a, b) => {
        if (b.returnPct !== a.returnPct) return b.returnPct - a.returnPct;
        if (a.lastAt !== b.lastAt) return a.lastAt < b.lastAt ? -1 : 1;
        return a.member.joinedAt < b.member.joinedAt ? -1 : 1;
      });
      return rows.map((r, i) => {
        const { lastAt, ...rest } = r;
        void lastAt;
        return { ...rest, rank: i + 1 };
      });
    },
    [state.leagues, state.members, state.users, state.orders, state.currentUserId, getMemberStats],
  );

  const getCardState = useCallback(
    (leagueId: string, userId?: string) => {
      const uid = userId ?? state.currentUserId;
      const mid = memberIdOf(leagueId, uid);
      return state.cardStates.find(
        (c) => c.leagueId === leagueId && c.memberId === mid && c.cardDay === MOCK_CARD_DAY,
      );
    },
    [state.cardStates, state.currentUserId],
  );

  const getActiveEffects = useCallback(
    (leagueId: string, userId?: string) => {
      const uid = userId ?? state.currentUserId;
      const mid = memberIdOf(leagueId, uid);
      return state.effects.filter(
        (e) =>
          e.leagueId === leagueId &&
          e.targetMemberId === mid &&
          e.cardDay === MOCK_CARD_DAY &&
          !e.consumed,
      );
    },
    [state.effects, state.currentUserId],
  );

  const getLeagueOrders = useCallback(
    (leagueId: string, userId?: string) => {
      const uid = userId ?? state.currentUserId;
      const mid = memberIdOf(leagueId, uid);
      return state.orders
        .filter((o) => o.leagueId === leagueId && o.memberId === mid)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    [state.orders, state.currentUserId],
  );

  // ---------- actions (compute synchronously from stateRef) ----------
  const ensureCards = useCallback(
    (leagueId: string) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league || league.status !== 'active') return;
      const mid = memberIdOf(leagueId, prev.currentUserId);
      const exists = prev.cardStates.find(
        (c) => c.leagueId === leagueId && c.memberId === mid && c.cardDay === MOCK_CARD_DAY,
      );
      if (exists) return;
      const seq = prev.seq + 1;
      const newState: CardState = {
        leagueId,
        memberId: mid,
        cardDay: MOCK_CARD_DAY,
        slots: freshSlots(prev.cardTypes),
      };
      const event: CardEvent = {
        id: `ev-${seq}`,
        leagueId,
        kind: 'dealt',
        cardDay: MOCK_CARD_DAY,
        actorUserId: prev.currentUserId,
        createdAt: nowKstIso(),
      };
      commit({
        ...prev,
        seq,
        cardStates: [...prev.cardStates, newState],
        events: [...prev.events, event],
      });
    },
    [commit],
  );

  const switchUser = useCallback(
    (userId: string) => {
      const prev = stateRef.current;
      if (!prev.users.some((u) => u.id === userId)) return;
      if (prev.currentUserId === userId && prev.nicknameSet) return;
      commit({ ...prev, currentUserId: userId, nicknameSet: true });
    },
    [commit],
  );

  const updateNickname = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (trimmed.length < 2 || trimmed.length > 12) {
        return { ok: false, error: 'name_invalid' as SimpleError };
      }
      const prev = stateRef.current;
      const botNames = prev.users.filter((u) => u.isBot).map((u) => u.nickname);
      if (botNames.includes(trimmed)) return { ok: false, error: 'name_invalid' as SimpleError };
      commit({
        ...prev,
        nicknameSet: true,
        users: prev.users.map((u) =>
          u.id === prev.currentUserId && !u.isBot ? { ...u, nickname: trimmed } : u,
        ),
      });
      return { ok: true };
    },
    [commit],
  );

  // D-107: 미연결(목업) 모드 캐릭터 저장 — 상태 + localStorage 폴백
  const updateAvatar = useCallback(
    (key: AvatarKey) => {
      if (!isAvatarKey(key)) {
        return { ok: false, error: 'avatar_invalid' as SimpleError };
      }
      const prev = stateRef.current;
      commit({
        ...prev,
        users: prev.users.map((u) =>
          u.id === prev.currentUserId && !u.isBot ? { ...u, avatarKey: key } : u,
        ),
      });
      try {
        localStorage.setItem(AVATAR_STORAGE_KEY, key);
      } catch {
        // storage may be unavailable
      }
      return { ok: true };
    },
    [commit],
  );

  const createLeague = useCallback(
    (input: CreateLeagueInput) => {
      const prev = stateRef.current;
      if (!prev.admin.allowLeagueCreation) {
        return { ok: false, error: 'creation_blocked' as SimpleError };
      }
      const name = input.name.trim();
      if (name.length < 2 || name.length > 20) {
        return { ok: false, error: 'name_invalid' as SimpleError };
      }
      if (!input.themeId || !prev.themes.some((t) => t.id === input.themeId)) {
        return { ok: false, error: 'theme_required' as SimpleError };
      }
      if (
        input.initialCash < 1000000 ||
        input.initialCash > 100000000 ||
        input.initialCash % 100000 !== 0
      ) {
        return { ok: false, error: 'cash_invalid' as SimpleError };
      }
      if (input.leagueType === 'live') {
        const re = /^\d{4}-\d{2}-\d{2}$/;
        if (!re.test(input.startDate) || !re.test(input.endDate) || input.endDate < input.startDate) {
          return { ok: false, error: 'date_invalid' as SimpleError };
        }
      }
      const seq = prev.seq + 1;
      const id = `league-user-${seq}`;
      const league: League = {
        id,
        name,
        ownerId: prev.currentUserId,
        themeId: input.themeId,
        leagueType: input.leagueType,
        status: 'scheduled',
        initialCash: input.initialCash,
        startDate: input.leagueType === 'live' ? input.startDate : null,
        endDate: input.leagueType === 'live' ? input.endDate : null,
        tmStartDate: input.leagueType === 'time_machine' ? input.tmStartDate ?? '2020-02-27' : null,
        tmTradingDays: input.leagueType === 'time_machine' ? input.tmTradingDays ?? 20 : undefined,
        tmDayMinutes: input.leagueType === 'time_machine' ? input.tmDayMinutes ?? 5 : undefined,
        inviteCode: makeInviteCode(),
        cardsPerDay: input.cardsPerDay,
        sameTargetLimit: input.sameTargetLimit,
        nearbyCount: input.nearbyCount,
        botFill: false, // D-113: 리그 생성 시 봇 자동 채움 없음
        botCount: 1,
        createdAt: nowKstIso(),
        editedAt: null,
        closedReason: null,
        closedAt: null,
        forceClosed: false,
      };
      const member: Member = {
        id: memberIdOf(id, prev.currentUserId),
        leagueId: id,
        userId: prev.currentUserId,
        cash: input.initialCash,
        holdings: [],
        joinedAt: nowKstIso(),
      };
      commit({
        ...prev,
        seq,
        leagues: [...prev.leagues, league],
        members: [...prev.members, member],
      });
      return { ok: true, leagueId: id };
    },
    [commit],
  );

  const joinLeague = useCallback(
    (rawCode: string): JoinResult => {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const prev = stateRef.current;
      const league = prev.leagues.find(
        (l) => l.inviteCode.toUpperCase() === code && !prev.deletedLeagueIds.includes(l.id),
      );
      if (!league) return { ok: false, error: 'not_found' };
      const existing = prev.members.find(
        (m) => m.leagueId === league.id && m.userId === prev.currentUserId,
      );
      if (existing) {
        return { ok: false, error: 'already', leagueId: league.id, leagueName: league.name };
      }
      if (league.status !== 'scheduled') {
        return { ok: false, error: 'started', leagueName: league.name };
      }
      const count = prev.members.filter((m) => m.leagueId === league.id).length;
      if (count >= 6) {
        return { ok: false, error: 'full', leagueName: league.name };
      }
      const member: Member = {
        id: memberIdOf(league.id, prev.currentUserId),
        leagueId: league.id,
        userId: prev.currentUserId,
        cash: league.initialCash,
        holdings: [],
        joinedAt: nowKstIso(),
      };
      commit({ ...prev, members: [...prev.members, member] });
      return { ok: true, leagueId: league.id, leagueName: league.name };
    },
    [commit],
  );

  const editLeague = useCallback(
    (
      leagueId: string,
      patch: {
        name: string;
        initialCash: number;
        startDate: string;
        endDate: string;
        tmStartDate?: string;
        tmTradingDays?: number;
      },
    ) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' as SimpleError };
      if (league.ownerId !== prev.currentUserId) {
        return { ok: false, error: 'not_owner' as SimpleError };
      }
      if (league.status !== 'scheduled') {
        return { ok: false, error: 'not_scheduled' as SimpleError };
      }
      const name = patch.name.trim();
      if (name.length < 2 || name.length > 20) {
        return { ok: false, error: 'name_invalid' as SimpleError };
      }
      if (
        patch.initialCash < 1000000 ||
        patch.initialCash > 100000000 ||
        patch.initialCash % 100000 !== 0
      ) {
        return { ok: false, error: 'cash_invalid' as SimpleError };
      }
      if (league.leagueType === 'live') {
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(patch.startDate) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(patch.endDate) ||
          patch.endDate < patch.startDate
        ) {
          return { ok: false, error: 'date_invalid' as SimpleError };
        }
      } else {
        const tmDays = patch.tmTradingDays ?? league.tmTradingDays ?? 20;
        const tmStart = patch.tmStartDate ?? league.tmStartDate ?? '2020-02-27';
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(tmStart) ||
          tmStart < '2020-01-02' ||
          tmDays < 5 ||
          tmDays > 60 ||
          !Number.isInteger(tmDays)
        ) {
          return { ok: false, error: 'date_invalid' as SimpleError };
        }
      }
      const cashChanged = patch.initialCash !== league.initialCash;
      commit({
        ...prev,
        leagues: prev.leagues.map((l) =>
          l.id === leagueId
            ? {
                ...l,
                name,
                initialCash: patch.initialCash,
                startDate: l.leagueType === 'live' ? patch.startDate : l.startDate,
                endDate: l.leagueType === 'live' ? patch.endDate : l.endDate,
                tmStartDate:
                  l.leagueType === 'time_machine'
                    ? patch.tmStartDate ?? l.tmStartDate
                    : l.tmStartDate,
                tmTradingDays:
                  l.leagueType === 'time_machine'
                    ? patch.tmTradingDays ?? l.tmTradingDays
                    : l.tmTradingDays,
                editedAt: nowKstIso(),
              }
            : l,
        ),
        members: cashChanged
          ? prev.members.map((m) =>
              m.leagueId === leagueId ? { ...m, cash: patch.initialCash, holdings: [] } : m,
            )
          : prev.members,
      });
      return { ok: true };
    },
    [commit],
  );

  const placeOrder = useCallback(
    (leagueId: string, stockId: string, side: 'buy' | 'sell', quantity: number): OrderResult => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' };
      if (league.status === 'scheduled') return { ok: false, error: 'before_start' };
      if (league.status === 'closed') return { ok: false, error: 'closed' };
      const mid = memberIdOf(leagueId, prev.currentUserId);
      const member = prev.members.find((m) => m.id === mid);
      if (!member) return { ok: false, error: 'not_member' };
      const stock = prev.stocks.find((s) => s.id === stockId);
      const theme = prev.themes.find((t) => t.id === league.themeId);
      if (!stock || !theme || !theme.stockIds.includes(stockId)) {
        return { ok: false, error: 'not_in_theme' };
      }
      if (stock.isSuspended) {
        return { ok: false, error: 'suspended', stockName: stock.name };
      }
      if (!Number.isInteger(quantity) || quantity <= 0) {
        return { ok: false, error: 'invalid_qty' };
      }
      const myEffects = prev.effects.filter(
        (e) =>
          e.leagueId === leagueId &&
          e.targetMemberId === member.id &&
          e.cardDay === MOCK_CARD_DAY &&
          !e.consumed,
      );
      const orderBlock = myEffects.find((e) => e.cardCode === 'order_block');
      if (orderBlock) {
        const todayCount = prev.orders.filter(
          (o) => o.memberId === member.id && o.cardDay === MOCK_CARD_DAY,
        ).length;
        if (todayCount >= 1) {
          const from = prev.users.find((u) => u.id === orderBlock.fromUserId);
          return {
            ok: false,
            error: 'order_block',
            cardCode: 'order_block',
            fromName: from?.nickname ?? '?',
          };
        }
      }
      const lock = myEffects.find((e) => e.cardCode === 'stock_lock' && e.stockId === stockId);
      if (lock) {
        const from = prev.users.find((u) => u.id === lock.fromUserId);
        return {
          ok: false,
          error: 'stock_lock',
          cardCode: 'stock_lock',
          fromName: from?.nickname ?? '?',
          stockName: stock.name,
        };
      }
      const freeze = myEffects.find((e) => e.cardCode === 'cash_freeze');
      const bomb = myEffects.find((e) => e.cardCode === 'fee_bomb');
      const feeRate = bomb ? 0.01 : 0;
      const price = stock.price;
      const fee = bomb ? Math.round(price * quantity * feeRate) : 0;

      if (side === 'buy') {
        const available = freeze ? Math.floor(member.cash * 0.7) : member.cash;
        const need = price * quantity + fee;
        if (need > available) {
          const unit = price + (bomb ? Math.round(price * feeRate) : 0);
          const max = Math.max(0, Math.floor(available / Math.max(1, unit)));
          return { ok: false, error: 'insufficient_cash', max };
        }
      } else {
        const holding = member.holdings.find((h) => h.stockId === stockId);
        const held = holding?.quantity ?? 0;
        if (held < quantity) {
          return { ok: false, error: 'insufficient_shares', held };
        }
      }

      const order: Order = {
        id: `ord-${prev.seq + 1}`,
        leagueId,
        memberId: member.id,
        stockId,
        side,
        quantity,
        price,
        cardDay: MOCK_CARD_DAY,
        createdAt: nowKstIso(),
      };
      const newHoldings: Holding[] = member.holdings.map((h) => ({ ...h }));
      let newCash = member.cash;
      if (side === 'buy') {
        newCash -= price * quantity + fee;
        const idx = newHoldings.findIndex((h) => h.stockId === stockId);
        if (idx >= 0) {
          const h = newHoldings[idx];
          const newQty = h.quantity + quantity;
          const avg = Math.round((h.quantity * h.avgPrice + quantity * price) / newQty);
          newHoldings[idx] = { ...h, quantity: newQty, avgPrice: avg };
        } else {
          newHoldings.push({ stockId, quantity, avgPrice: price });
        }
      } else {
        newCash += price * quantity - fee;
        const idx = newHoldings.findIndex((h) => h.stockId === stockId);
        if (idx >= 0) {
          const newQty = newHoldings[idx].quantity - quantity;
          if (newQty <= 0) newHoldings.splice(idx, 1);
          else newHoldings[idx] = { ...newHoldings[idx], quantity: newQty };
        }
      }
      commit({
        ...prev,
        seq: prev.seq + 1,
        orders: [order, ...prev.orders],
        members: prev.members.map((m) =>
          m.id === member.id ? { ...m, cash: newCash, holdings: newHoldings } : m,
        ),
        effects: bomb
          ? prev.effects.map((e) => (e.id === bomb.id ? { ...e, consumed: true } : e))
          : prev.effects,
      });
      return { ok: true, order, fee };
    },
    [commit],
  );

  const pickCard = useCallback(
    (leagueId: string, slotNum: number): PickCardResult => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league || league.status !== 'active') return { ok: false, error: 'no_card' };
      const mid = memberIdOf(leagueId, prev.currentUserId);
      const cs = prev.cardStates.find(
        (c) => c.leagueId === leagueId && c.memberId === mid && c.cardDay === MOCK_CARD_DAY,
      );
      if (!cs) return { ok: false, error: 'no_card' };
      const slot = cs.slots.find((s) => s.slot === slotNum);
      if (!slot) return { ok: false, error: 'no_card' };
      if (slot.picked) return { ok: false, error: 'already_picked' };
      const pickedCount = cs.slots.filter((s) => s.picked).length;
      if (pickedCount >= league.cardsPerDay) return { ok: false, error: 'pick_limit' };
      const seq = prev.seq + 1;
      const newStates = prev.cardStates.map((c) =>
        c === cs
          ? {
              ...c,
              slots: c.slots.map((s) => (s.slot === slotNum ? { ...s, picked: true } : s)),
            }
          : c,
      );
      const events: CardEvent[] = [
        ...prev.events,
        {
          id: `ev-${seq}`,
          leagueId,
          kind: 'picked',
          cardDay: MOCK_CARD_DAY,
          actorUserId: prev.currentUserId,
          cardCode: slot.cardCode,
          createdAt: nowKstIso(),
        },
      ];
      let effects = prev.effects;
      if (slot.cardCode === 'shield') {
        effects = [
          ...effects,
          {
            id: `eff-${seq}`,
            leagueId,
            cardCode: 'shield',
            fromUserId: prev.currentUserId,
            targetMemberId: mid,
            cardDay: MOCK_CARD_DAY,
            stockId: null,
            consumed: false,
          },
        ];
      }
      commit({ ...prev, seq, cardStates: newStates, effects, events });
      return { ok: true, cardCode: slot.cardCode };
    },
    [commit],
  );

  const useCard = useCallback(
    (leagueId: string, slotNum: number, targetUserId: string): UseCardResult => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' };
      if (league.status !== 'active') return { ok: false, error: 'not_found' };
      const actorId = prev.currentUserId;
      const actorMid = memberIdOf(leagueId, actorId);
      const cs = prev.cardStates.find(
        (c) => c.leagueId === leagueId && c.memberId === actorMid && c.cardDay === MOCK_CARD_DAY,
      );
      if (!cs) return { ok: false, error: 'no_card' };
      const slot = cs.slots.find((s) => s.slot === slotNum);
      if (!slot || !slot.picked) return { ok: false, error: 'not_held' };
      if (slot.used) return { ok: false, error: 'already_used' };
      if (slot.cardCode === 'shield') return { ok: false, error: 'shield_no_target' };
      if (!targetUserId) return { ok: false, error: 'not_found' };
      if (targetUserId === actorId) return { ok: false, error: 'self_target' };
      const target = prev.members.find(
        (m) => m.leagueId === leagueId && m.userId === targetUserId,
      );
      if (!target) return { ok: false, error: 'not_found' };
      const targetUser = prev.users.find((u) => u.id === targetUserId);
      const todayEvents = prev.events.filter(
        (e) => e.leagueId === leagueId && e.cardDay === MOCK_CARD_DAY,
      );
      const sameTargetUsed =
        slot.cardCode === 'peek'
          ? 0
          : todayEvents.filter(
              (e) =>
                (e.kind === 'applied' || e.kind === 'blocked') &&
                e.actorUserId === actorId &&
                e.targetUserId === targetUserId,
            ).length;
      if (slot.cardCode !== 'peek' && sameTargetUsed >= league.sameTargetLimit) {
        return { ok: false, error: 'target_limit' };
      }
      // D-101: 받는 카드 하루 상한(기존 3장) 폐지 — 무제한 허용.
      // 같은 상대 하루 제한·같은 효과 중복 차단은 아래에서 그대로 검사한다.
      const activeOnTarget = prev.effects.filter(
        (e) =>
          e.leagueId === leagueId &&
          e.targetMemberId === target.id &&
          e.cardDay === MOCK_CARD_DAY &&
          !e.consumed,
      );
      let lockedStockId: string | null = null;
      if (slot.cardCode === 'stock_lock') {
        const candidate = target.holdings.find(
          (h) =>
            !activeOnTarget.some(
              (e) => e.cardCode === 'stock_lock' && e.stockId === h.stockId,
            ),
        );
        if (!candidate) return { ok: false, error: 'no_holding' };
        lockedStockId = candidate.stockId;
      } else {
        const dup = activeOnTarget.find((e) => e.cardCode === slot.cardCode);
        if (dup) return { ok: false, error: 'same_effect' };
      }
      const seq = prev.seq + 1;
      const shield = activeOnTarget.find((e) => e.cardCode === 'shield');
      const newStates = prev.cardStates.map((c) =>
        c === cs
          ? {
              ...c,
              slots: c.slots.map((s) =>
                s.slot === slotNum
                  ? {
                      ...s,
                      used: true,
                      targetMemberId: target.id,
                      targetStockId: lockedStockId,
                      blockedByShield: !!shield,
                    }
                  : s,
              ),
            }
          : c,
      );
      let effects = prev.effects;
      let events = prev.events;
      let res: UseCardResult;
      if (shield) {
        effects = effects.map((e) => (e.id === shield.id ? { ...e, consumed: true } : e));
        events = [
          ...events,
          {
            id: `ev-${seq}`,
            leagueId,
            kind: 'blocked',
            cardDay: MOCK_CARD_DAY,
            actorUserId: actorId,
            targetUserId,
            cardCode: slot.cardCode,
            createdAt: nowKstIso(),
          },
        ];
        res = {
          ok: true,
          blocked: true,
          cardCode: slot.cardCode,
          targetName: targetUser?.nickname ?? '',
          targetUserId,
        };
      } else {
        effects = [
          ...effects,
          {
            id: `eff-${seq}`,
            leagueId,
            cardCode: slot.cardCode,
            fromUserId: actorId,
            targetMemberId: target.id,
            cardDay: MOCK_CARD_DAY,
            stockId: lockedStockId,
            consumed: false,
          },
        ];
        events = [
          ...events,
          {
            id: `ev-${seq}`,
            leagueId,
            kind: 'applied',
            cardDay: MOCK_CARD_DAY,
            actorUserId: actorId,
            targetUserId,
            cardCode: slot.cardCode,
            createdAt: nowKstIso(),
          },
        ];
        res = {
          ok: true,
          blocked: false,
          cardCode: slot.cardCode,
          targetName: targetUser?.nickname ?? '',
          targetUserId,
          lockedStockName: lockedStockId
            ? prev.stocks.find((s) => s.id === lockedStockId)?.name
            : undefined,
        };
      }
      commit({ ...prev, seq, cardStates: newStates, effects, events });
      return res;
    },
    [commit],
  );

  const resetCards = useCallback(
    (leagueId: string) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return;
      const actorId = prev.currentUserId;
      const actorMid = memberIdOf(leagueId, actorId);
      const existing = prev.cardStates.find(
        (c) => c.leagueId === leagueId && c.memberId === actorMid && c.cardDay === MOCK_CARD_DAY,
      );
      if (existing && existing.slots.some((s) => s.picked)) return;
      const seq = prev.seq + 1;
      const cs: CardState = {
        leagueId,
        memberId: actorMid,
        cardDay: MOCK_CARD_DAY,
        slots: freshSlots(prev.cardTypes),
      };
      const cardStates = prev.cardStates.filter(
        (c) => !(c.leagueId === leagueId && c.memberId === actorMid && c.cardDay === MOCK_CARD_DAY),
      );
      const effects = prev.effects.filter(
        (e) =>
          !(
            e.leagueId === leagueId &&
            e.cardDay === MOCK_CARD_DAY &&
            (e.fromUserId === actorId ||
              (e.cardCode === 'shield' && e.targetMemberId === actorMid))
          ),
      );
      const events = prev.events.filter(
        (e) =>
          !(
            e.leagueId === leagueId &&
            e.cardDay === MOCK_CARD_DAY &&
            e.actorUserId === actorId
          ),
      );
      commit({
        ...prev,
        seq,
        cardStates: [...cardStates, cs],
        effects,
        events: [
          ...events,
          {
            id: `ev-${seq}`,
            leagueId,
            kind: 'dealt',
            cardDay: MOCK_CARD_DAY,
            actorUserId: actorId,
            createdAt: nowKstIso(),
          },
        ],
      });
    },
    [commit],
  );

  const closeLeagueByOwner = useCallback(
    (leagueId: string) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' as SimpleError };
      if (league.ownerId !== prev.currentUserId) {
        return { ok: false, error: 'not_owner' as SimpleError };
      }
      if (league.status === 'closed') {
        return { ok: false, error: 'already_closed' as SimpleError };
      }
      commit({
        ...prev,
        leagues: prev.leagues.map((l) =>
          l.id === leagueId
            ? {
                ...l,
                status: 'closed' as LeagueStatus,
                closedReason: 'owner',
                closedAt: nowKstIso(),
              }
            : l,
        ),
      });
      return { ok: true };
    },
    [commit],
  );

  // D-106: 방장이 시작 전(scheduled) 방에 봇을 수동 추가한다(최대 정원 6명)
  const addBots = useCallback(
    (leagueId: string, count = 1) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' as SimpleError };
      if (league.ownerId !== prev.currentUserId) {
        return { ok: false, error: 'not_owner' as SimpleError };
      }
      if (league.closedAt) return { ok: false, error: 'already_closed' as SimpleError };
      if (league.status !== 'scheduled') {
        return { ok: false, error: 'not_scheduled' as SimpleError };
      }
      const usedIds = new Set(
        prev.members.filter((m) => m.leagueId === leagueId).map((m) => m.userId),
      );
      const free = Math.max(0, 6 - usedIds.size);
      const want = Math.min(Math.max(1, Math.floor(count) || 1), free);
      if (want <= 0) return { ok: true, added: 0 };
      let seq = prev.seq;
      const users = [...prev.users];
      const members = [...prev.members];
      const strategies = ['random', 'trend', 'hold'] as const;
      let added = 0;
      for (let i = 0; i < want; i++) {
        let bot = users.find((u) => u.isBot && !usedIds.has(u.id));
        if (!bot) {
          seq += 1;
          bot = {
            id: `u_bot_${seq}`,
            nickname: `봇 ${seq}`,
            isBot: true,
            botStrategy: strategies[seq % strategies.length],
          };
          users.push(bot);
        }
        usedIds.add(bot.id);
        members.push({
          id: memberIdOf(leagueId, bot.id),
          leagueId,
          userId: bot.id,
          cash: league.initialCash,
          holdings: [],
          joinedAt: nowKstIso(),
        });
        added += 1;
      }
      commit({ ...prev, seq, users, members });
      return { ok: true, added };
    },
    [commit],
  );

  // D-113: 방장이 시작 전(scheduled) 대기 방에서 봇 한 명을 뺀다
  const removeBot = useCallback(
    (leagueId: string, botUserId: string) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' as SimpleError };
      if (league.ownerId !== prev.currentUserId) {
        return { ok: false, error: 'not_owner' as SimpleError };
      }
      if (league.closedAt) return { ok: false, error: 'already_closed' as SimpleError };
      if (league.status !== 'scheduled') return { ok: false, error: 'not_scheduled' as SimpleError };
      const member = prev.members.find(
        (m) => m.leagueId === leagueId && m.userId === botUserId,
      );
      const user = prev.users.find((u) => u.id === botUserId);
      if (!member || !user?.isBot) return { ok: false, error: 'not_bot' as SimpleError };
      commit({ ...prev, members: prev.members.filter((m) => m.id !== member.id) });
      return { ok: true, removed: 1 };
    },
    [commit],
  );

  // ---------- admin ----------
  const adminLogin = useCallback(
    (password: string, actorRaw: string) => {
      const actor = actorRaw.trim() || 'admin';
      const prev = stateRef.current;
      const now = Date.now();
      if (prev.admin.loginBlockedUntil && prev.admin.loginBlockedUntil > now) {
        return { ok: false, error: 'blocked' as const, blockedUntil: prev.admin.loginBlockedUntil };
      }
      if (password !== 'admin') {
        const failCount = prev.admin.loginFailCount + 1;
        if (failCount >= 5) {
          const until = now + 15 * 60 * 1000;
          commit({
            ...prev,
            admin: { ...prev.admin, loginFailCount: 0, loginBlockedUntil: until },
          });
          return { ok: false, error: 'blocked' as const, blockedUntil: until };
        }
        commit({ ...prev, admin: { ...prev.admin, loginFailCount: failCount } });
        return { ok: false, error: 'wrong' as const, remaining: 5 - failCount };
      }
      commit({
        ...prev,
        admin: { ...prev.admin, loginFailCount: 0, loginBlockedUntil: null },
      });
      const session = { actor, loggedInAt: nowKstIso() };
      setAdminSession(session);
      try {
        sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
      } catch {
        // ignore
      }
      return { ok: true };
    },
    [commit],
  );

  const adminLogout = useCallback(() => {
    setAdminSession(null);
    try {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
      // ignore
    }
  }, []);

  const toggleAllowLeagueCreation = useCallback(() => {
    const prev = stateRef.current;
    const actor = adminSession?.actor || 'admin';
    const next = !prev.admin.allowLeagueCreation;
    const seq = prev.seq + 1;
    commit({
      ...prev,
      seq,
      admin: {
        ...prev.admin,
        allowLeagueCreation: next,
        actions: [
          buildAction(
            prev,
            'toggle_league_creation',
            'system',
            null,
            '방 생성 금지',
            next ? '운영자 설정: 방 생성 허용' : '운영자 설정: 방 생성 금지',
            `allow_league_creation = ${next}`,
            actor,
          ),
          ...prev.admin.actions,
        ],
      },
    });
  }, [commit, adminSession]);

  const toggleStockSuspend = useCallback(
    (stockId: string) => {
      const prev = stateRef.current;
      const stock = prev.stocks.find((s) => s.id === stockId);
      if (!stock) return { ok: false };
      const actor = adminSession?.actor || 'admin';
      const next = !stock.isSuspended;
      const seq = prev.seq + 1;
      commit({
        ...prev,
        seq,
        stocks: prev.stocks.map((s) =>
          s.id === stockId
            ? { ...s, isSuspended: next, suspendedReason: next ? '운영자 거래정지' : null }
            : s,
        ),
        admin: {
          ...prev.admin,
          actions: [
            buildAction(
              prev,
              next ? 'suspend' : 'unsuspend',
              'stock',
              stockId,
              stock.name,
              next ? '운영자 거래정지 토글' : '운영자 거래정지 해제',
              `is_suspended = ${next}`,
              actor,
            ),
            ...prev.admin.actions,
          ],
        },
      });
      return { ok: true };
    },
    [commit, adminSession],
  );

  const forceCloseLeague = useCallback(
    (leagueId: string, reasonRaw: string) => {
      const reason = reasonRaw.trim();
      if (!reason) return { ok: false, error: 'reason_required' as SimpleError };
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' as SimpleError };
      if (league.status === 'closed') return { ok: false, error: 'already_closed' as SimpleError };
      const actor = adminSession?.actor || 'admin';
      const seq = prev.seq + 1;
      commit({
        ...prev,
        seq,
        leagues: prev.leagues.map((l) =>
          l.id === leagueId
            ? {
                ...l,
                status: 'closed' as LeagueStatus,
                closedReason: 'admin',
                closedAt: nowKstIso(),
                forceClosed: true,
              }
            : l,
        ),
        admin: {
          ...prev.admin,
          actions: [
            buildAction(
              prev,
              'force_close',
              'league',
              leagueId,
              league.name,
              reason,
              'closed_reason = admin',
              actor,
            ),
            ...prev.admin.actions,
          ],
        },
      });
      return { ok: true };
    },
    [commit, adminSession],
  );

  const deleteLeague = useCallback(
    (leagueId: string, reasonRaw?: string) => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' as SimpleError };
      // D-104: 사유 미지정 호출은 방장 본인의 시작 전(scheduled) 방 삭제
      if (reasonRaw === undefined) {
        if (league.ownerId !== prev.currentUserId) {
          return { ok: false, error: 'not_owner' as SimpleError };
        }
        if (league.closedAt) {
          return { ok: false, error: 'already_closed' as SimpleError };
        }
        if (league.status !== 'scheduled') {
          return { ok: false, error: 'not_scheduled' as SimpleError };
        }
        const seq = prev.seq + 1;
        commit({
          ...prev,
          seq,
          leagues: prev.leagues.filter((l) => l.id !== leagueId),
          members: prev.members.filter((m) => m.leagueId !== leagueId),
          orders: prev.orders.filter((o) => o.leagueId !== leagueId),
          cardStates: prev.cardStates.filter((c) => c.leagueId !== leagueId),
          effects: prev.effects.filter((e) => e.leagueId !== leagueId),
          events: prev.events.filter((e) => e.leagueId !== leagueId),
          deletedLeagueIds: [...prev.deletedLeagueIds, leagueId],
        });
        return { ok: true };
      }
      const reason = reasonRaw.trim();
      if (!reason) return { ok: false, error: 'reason_required' as SimpleError };
      if (!league.forceClosed) return { ok: false, error: 'not_forced' as SimpleError };
      const actor = adminSession?.actor || 'admin';
      const seq = prev.seq + 1;
      const removedMembers = prev.members.filter((m) => m.leagueId === leagueId).length;
      commit({
        ...prev,
        seq,
        leagues: prev.leagues.filter((l) => l.id !== leagueId),
        members: prev.members.filter((m) => m.leagueId !== leagueId),
        orders: prev.orders.filter((o) => o.leagueId !== leagueId),
        cardStates: prev.cardStates.filter((c) => c.leagueId !== leagueId),
        effects: prev.effects.filter((e) => e.leagueId !== leagueId),
        events: prev.events.filter((e) => e.leagueId !== leagueId),
        deletedLeagueIds: [...prev.deletedLeagueIds, leagueId],
        admin: {
          ...prev.admin,
          actions: [
            buildAction(
              prev,
              'delete_league',
              'league',
              leagueId,
              league.name,
              reason,
              `참가 ${removedMembers}명 · 주문·카드 함께 삭제`,
              actor,
            ),
            ...prev.admin.actions,
          ],
        },
      });
      return { ok: true };
    },
    [commit, adminSession],
  );

  const saveCardTypes = useCallback(
    (next: CardType[]) => {
      const sum = next
        .filter((c) => c.isEnabled)
        .reduce((s, c) => s + (Number(c.probability) || 0), 0);
      if (Math.abs(sum - 100) > 1e-6) return { ok: false, error: 'prob_sum' as SimpleError };
      if (next.some((c) => c.probability < 0 || c.probability > 100)) {
        return { ok: false, error: 'prob_sum' as SimpleError };
      }
      const prev = stateRef.current;
      const actor = adminSession?.actor || 'admin';
      const detail = next
        .map((c) => `${c.code}:${c.isEnabled ? 'ON' : 'OFF'} ${c.probability}%`)
        .join(' · ');
      const seq = prev.seq + 1;
      commit({
        ...prev,
        seq,
        cardTypes: next.map((c) => ({ ...c })),
        admin: {
          ...prev.admin,
          actions: [
            buildAction(
              prev,
              'card_probability',
              'system',
              null,
              '카드 확률',
              '운영자 카드 확률 변경',
              detail,
              actor,
            ),
            ...prev.admin.actions,
          ],
        },
      });
      return { ok: true };
    },
    [commit, adminSession],
  );

  const resetMockData = useCallback(() => {
    const fresh = createInitialState();
    commit(fresh);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // ignore
    }
  }, [commit]);

  const value: MockContextValue = liveValue ?? {
    state,
    hydrated,
    currentUser,
    adminSession,
    adminReady,
    isLive: false,
    liveError: null,
    getUser,
    getStock,
    getTheme,
    getLeague,
    getMembers,
    getMember,
    getRanking,
    getMemberStats,
    getCardState,
    getActiveEffects,
    getLeagueOrders,
    ensureCards: async (leagueId: string) => ensureCards(leagueId),
    switchUser,
    reissueRecoveryCode: async () => ({ ok: false, error: 'not_configured' as SimpleError }),
    linkDevice: async () => ({ ok: false, error: 'not_configured' as SimpleError }),
    updateNickname: async (name: string) => updateNickname(name),
    updateAvatar: async (key: AvatarKey) => updateAvatar(key),
    createLeague: async (input: CreateLeagueInput) => createLeague(input),
    joinLeague: async (code: string) => joinLeague(code),
    editLeague: async (leagueId, patch) => editLeague(leagueId, patch),
    placeOrder: async (leagueId, stockId, side, quantity) =>
      placeOrder(leagueId, stockId, side, quantity),
    pickCard: async (leagueId, slot) => pickCard(leagueId, slot),
    pickCards: async (leagueId, slots) => {
      const cards: { slot: number; cardCode: CardCode }[] = [];
      for (const s of slots) {
        const r = pickCard(leagueId, s);
        if (!r.ok) return r;
        if (r.cardCode) cards.push({ slot: s, cardCode: r.cardCode });
      }
      return { ok: true, cards, cardCode: cards[cards.length - 1]?.cardCode };
    },
    useCard: async (leagueId, slot, targetUserId) => useCard(leagueId, slot, targetUserId),
    resetCards: async (leagueId) => resetCards(leagueId),
    closeLeagueByOwner: async (leagueId) => closeLeagueByOwner(leagueId),
    startTmLeague: async () => ({ ok: true }),
    advanceTm: async () => ({ ok: true }),
    addBots: async (leagueId, count) => addBots(leagueId, count),
    removeBot: async (leagueId, botUserId) => removeBot(leagueId, botUserId),
    adminDashboard: null,
    loadAdminDashboard: async () => undefined,
    adminLogin: async (password, actor) => adminLogin(password, actor),
    adminLogout: async () => adminLogout(),
    toggleAllowLeagueCreation: async () => toggleAllowLeagueCreation(),
    toggleStockSuspend: async (stockId) => toggleStockSuspend(stockId),
    forceCloseLeague: async (leagueId, reason) => forceCloseLeague(leagueId, reason),
    deleteLeague: async (leagueId, reason) => deleteLeague(leagueId, reason),
    saveCardTypes: async (next) => saveCardTypes(next),
    runManualSync: async () => ({ ok: false, error: 'not_configured' }),
    readyTm: async () => ({ ok: false, error: 'not_configured' }),
    tmReadyStatus: async () => null,
    resetMockData,
  };

  return <MockContext.Provider value={value}>{children}</MockContext.Provider>;
}

export function useMock() {
  const ctx = useContext(MockContext);
  if (!ctx) throw new Error('useMock must be used within MockProvider');
  return ctx;
}

export type { CardCode, CardType, League, LeagueStatus, LeagueType, Stock, User };
