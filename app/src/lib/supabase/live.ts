'use client';

/**
 * D-096 실연동 백엔드 훅 — isSupabaseConfigured()가 true일 때 MockProvider를 대신해
 * 실제 Supabase(익명 인증 · RLS 읽기 · DB 함수 RPC)로 같은 MockContextValue를 만든다.
 * DB 함수 이름·파라미터는 supabase/db.ts 에서 schema.sql 과 1:1로 맞춰 호출한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminLoginResult,
  AdminSession,
  CreateLeagueInput,
  JoinResult,
  MemberStats,
  MockContextValue,
  OrderResult,
  PickCardResult,
  RankedMember,
  SimpleError,
  UpdateNicknameResult,
  UseCardResult,
  User,
} from '@/lib/mock/MockProvider';
import type {
  CardCode,
  CardEvent,
  CardSlot,
  CardState,
  CardType,
  Effect,
  League,
  LeagueStatus,
  Member,
  MockState,
  NewsItem,
  Order,
  Stock,
  Theme,
} from '@/lib/mock/data';
import {
  AVATAR_STORAGE_KEY,
  CARD_CODES,
  getRememberedDeletedLeagues,
  isAvatarKey,
  kstDateOf,
  normalizeAvatarKey,
  rememberDeletedLeague,
  type AvatarKey,
} from '@/lib/mock/data';
import { getSupabaseBrowserClient } from './client';
import * as db from './db';
import type { AdminDashboardData, AdminRange } from '@/lib/admin/dashboard';
import type { ManualSyncResult } from '@/lib/admin/sync';

/* ------------------------------------------------------------------ */
/* 빈 상태 · 유틸                                                       */
/* ------------------------------------------------------------------ */

function createEmptyLiveState(): MockState {
  return {
    version: 1,
    currentUserId: '',
    nicknameSet: false,
    users: [{ id: '', nickname: '', isBot: false }],
    themes: [],
    stocks: [],
    news: [],
    leagues: [],
    members: [],
    orders: [],
    cardStates: [],
    cardTypes: [],
    effects: [],
    events: [],
    deletedLeagueIds: [],
    admin: {
      allowLeagueCreation: true,
      actions: [],
      syncLogs: [],
      loginFailCount: 0,
      loginBlockedUntil: null,
    },
    syncStats: {
      dbUsedMb: 0,
      dbLimitMb: 500,
      lastPurgeAt: '',
      lastPurgeLeagues: 0,
      lastPurgeUsers: 0,
      dailyMetrics: { metricDate: '', newUsers: 0, deviceLinks: 0, linkFailures: 0, linkBlocks: 0 },
      cardStats: {
        totalDraws: 0,
        counts: { order_block: 0, stock_lock: 0, cash_freeze: 0, fee_bomb: 0, shield: 0, peek: 0 },
        shieldBlocked: 0,
        attacksTotal: 0,
      },
    },
    seq: 0,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function kstDateString(offsetMs = 0): string {
  return new Date(Date.now() + 9 * 3600 * 1000 + offsetMs).toISOString().slice(0, 10);
}

/** 일반 리그 카드 하루(D)와 그 시작 시각: D 16:00 KST ~ D+1 16:00 KST */
function liveCardDay(): { cardDay: string; startMs: number } {
  const cardDay = kstDateString(-16 * 3600 * 1000);
  return { cardDay, startMs: Date.parse(`${cardDay}T16:00:00+09:00`) };
}

function leagueStatusOf(l: db.LeagueRow): LeagueStatus {
  if (l.closed_at) return 'closed';
  const today = kstDateString(0);
  if (l.league_type === 'live') {
    if (!l.start_date || !l.end_date) return 'scheduled';
    if (today < l.start_date) return 'scheduled';
    if (today > l.end_date) return 'closed';
    return 'active';
  }
  if (!l.started_at) return 'scheduled';
  const mins = l.tm_day_minutes ?? 5;
  const seq = Math.floor((Date.now() - Date.parse(l.started_at)) / (mins * 60000)) + 1;
  return seq > (l.tm_trading_days ?? 0) ? 'closed' : 'active';
}

function mapBotStrategy(s: db.UserRow['bot_strategy']): User['botStrategy'] {
  if (s === 'momentum') return 'trend';
  if (s === 'random' || s === 'hold') return s;
  return undefined;
}

function mapLeague(l: db.LeagueRow): League {
  return {
    id: l.id,
    name: l.name,
    ownerId: l.owner_id,
    themeId: l.theme_id,
    leagueType: l.league_type,
    status: leagueStatusOf(l),
    initialCash: num(l.initial_cash),
    startDate: l.start_date,
    endDate: l.end_date,
    tmStartDate: l.tm_start_date,
    tmTradingDays: l.tm_trading_days ?? undefined,
    tmDayMinutes: l.tm_day_minutes ?? undefined,
    inviteCode: l.invite_code,
    cardsPerDay: l.cards_per_day,
    sameTargetLimit: l.same_target_limit,
    nearbyCount: l.nearby_count,
    botFill: l.bot_fill,
    botCount: l.bot_count,
    createdAt: l.created_at,
    editedAt: l.edited_at,
    closedReason: l.closed_reason,
    closedAt: l.closed_at,
    startedAt: l.started_at,
    forceClosed: l.closed_reason === 'admin',
  };
}

function mapCardCode(code: unknown): CardCode | undefined {
  return typeof code === 'string' && (CARD_CODES as string[]).includes(code)
    ? (code as CardCode)
    : undefined;
}

/** DB 함수 오류(err.db.*) → UI 코드 매핑 */
function mapCardError(code: string | null): SimpleError {
  switch (code) {
    case 'err.db.card_unavailable':
    case 'err.db.no_cards':
    case 'err.db.bad_slots':
    case 'err.db.no_cards_enabled':
      return 'no_card';
    case 'err.db.already_picked':
    case 'err.db.already_picked ':
      return 'already_picked';
    case 'err.db.card_closed':
      return 'card_closed';
    case 'err.db.card_not_found':
    case 'err.db.bad_target':
    case 'err.db.target_required':
    case 'err.db.not_nearby':
      return 'not_found';
    case 'err.db.card_not_picked':
    case 'err.db.card_expired':
      return 'not_held';
    case 'err.db.card_already_used':
      return 'already_used';
    case 'err.db.card_not_usable':
      return 'shield_no_target';
    case 'err.db.self_target':
      return 'self_target';
    case 'err.db.same_target_limit':
      return 'target_limit';
    case 'err.db.effect_exists':
      return 'same_effect';
    case 'err.db.no_held_stock':
    case 'err.db.bad_locked_stock':
      return 'no_holding';
    default:
      return 'no_card';
  }
}

function mapLeagueError(code: string | null, mode: 'create' | 'join' | 'edit'): SimpleError {
  switch (code) {
    case 'err.db.max_active_leagues':
      return 'max_leagues';
    case 'err.db.league_creation_disabled':
      return 'creation_blocked';
    case 'err.db.bad_theme':
      return 'theme_required';
    case 'err.db.bad_name':
    case 'err.db.nickname_length':
    case 'err.db.nickname_reserved':
      return 'name_invalid';
    case 'err.db.bad_initial_cash':
      return 'cash_invalid';
    case 'err.db.bad_dates':
    case 'err.db.bad_tm_settings':
      return 'date_invalid';
    case 'err.db.not_owner':
      return 'not_owner';
    case 'err.db.league_not_found':
      return 'not_found';
    case 'err.db.already_started':
    case 'err.db.league_closed':
    case 'err.db.already_closed':
      return mode === 'join' ? 'started' : 'not_scheduled';
    case 'err.db.already_joined':
      return 'already';
    case 'err.db.league_full':
      return 'full';
    case 'err.db.invite_code_failed':
      return 'not_configured';
    case 'err.db.no_profile':
    case 'err.db.not_authenticated':
      return 'not_configured';
    default:
      return 'not_configured';
  }
}

function mapOrderError(
  info: db.DbErrorInfo | null,
  stockName: string,
  effects: Effect[],
  users: User[],
): Extract<OrderResult, { ok: false }> {
  const code = info?.code ?? null;
  const detail = info?.detail ?? {};
  switch (code) {
    case 'err.db.insufficient_cash':
      return { ok: false, error: 'insufficient_cash', max: num(detail.max_qty ?? 0) };
    case 'err.db.insufficient_shares':
      return { ok: false, error: 'insufficient_shares', held: num(detail.held ?? 0) };
    case 'err.db.order_blocked': {
      const eff = effects.find((e) => e.cardCode === 'order_block');
      return {
        ok: false,
        error: 'order_block',
        cardCode: 'order_block',
        fromName: users.find((u) => u.id === eff?.fromUserId)?.nickname ?? '?',
      };
    }
    case 'err.db.stock_locked': {
      const eff = effects.find((e) => e.cardCode === 'stock_lock');
      return {
        ok: false,
        error: 'stock_lock',
        cardCode: 'stock_lock',
        fromName: users.find((u) => u.id === eff?.fromUserId)?.nickname ?? '?',
        stockName,
      };
    }
    case 'err.db.stock_suspended':
      return { ok: false, error: 'suspended', stockName };
    case 'err.db.not_theme_stock':
      return { ok: false, error: 'not_in_theme' };
    case 'err.db.bad_quantity':
    case 'err.db.bad_side':
      return { ok: false, error: 'invalid_qty' };
    case 'err.db.order_closed':
      return { ok: false, error: 'closed' };
    case 'err.db.not_in_league':
      return { ok: false, error: 'not_member' };
    default:
      return { ok: false, error: 'not_found' };
  }
}

function buildHoldings(orders: Order[]): Member['holdings'] {
  const map = new Map<string, { quantity: number; avgPrice: number }>();
  const sorted = [...orders].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  for (const o of sorted) {
    const cur = map.get(o.stockId);
    if (o.side === 'buy') {
      const oldQ = cur?.quantity ?? 0;
      const oldAvg = cur?.avgPrice ?? 0;
      const newQ = oldQ + o.quantity;
      const avg = newQ > 0 ? Math.round((oldQ * oldAvg + o.quantity * o.price) / newQ) : o.price;
      map.set(o.stockId, { quantity: newQ, avgPrice: avg });
    } else {
      const newQ = (cur?.quantity ?? 0) - o.quantity;
      if (newQ <= 0) map.delete(o.stockId);
      else if (cur) map.set(o.stockId, { ...cur, quantity: newQ });
    }
  }
  return Array.from(map.entries()).map(([stockId, h]) => ({ stockId, ...h }));
}

/** D-115: 관리자 세션 만료로 로그인 화면에 왔을 때 한 번 보여 줄 안내 플래그(sessionStorage) */
export const ADMIN_EXPIRED_KEY = 'apewars.admin_expired';

/* ------------------------------------------------------------------ */
/* 훅                                                                  */
/* ------------------------------------------------------------------ */

export function useLiveBackend(enabled: boolean): MockContextValue | null {
  const pathname = usePathname() || '';
  const [state, setState] = useState<MockState>(() => createEmptyLiveState());
  const stateRef = useRef<MockState>(state);
  const commit = useCallback((next: MockState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const [hydrated, setHydrated] = useState(false);
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [adminReady, setAdminReady] = useState(false);
  // BO 운영 대시보드 실데이터(/api/admin/dashboard) — adminSession이 있을 때만 불러온다
  const [adminDashboard, setAdminDashboard] = useState<AdminDashboardData | null>(null);
  const adminRangeRef = useRef<AdminRange>('today');
  const adminDashSeqRef = useRef(0);
  const adminSessionRef = useRef<AdminSession | null>(null);
  useEffect(() => {
    adminSessionRef.current = adminSession;
  }, [adminSession]);
  // D-115: 관리자 세션 만료(401) → 세션을 비우고 만료 안내 플래그를 남긴다(admin/layout.tsx가 /admin/login으로 이동)
  const expireAdminSession = useCallback(() => {
    const had = adminSessionRef.current != null;
    adminDashSeqRef.current += 1;
    setAdminDashboard(null);
    setAdminSession(null);
    if (had) {
      try {
        sessionStorage.setItem(ADMIN_EXPIRED_KEY, '1');
      } catch {
        // ignore
      }
    }
  }, []);
  const [liveError, setLiveError] = useState<string | null>(null);
  const sbRef = useRef<SupabaseClient | null>(null);
  const ensuringRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const getSb = useCallback((): SupabaseClient => {
    if (!sbRef.current) sbRef.current = getSupabaseBrowserClient();
    return sbRef.current;
  }, []);

  /* ---------------- 카드 행 → 카드 상태/방패 효과 ---------------- */
  const applyDrawRows = useCallback(
    (leagueId: string, rows: db.MyCardDrawRow[]) => {
      const prev = stateRef.current;
      const myMember = prev.members.find(
        (m) => m.leagueId === leagueId && m.userId === prev.currentUserId,
      );
      if (!myMember || rows.length === 0) return;
      const drawDate = rows[0].draw_date;
      const slots: CardSlot[] = [...rows]
        .sort((a, b) => a.slot - b.slot)
        .map((r) => ({
          slot: r.slot,
          cardCode: (r.card_code as CardCode | null) ?? 'order_block',
          picked: !!r.picked_at,
          used: !!r.used_at,
          targetMemberId: r.target_member_id,
          targetStockId: r.target_stock_id,
          blockedByShield: r.blocked_by_shield,
          drawId: r.id,
          shieldConsumed: !!r.shield_consumed_at,
        }));
      const cardState: CardState = {
        leagueId,
        memberId: myMember.id,
        cardDay: drawDate,
        slots,
      };
      const cardStates = [
        ...prev.cardStates.filter((c) => !(c.leagueId === leagueId && c.memberId === myMember.id)),
        cardState,
      ];
      const shieldActive = rows.some(
        (r) => r.card_code === 'shield' && r.picked_at && !r.shield_consumed_at,
      );
      const effects: Effect[] = [
        ...prev.effects.filter(
          (e) =>
            !(
              e.leagueId === leagueId &&
              e.targetMemberId === myMember.id &&
              e.cardCode === 'shield'
            ),
        ),
        ...(shieldActive
          ? [
              {
                id: `shield-${myMember.id}-${drawDate}`,
                leagueId,
                cardCode: 'shield' as CardCode,
                fromUserId: prev.currentUserId,
                targetMemberId: myMember.id,
                cardDay: drawDate,
                stockId: null,
                consumed: false,
              },
            ]
          : []),
      ];
      commit({ ...prev, cardStates, effects });
    },
    [commit],
  );

  /* ---------------- 전체/부분 적재 ---------------- */
  const loadFromDb = useCallback(
    async (opts: { catalog: boolean }) => {
      if (!enabled) return;
      const sb = getSb();
      const prev = stateRef.current;

      let signed = true;
      try {
        signed = await db.signInAnonymouslyIfNeeded(sb);
      } catch {
        signed = false;
      }
      if (!signed) setLiveError('auth_failed');
      else setLiveError(null);

      let themes: Theme[] = prev.themes;
      let stocks: Stock[] = prev.stocks;
      let news: NewsItem[] = prev.news;
      let cardTypes: CardType[] = prev.cardTypes;
      let allowCreation = prev.admin.allowLeagueCreation;

      if (opts.catalog) {
        const [themeRows, stockRows, priceRows, cardRows, settings] = await Promise.all([
          db.fetchThemes(sb),
          db.fetchStocks(sb),
          db.fetchRecentPrices(sb),
          db.fetchCardTypes(sb),
          db.fetchAppSettings(sb),
        ]);

        const latestByStock = new Map<string, db.StockPriceRow>();
        const prevByStock = new Map<string, db.StockPriceRow>();
        const priceByStockDate = new Map<string, db.StockPriceRow>();
        let latestPriceDate = '';
        for (const p of priceRows) {
          priceByStockDate.set(`${p.stock_id}|${p.bas_dt}`, p);
          if (p.bas_dt > latestPriceDate) latestPriceDate = p.bas_dt;
          const cur = latestByStock.get(p.stock_id);
          if (!cur) latestByStock.set(p.stock_id, p);
          else if (!prevByStock.has(p.stock_id)) prevByStock.set(p.stock_id, p);
        }

        // D-112: 뉴스는 표시 중인 시세 기준일(latestPriceDate)과 같은 날짜의 stock_news만 읽는다.
        // 그 날짜 뉴스가 없으면 빈 배열 → 화면은 "관련 뉴스가 없어요" 안내를 보여 준다.
        const newsRows = latestPriceDate ? await db.fetchLatestNews(sb, latestPriceDate) : [];

        stocks = stockRows.map((s) => {
          const ownLatest = latestByStock.get(s.id);
          const stockBase = s.base_date ?? '';
          // 가장 최근 적재 기준일(stock_prices max bas_dt)의 행을 우선 사용한다 — 과거 기준일 값이 섞이지 않게
          const atLatestDate =
            latestPriceDate && (!stockBase || latestPriceDate >= stockBase)
              ? priceByStockDate.get(`${s.id}|${latestPriceDate}`)
              : undefined;
          const useRow =
            atLatestDate ??
            (ownLatest && (!stockBase || ownLatest.bas_dt === stockBase) ? ownLatest : undefined);
          const price = useRow ? num(useRow.close_price) : num(s.price);
          const prevRow = prevByStock.get(s.id);
          const prevPrice = prevRow ? num(prevRow.close_price) : num(s.prev_price) || price;
          let changeRate = 0;
          if (useRow && useRow.change_rate != null) {
            changeRate = round2(num(useRow.change_rate));
          } else if (prevPrice > 0) {
            changeRate = round2(((price - prevPrice) / prevPrice) * 100);
          }
          return {
            id: s.id,
            code: s.code,
            name: s.name,
            market: s.market,
            themeId: s.theme_id,
            price,
            prevPrice,
            changeRate,
            baseDate: useRow?.bas_dt ?? (stockBase || latestPriceDate),
            isSuspended: s.is_suspended,
            suspendedReason: s.suspended_reason,
          };
        });

        // 뉴스 제목 "헤드라인 - 언론사" 분리 (D-112: 최신 시세 기준일과 같은 bas_dt 행만 저장)
        news = newsRows
          .filter((n) => n.bas_dt === latestPriceDate)
          .map((n) => {
            const raw = n.title ?? '';
            const idx = raw.lastIndexOf(' - ');
            const title = idx > 0 ? raw.slice(0, idx) : raw;
            const publisher = idx > 0 ? raw.slice(idx + 3) : '';
            return {
              id: `news-${n.stock_id}-${n.rank}`,
              stockId: n.stock_id,
              rank: n.rank,
              title,
              publisher,
              link: n.link,
              // D-102: 표시 날짜도 KST 기준 날짜로 맞춘다(UTC pub_date를 그대로 자르면 하루 전으로 보임)
              pubDate: kstDateOf(n.pub_date, n.bas_dt),
              // D-112: 화면 필터가 시세 기준일과 뉴스 기준일을 직접 대조할 수 있게 기준일을 남긴다.
              baseDate: n.bas_dt,
            };
          });

        themes = themeRows.map((t) => ({
          id: t.id,
          name: t.name,
          stockIds: stockRows.filter((s) => s.theme_id === t.id).map((s) => s.id),
        }));

        cardTypes = cardRows
          .filter((c) => mapCardCode(c.code))
          .map((c) => ({
            code: c.code as CardCode,
            probability: num(c.probability),
            isEnabled: c.is_enabled,
          }));
        if (settings) allowCreation = settings.allow_league_creation;
      }

      let uid: string | null = null;
      try {
        uid = signed ? await db.currentUserId(sb) : null;
      } catch {
        uid = null;
      }

      let profile: db.UserRow | null = null;
      let leagueRows: db.LeagueRow[] = [];
      let memberRows: db.LeagueMemberRow[] = [];
      let userRows: db.UserRow[] = [];
      let orderRows: db.OrderRow[] = [];
      let eventRows: db.CardEventRow[] = [];
      let tmDayRows: db.TmDayRow[] = [];
      let excludedRows: Array<{ league_id: string; stock_id: string }> = [];

      if (uid) {
        const [p, lr, mr, ur, or, er, tr, ex] = await Promise.all([
          db.fetchProfile(sb, uid),
          db.fetchMyLeagues(sb),
          db.fetchLeagueMembers(sb),
          db.fetchVisibleUsers(sb),
          db.fetchMyOrders(sb),
          db.fetchMyCardEvents(sb),
          db.fetchTmDays(sb),
          db.fetchLeagueExcludedStocks(sb),
        ]);
        profile = p;
        leagueRows = lr;
        memberRows = mr;
        userRows = ur;
        orderRows = or;
        eventRows = er;
        tmDayRows = tr;
        excludedRows = ex;
        void db.touchDevice(sb);
      }

      // 다른 기기에서 복구 코드로 연결돼 이 기기의 device 행이 사라진 경우 감지
      try {
        if (uid && profile) {
          localStorage.setItem('apewars.had_profile', '1');
          localStorage.removeItem('apewars.logged_out');
        } else if (signed && !uid && localStorage.getItem('apewars.had_profile') === '1') {
          localStorage.setItem('apewars.logged_out', '1');
        }
      } catch {
        // storage unavailable
      }

      const currentUserId = uid && profile ? profile.id : '';
      const nicknameSet = Boolean(uid && profile);

      // D-107: 프로필 캐릭터 — DB 값 우선, 컬럼이 없거나 비었으면 기기 localStorage 폴백
      let localAvatar: AvatarKey | null = null;
      try {
        const raw = typeof window !== 'undefined' ? localStorage.getItem(AVATAR_STORAGE_KEY) : null;
        if (isAvatarKey(raw)) localAvatar = raw;
      } catch {
        localAvatar = null;
      }
      const profileAvatar: AvatarKey = normalizeAvatarKey(profile?.avatar_key || localAvatar);

      const users: User[] = [];
      if (profile) {
        users.push({ id: profile.id, nickname: profile.nickname, isBot: false, avatarKey: profileAvatar });
      }
      for (const u of userRows) {
        if (users.some((x) => x.id === u.id)) continue;
        users.push({
          id: u.id,
          nickname: u.nickname,
          isBot: u.is_bot,
          botStrategy: u.is_bot ? mapBotStrategy(u.bot_strategy) : undefined,
          avatarKey: u.is_bot ? undefined : normalizeAvatarKey(u.avatar_key),
        });
      }
      if (users.length === 0) users.push({ id: '', nickname: '', isBot: false });

      const excludedByLeague = new Map<string, string[]>();
      for (const ex of excludedRows) {
        const arr = excludedByLeague.get(ex.league_id) ?? [];
        arr.push(ex.stock_id);
        excludedByLeague.set(ex.league_id, arr);
      }
      const leagues = leagueRows.map((l) => ({
        ...mapLeague(l),
        excludedStockIds: excludedByLeague.get(l.id) ?? [],
      }));
      const leagueRawById = new Map(leagueRows.map((l) => [l.id, l]));
      const memberById = new Map(memberRows.map((m) => [m.id, m]));
      const memberToUser = new Map(memberRows.map((m) => [m.id, m.user_id]));

      const orders: Order[] = [];
      for (const o of orderRows) {
        const m = memberById.get(o.member_id);
        if (!m) continue;
        orders.push({
          id: o.id,
          leagueId: m.league_id,
          memberId: o.member_id,
          stockId: o.stock_id,
          side: o.side,
          quantity: o.quantity,
          price: num(o.price),
          cardDay: o.card_day,
          createdAt: o.created_at,
        });
      }

      const members: Member[] = memberRows.map((m) => {
        const isMe = m.user_id === currentUserId && currentUserId !== '';
        return {
          id: m.id,
          leagueId: m.league_id,
          userId: m.user_id,
          cash: num(m.cash),
          holdings: isMe
            ? buildHoldings(orders.filter((o) => o.memberId === m.id))
            : [],
          joinedAt: m.joined_at,
          finalReturn: m.final_return != null ? num(m.final_return) : null,
        };
      });

      // 카드 하루(오늘) 계산 — 일반 16:00 KST 기준, 타임머신 가상 날짜
      const liveDay = liveCardDay();
      const dayInfo = new Map<string, { cardDay: string | null; startMs: number | null }>();
      for (const l of leagueRows) {
        if (l.league_type === 'time_machine') {
          if (!l.started_at) {
            dayInfo.set(l.id, { cardDay: null, startMs: null });
            continue;
          }
          const mins = l.tm_day_minutes ?? 5;
          const seq = Math.floor((Date.now() - Date.parse(l.started_at)) / (mins * 60000)) + 1;
          const day = tmDayRows.find((t) => t.league_id === l.id && t.seq === seq);
          dayInfo.set(l.id, {
            cardDay: day?.bas_dt ?? null,
            startMs: Date.parse(l.started_at) + (seq - 1) * mins * 60000,
          });
        } else {
          dayInfo.set(l.id, liveDay);
        }
      }

      // 타임머신 가상 날짜별 테마 종목 시세(영업일 종가) 적재
      const tmPriceMap: Record<
        string,
        Record<string, { price: number; changeRate: number; baseDate: string }>
      > = {};
      for (const l of leagueRows) {
        if (l.league_type !== 'time_machine') continue;
        const info = dayInfo.get(l.id);
        if (!info?.cardDay) continue;
        const ids = stocks.filter((s) => s.themeId === l.theme_id).map((s) => s.id);
        if (ids.length === 0) continue;
        try {
          const priceRows = await db.fetchStockPricesForDate(sb, info.cardDay, ids);
          const map: Record<string, { price: number; changeRate: number; baseDate: string }> = {};
          for (const pr of priceRows) {
            map[pr.stock_id] = {
              price: num(pr.close_price),
              changeRate: num(pr.change_rate),
              baseDate: info.cardDay,
            };
          }
          if (Object.keys(map).length > 0) tmPriceMap[l.id] = map;
        } catch {
          // 시세 조회 실패는 다른 화면을 막지 않는다
        }
      }

      const hitDrawIds = new Set(
        eventRows.filter((e) => e.kind === 'hit' && e.draw_id).map((e) => e.draw_id as string),
      );

      const events: CardEvent[] = [];
      const effects: Effect[] = [];
      for (const ev of eventRows) {
        const info = dayInfo.get(ev.league_id);
        if (!info || info.startMs == null) continue;
        if (Date.parse(ev.created_at) < info.startMs) continue;
        if (ev.kind !== 'applied' && ev.kind !== 'blocked' && ev.kind !== 'hit' && ev.kind !== 'expired') continue;
        const payload = ev.payload ?? {};
        const code = mapCardCode(payload.card_code);
        const actorUserId = ev.actor_member_id ? memberToUser.get(ev.actor_member_id) : undefined;
        const targetUserId = ev.target_member_id ? memberToUser.get(ev.target_member_id) : undefined;
        events.push({
          id: `ev-${ev.id}`,
          leagueId: ev.league_id,
          kind: ev.kind,
          cardDay: info.cardDay ?? undefined,
          actorUserId,
          targetUserId,
          cardCode: code,
          drawId: ev.draw_id ?? undefined,
          createdAt: ev.created_at,
        });
        if (ev.kind === 'applied' && code) {
          const stockId =
            typeof payload.target_stock_id === 'string' ? payload.target_stock_id : null;
          const consumed = code === 'fee_bomb' && !!ev.draw_id && hitDrawIds.has(ev.draw_id);
          effects.push({
            id: `eff-${ev.id}`,
            leagueId: ev.league_id,
            cardCode: code,
            fromUserId: actorUserId ?? '',
            targetMemberId: ev.target_member_id ?? '',
            cardDay: info.cardDay ?? '',
            stockId,
            consumed,
          });
        }
      }

      // 내 방패 효과·카드 배분 상태는 이 적재가 도는 동안 바뀌었을 수 있으므로 최신 stateRef에서 보존
      const latest = stateRef.current;
      const prevShields = latest.effects.filter((e) => {
        if (e.cardCode !== 'shield') return false;
        const m = memberById.get(e.targetMemberId);
        return !!m && m.user_id === currentUserId;
      });

      const next: MockState = {
        version: 1,
        currentUserId,
        nicknameSet,
        users,
        themes,
        stocks,
        news,
        leagues,
        members,
        orders,
        cardStates: latest.cardStates.filter((c) => leagueRawById.has(c.leagueId)),
        cardTypes,
        effects: [...effects, ...prevShields],
        events,
        deletedLeagueIds: Array.from(
          new Set([...latest.deletedLeagueIds, ...getRememberedDeletedLeagues()]),
        ),
        tmPriceMap,
        admin: {
          ...prev.admin,
          allowLeagueCreation: allowCreation,
        },
        syncStats: prev.syncStats,
        seq: prev.seq + 1,
      };
      commit(next);

      // 서버 랭킹(수익률·순위) 보강 — service_role 라우트(/api/leagues/[id]/ranking)
      if (uid && profile && leagues.length > 0) {
        try {
          const { data: sess } = await sb.auth.getSession();
          const token = sess.session?.access_token ?? null;
          const results = await Promise.all(
            leagues
              .filter((l) => l.status !== 'scheduled')
              .map(async (l) => ({ leagueId: l.id, rows: await db.fetchLeagueRanking(l.id, token) })),
          );
          const byMember = new Map<string, db.RankingRow>();
          for (const r of results) {
            if (!r.rows) continue;
            for (const row of r.rows) byMember.set(row.member_id, row);
          }
          if (byMember.size > 0 && mountedRef.current) {
            const cur = stateRef.current;
            commit({
              ...cur,
              members: cur.members.map((m) => {
                const r = byMember.get(m.id);
                if (!r) return m;
                return { ...m, liveReturn: num(r.return_pct), livePos: r.pos };
              }),
            });
          }
        } catch {
          // 랭킹 보강 실패는 치명적이지 않다(내 수익률은 주문으로 계산)
        }
      }
    },
    [commit, enabled, getSb],
  );

  /* ---------------- 최초 적재 + 관리자 세션 확인 ---------------- */
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        await loadFromDb({ catalog: true });
      } catch {
        if (!cancelled) setLiveError('load_failed');
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, loadFromDb]);

  // QA 2회차: FO 페이지에서 /api/admin/session 401 콘솔 노이즈를 막기 위해
  // 관리자 경로(/admin*)에서만 세션 확인을 호출한다(API의 401 응답은 그대로 유지).
  // D-115: 401(30분 만료·위조)이면 만료 쿠키를 지우고 adminSession을 비워 /admin/login으로 보낸다.
  useEffect(() => {
    if (!enabled) {
      setAdminReady(true);
      return;
    }
    if (!pathname.startsWith('/admin')) {
      setAdminReady(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/session', { cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; session?: AdminSession }
          | null;
        if (cancelled) return;
        if (res.ok && json?.ok && json.session) {
          setAdminSession(json.session);
        } else if (res.status === 401) {
          expireAdminSession();
        }
      } catch {
        // 세션 없음
      } finally {
        if (!cancelled) setAdminReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, pathname, expireAdminSession]);

  // D-115: /admin* 화면에 머무는 동안에도 30초마다(그리고 탭으로 돌아올 때) 세션을 다시 확인해
  // 30분이 지나 401이 오면 로그인 화면으로 보낸다.
  useEffect(() => {
    if (!enabled || !adminSession) return undefined;
    if (!pathname.startsWith('/admin') || pathname === '/admin/login') return undefined;
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/admin/session', { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 401) expireAdminSession();
      } catch {
        // 네트워크 오류는 세션 만료로 보지 않는다
      }
    };
    const timer = window.setInterval(() => {
      void check();
    }, 30000);
    const onVis = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, adminSession, pathname, expireAdminSession]);

  // BO 대시보드: 세션 쿠키가 있는 /admin* 화면에서 실데이터를 불러온다(미인증·만료 401이면 세션을 비운다)
  const loadAdminDashboard = useCallback(
    async (range: AdminRange = adminRangeRef.current) => {
      if (!enabled) return;
      adminRangeRef.current = range;
      const seq = ++adminDashSeqRef.current;
      try {
        const res = await fetch(`/api/admin/dashboard?range=${range}`, { cache: 'no-store' });
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; data?: AdminDashboardData }
          | null;
        if (seq !== adminDashSeqRef.current) return;
        if (res.status === 401) {
          expireAdminSession();
          return;
        }
        if (res.ok && json?.ok && json.data) setAdminDashboard(json.data);
      } catch {
        // 대시보드 적재 실패는 다른 화면을 막지 않는다
      }
    },
    [enabled, expireAdminSession],
  );

  useEffect(() => {
    if (!enabled || !adminSession) return;
    if (!pathname.startsWith('/admin') || pathname === '/admin/login') return;
    void loadAdminDashboard(adminRangeRef.current);
  }, [enabled, adminSession, pathname, loadAdminDashboard]);

  // 경로 이동·탭 복귀 시 최신 상태를 다시 불러온다(기기 연결 변경·가상 날짜·랭킹 반영)
  const prevPathRef = useRef(pathname);
  useEffect(() => {
    if (!enabled || !hydrated) return;
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;
    void loadFromDb({ catalog: false }).catch(() => undefined);
  }, [pathname, enabled, hydrated, loadFromDb]);

  useEffect(() => {
    if (!enabled) return undefined;
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void loadFromDb({ catalog: false }).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [enabled, loadFromDb]);

  /* ---------------- getters ---------------- */
  const currentUser = useMemo<User>(() => {
    return state.users.find((u) => u.id === state.currentUserId) ?? state.users[0] ?? {
      id: '',
      nickname: '',
      isBot: false,
    };
  }, [state.users, state.currentUserId]);

  const getUser = useCallback(
    (userId: string) => state.users.find((u) => u.id === userId),
    [state.users],
  );
  const getStock = useCallback(
    (stockId: string, leagueId?: string) => {
      const base = state.stocks.find((s) => s.id === stockId);
      if (!base) return undefined;
      const tm = leagueId ? state.tmPriceMap?.[leagueId]?.[stockId] : undefined;
      if (tm) {
        return {
          ...base,
          price: tm.price,
          changeRate: tm.changeRate,
          baseDate: tm.baseDate,
        };
      }
      return base;
    },
    [state.stocks, state.tmPriceMap],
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
      if (member.liveReturn != null) {
        const total = Math.round(league.initialCash * (1 + member.liveReturn / 100));
        return {
          cash: member.cash,
          holdingsValue: Math.max(0, total - member.cash),
          total,
          returnPct: member.liveReturn,
        };
      }
      const holdingsValue = member.holdings.reduce((sum, h) => {
        const st = state.stocks.find((s) => s.id === h.stockId);
        const tm = state.tmPriceMap?.[league.id]?.[h.stockId];
        return sum + h.quantity * (tm?.price ?? st?.price ?? 0);
      }, 0);
      const total = member.cash + holdingsValue;
      const returnPct = round2(((total - league.initialCash) / league.initialCash) * 100);
      return { cash: member.cash, holdingsValue, total, returnPct };
    },
    [state.stocks, state.tmPriceMap],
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
        if (a.member.livePos != null && b.member.livePos != null && a.member.livePos !== b.member.livePos) {
          return a.member.livePos - b.member.livePos;
        }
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
      const member = state.members.find((m) => m.leagueId === leagueId && m.userId === uid);
      if (!member) return undefined;
      return state.cardStates.find((c) => c.leagueId === leagueId && c.memberId === member.id);
    },
    [state.cardStates, state.members, state.currentUserId],
  );

  const getActiveEffects = useCallback(
    (leagueId: string, userId?: string) => {
      const uid = userId ?? state.currentUserId;
      const member = state.members.find((m) => m.leagueId === leagueId && m.userId === uid);
      if (!member) return [];
      return state.effects.filter(
        (e) => e.leagueId === leagueId && e.targetMemberId === member.id && !e.consumed,
      );
    },
    [state.effects, state.members, state.currentUserId],
  );

  const getLeagueOrders = useCallback(
    (leagueId: string, userId?: string) => {
      const uid = userId ?? state.currentUserId;
      const member = state.members.find((m) => m.leagueId === leagueId && m.userId === uid);
      if (!member) return [];
      return state.orders
        .filter((o) => o.leagueId === leagueId && o.memberId === member.id)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    [state.orders, state.members, state.currentUserId],
  );

  /**
   * D-118: 가상일이 바뀌었으면 오늘 카드를 다시 배분한다.
   * 상태를 다시 읽은 뒤 현재 가상일 기준일(tmPriceMap baseDate)과 내 cardState.cardDay가 다르면
   * draw_cards를 다시 불러 새 가상일 카드 5장을 배분·표시한다(이전 날 카드 상태 교체).
   */
  const reloadAndRefreshCards = useCallback(
    async (sb: SupabaseClient, leagueId: string) => {
      await loadFromDb({ catalog: false });
      try {
        const st = stateRef.current;
        const me = st.members.find((m) => m.leagueId === leagueId && m.userId === st.currentUserId);
        const cur = st.cardStates.find((c) => c.leagueId === leagueId && c.memberId === me?.id);
        const today = Object.values(st.tmPriceMap?.[leagueId] ?? {})[0]?.baseDate ?? null;
        if (today && cur?.cardDay === today) return;
        const { rows, error } = await db.rpcDrawCards(sb, leagueId);
        if (!error && rows.length > 0) applyDrawRows(leagueId, rows);
      } catch {
        // 카드 재배분 실패는 다른 상태를 막지 않는다
      }
    },
    [applyDrawRows, loadFromDb],
  );

  /* ---------------- actions ---------------- */
  const ensureCards = useCallback(
    async (leagueId: string) => {
      if (!enabled) return;
      if (ensuringRef.current.has(leagueId)) return;
      ensuringRef.current.add(leagueId);
      try {
        const sb = getSb();
        const { rows, error } = await db.rpcDrawCards(sb, leagueId);
        if (!error && rows.length > 0) applyDrawRows(leagueId, rows);
      } catch {
        // 실패해도 페이지를 막지 않는다(다음 가상일·advanceTm에서 다시 시도)
      } finally {
        ensuringRef.current.delete(leagueId);
      }
    },
    [applyDrawRows, enabled, getSb],
  );

  const refreshLive = useCallback(async () => {
    if (!enabled) return;
    ensuringRef.current.clear();
    await loadFromDb({ catalog: true });
  }, [enabled, loadFromDb]);

  const switchUser = useCallback((_userId: string) => {
    // 실연동에서는 브라우저 익명 계정 1개만 사용한다(사용자 전환 없음)
  }, []);

  const updateNickname = useCallback(
    async (name: string): Promise<UpdateNicknameResult> => {
      const trimmed = name.trim();
      if (trimmed.length < 2 || trimmed.length > 12) return { ok: false, error: 'name_invalid' };
      const prev = stateRef.current;
      if (prev.nicknameSet) {
        // 스키마에 닉네임 변경 RPC가 없다(create_profile만 존재) — 생성 후에는 바꿀 수 없다.
        return { ok: false, error: 'name_invalid' };
      }
      try {
        const sb = getSb();
        const { data, error } = await db.createProfile(sb, trimmed);
        if (error || !data) {
          const c = error?.code;
          if (c === 'err.db.already_profile') {
            await loadFromDb({ catalog: false });
            return { ok: false, error: 'name_invalid' };
          }
          if (c === 'err.db.nickname_length' || c === 'err.db.nickname_reserved') {
            return { ok: false, error: 'name_invalid' };
          }
          if (c === 'err.db.not_authenticated') return { ok: false, error: 'not_configured' };
          return { ok: false, error: 'name_invalid' };
        }
        await loadFromDb({ catalog: false });
        return { ok: true, recoveryCode: data.recovery_code };
      } catch {
        return { ok: false, error: 'not_configured' };
      }
    },
    [getSb, loadFromDb],
  );

  // D-107: 내 프로필 캐릭터 저장 — set_my_avatar RPC, 실패(오프라인·미적용 DB) 시 localStorage 폴백
  const updateAvatar = useCallback(
    async (key: AvatarKey): Promise<{ ok: boolean; error?: SimpleError }> => {
      if (!isAvatarKey(key)) return { ok: false, error: 'avatar_invalid' as SimpleError };
      const applyLocal = () => {
        const cur = stateRef.current;
        commit({
          ...cur,
          users: cur.users.map((u) =>
            u.id === cur.currentUserId && !u.isBot ? { ...u, avatarKey: key } : u,
          ),
        });
        try {
          localStorage.setItem(AVATAR_STORAGE_KEY, key);
        } catch {
          // storage may be unavailable
        }
      };
      try {
        const sb = getSb();
        const { user, error } = await db.rpcSetMyAvatar(sb, key);
        if (!error && user) {
          applyLocal();
          return { ok: true };
        }
        if (error?.code === 'err.db.bad_avatar') {
          return { ok: false, error: 'avatar_invalid' as SimpleError };
        }
        // 오프라인·마이그레이션 전 DB(함수 없음)·세션 없음: 기기에만 저장
        applyLocal();
        return { ok: true };
      } catch {
        applyLocal();
        return { ok: true };
      }
    },
    [commit, getSb],
  );

  const reissueRecoveryCode = useCallback(async () => {
    try {
      const sb = getSb();
      const { code, error } = await db.reissueRecoveryCode(sb);
      if (error || !code) {
        return {
          ok: false,
          error: error?.code === 'err.db.not_authenticated' ? ('not_configured' as SimpleError) : ('not_found' as SimpleError),
        };
      }
      return { ok: true, code };
    } catch {
      return { ok: false, error: 'not_configured' as SimpleError };
    }
  }, [getSb]);

  const linkDevice = useCallback(
    async (code: string) => {
      try {
        const sb = getSb();
        const { data, error } = await db.linkDevice(sb, code, null);
        if (error) return { ok: false, error: 'not_found' as SimpleError };
        if (data && data.ok) {
          await loadFromDb({ catalog: false });
          return { ok: true, nickname: data.nickname };
        }
        const e = data?.error ?? '';
        if (e.includes('recovery_blocked')) return { ok: false, error: 'blocked' as SimpleError };
        return { ok: false, error: 'not_found' as SimpleError };
      } catch {
        return { ok: false, error: 'not_configured' as SimpleError };
      }
    },
    [getSb, loadFromDb],
  );

  const callLeagueHistory = useCallback(
    async (leagueId: string): Promise<{ ok: boolean; error?: SimpleError }> => {
      try {
        const sb = getSb();
        const { data: sess } = await sb.auth.getSession();
        const token = sess.session?.access_token;
        if (!token) return { ok: false, error: 'not_configured' };
        const res = await fetch(`/api/leagues/${encodeURIComponent(leagueId)}/history`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (res.ok && json?.ok) return { ok: true };
        return { ok: false, error: 'history_failed' };
      } catch {
        return { ok: false, error: 'history_failed' };
      }
    },
    [getSb],
  );

  const createLeague = useCallback(
    async (input: CreateLeagueInput) => {
      try {
        const sb = getSb();
        const name = input.name.trim();
        const { league, error } = await db.rpcCreateLeague(sb, {
          name,
          themeId: input.themeId,
          leagueType: input.leagueType,
          initialCash: input.initialCash,
          startDate: input.leagueType === 'live' ? input.startDate : null,
          endDate: input.leagueType === 'live' ? input.endDate : null,
          tmStartDate: input.leagueType === 'time_machine' ? input.tmStartDate ?? null : null,
          tmTradingDays: input.leagueType === 'time_machine' ? input.tmTradingDays ?? null : null,
          tmDayMinutes: input.leagueType === 'time_machine' ? input.tmDayMinutes ?? null : null,
          cardsPerDay: input.cardsPerDay,
          sameTargetLimit: input.sameTargetLimit,
          nearbyCount: input.nearbyCount,
          botFill: input.botFill,
          botCount: input.botCount,
        });
        if (error || !league) {
          return { ok: false, error: mapLeagueError(error?.code ?? null, 'create') };
        }
        // 타임머신: 과거 종가·tm_days·제외 종목을 준비하지 못하면 고아 리그를 남기지 않는다
        if (input.leagueType === 'time_machine') {
          const hist = await callLeagueHistory(league.id);
          if (!hist.ok) {
            try {
              await db.rpcDeleteMyLeague(sb, league.id);
            } catch {
              // 삭제 실패는 무시
            }
            return { ok: false, error: 'history_failed' as SimpleError };
          }
        }
        await loadFromDb({ catalog: false });
        return { ok: true, leagueId: league.id };
      } catch {
        return { ok: false, error: 'not_configured' as SimpleError };
      }
    },
    [getSb, loadFromDb, callLeagueHistory],
  );

  const joinLeague = useCallback(
    async (rawCode: string): Promise<JoinResult> => {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      try {
        const sb = getSb();
        const { league, error } = await db.rpcJoinLeague(sb, code);
        if (error || !league) {
          const c = error?.code ?? null;
          if (c === 'err.db.already_joined') {
            const mine = stateRef.current.leagues.find(
              (l) => l.inviteCode.toUpperCase() === code,
            );
            return { ok: false, error: 'already', leagueId: mine?.id, leagueName: mine?.name };
          }
          return { ok: false, error: mapLeagueError(c, 'join') };
        }
        await loadFromDb({ catalog: false });
        return { ok: true, leagueId: league.id, leagueName: league.name };
      } catch {
        return { ok: false, error: 'not_configured' };
      }
    },
    [getSb, loadFromDb],
  );

  const editLeague = useCallback(
    async (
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
      try {
        const sb = getSb();
        const league = stateRef.current.leagues.find((l) => l.id === leagueId);
        const { error } = await db.rpcUpdateLeague(sb, leagueId, {
          name: patch.name,
          initialCash: patch.initialCash,
          startDate: league?.leagueType === 'live' ? patch.startDate : null,
          endDate: league?.leagueType === 'live' ? patch.endDate : null,
          tmStartDate: league?.leagueType === 'time_machine' ? patch.tmStartDate ?? null : null,
          tmTradingDays:
            league?.leagueType === 'time_machine' ? patch.tmTradingDays ?? null : null,
        });
        if (error) return { ok: false, error: mapLeagueError(error.code, 'edit') };
        if (league?.leagueType === 'time_machine') {
          const hist = await callLeagueHistory(leagueId);
          await loadFromDb({ catalog: false });
          if (!hist.ok) return { ok: false, error: 'history_failed' as SimpleError };
          return { ok: true };
        }
        await loadFromDb({ catalog: false });
        return { ok: true };
      } catch {
        return { ok: false, error: 'not_configured' as SimpleError };
      }
    },
    [getSb, loadFromDb, callLeagueHistory],
  );

  const placeOrder = useCallback(
    async (
      leagueId: string,
      stockId: string,
      side: 'buy' | 'sell',
      quantity: number,
    ): Promise<OrderResult> => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' };
      if (league.status === 'scheduled') return { ok: false, error: 'before_start' };
      if (league.status === 'closed') return { ok: false, error: 'closed' };
      const stock = prev.stocks.find((s) => s.id === stockId);
      if (!stock) return { ok: false, error: 'not_found' };
      if (stock.themeId !== league.themeId) return { ok: false, error: 'not_in_theme' };
      if (stock.isSuspended) return { ok: false, error: 'suspended', stockName: stock.name };
      if (!Number.isInteger(quantity) || quantity <= 0) return { ok: false, error: 'invalid_qty' };
      try {
        const sb = getSb();
        const { row, error } = await db.rpcPlaceOrder(sb, leagueId, stockId, side, quantity);
        if (error || !row) {
          const member = prev.members.find(
            (m) => m.leagueId === leagueId && m.userId === prev.currentUserId,
          );
          const myEffects = prev.effects.filter(
            (e) => e.leagueId === leagueId && e.targetMemberId === member?.id && !e.consumed,
          );
          return mapOrderError(error, stock.name, myEffects, prev.users);
        }
        const bomb = prev.effects.find(
          (e) =>
            e.leagueId === leagueId &&
            e.targetMemberId ===
              prev.members.find((m) => m.leagueId === leagueId && m.userId === prev.currentUserId)
                ?.id &&
            e.cardCode === 'fee_bomb' &&
            !e.consumed,
        );
        const price = num(row.price);
        const fee = bomb ? Math.round(price * quantity * 0.01) : 0;
        await loadFromDb({ catalog: false });
        const order: Order = {
          id: row.id,
          leagueId,
          memberId: row.member_id,
          stockId: row.stock_id,
          side: row.side,
          quantity: row.quantity,
          price,
          cardDay: row.card_day,
          createdAt: row.created_at,
        };
        return { ok: true, order, fee };
      } catch {
        return { ok: false, error: 'not_found' };
      }
    },
    [getSb, loadFromDb],
  );

  const pickCards = useCallback(
    async (leagueId: string, slots: number[]): Promise<PickCardResult> => {
      try {
        const sb = getSb();
        const unique = Array.from(new Set(slots)).sort((a, b) => a - b);
        const { rows, error } = await db.rpcPickCards(sb, leagueId, unique);
        if (error) return { ok: false, error: mapCardError(error.code) };
        applyDrawRows(leagueId, rows);
        const cards = unique
          .map((s) => {
            const r = rows.find((x) => x.slot === s);
            return r && r.card_code
              ? { slot: s, cardCode: r.card_code as CardCode }
              : null;
          })
          .filter((x): x is { slot: number; cardCode: CardCode } => !!x);
        return { ok: true, cards, cardCode: cards[0]?.cardCode };
      } catch {
        return { ok: false, error: 'no_card' };
      }
    },
    [applyDrawRows, getSb],
  );

  const pickCard = useCallback(
    async (leagueId: string, slot: number): Promise<PickCardResult> => {
      return pickCards(leagueId, [slot]);
    },
    [pickCards],
  );

  const useCard = useCallback(
    async (leagueId: string, slotNum: number, targetUserId: string): Promise<UseCardResult> => {
      const prev = stateRef.current;
      const league = prev.leagues.find((l) => l.id === leagueId);
      if (!league) return { ok: false, error: 'not_found' };
      if (league.status !== 'active') return { ok: false, error: 'not_found' };
      const actorId = prev.currentUserId;
      if (!targetUserId) return { ok: false, error: 'not_found' };
      if (targetUserId === actorId) return { ok: false, error: 'self_target' };
      const cs = getCardState(leagueId);
      const slot = cs?.slots.find((s) => s.slot === slotNum);
      if (!cs || !slot) return { ok: false, error: 'no_card' };
      if (!slot.picked) return { ok: false, error: 'not_held' };
      if (slot.used) return { ok: false, error: 'already_used' };
      if (slot.cardCode === 'shield') return { ok: false, error: 'shield_no_target' };
      const target = prev.members.find((m) => m.leagueId === leagueId && m.userId === targetUserId);
      if (!target) return { ok: false, error: 'not_found' };
      let drawId = slot.drawId;
      try {
        const sb = getSb();
        if (!drawId) {
          const fresh = await db.rpcDrawCards(sb, leagueId);
          if (!fresh.error && fresh.rows.length > 0) {
            applyDrawRows(leagueId, fresh.rows);
            drawId = fresh.rows.find((r) => r.slot === slotNum)?.id;
          }
        }
        if (!drawId) return { ok: false, error: 'no_card' };
        const { row, error } = await db.rpcUseCard(sb, drawId, target.id, null);
        if (error || !row) return { ok: false, error: mapCardError(error?.code ?? null) };
        await loadFromDb({ catalog: false });
        const refresh = await db.rpcDrawCards(sb, leagueId);
        if (!refresh.error && refresh.rows.length > 0) applyDrawRows(leagueId, refresh.rows);
        const cur = stateRef.current;
        const targetUser = cur.users.find((u) => u.id === targetUserId);
        const lockedStock = row.target_stock_id
          ? cur.stocks.find((s) => s.id === row.target_stock_id)
          : null;
        return {
          ok: true,
          blocked: !!row.blocked_by_shield,
          cardCode: row.card_code as CardCode,
          targetName: targetUser?.nickname ?? '',
          targetUserId,
          lockedStockName: lockedStock?.name,
        };
      } catch {
        return { ok: false, error: 'no_card' };
      }
    },
    [applyDrawRows, getCardState, getSb, loadFromDb],
  );

  const resetCards = useCallback(
    async (leagueId: string) => {
      if (!enabled) return;
      try {
        const sb = getSb();
        const { rows, error } = await db.rpcDrawCards(sb, leagueId);
        if (!error && rows.length > 0) applyDrawRows(leagueId, rows);
      } catch {
        // 무시 — 실연동에서는 다시 받기가 아니라 현재 배분을 다시 읽는다
      }
    },
    [applyDrawRows, enabled, getSb],
  );

  const closeLeagueByOwner = useCallback(
    async (leagueId: string) => {
      try {
        const sb = getSb();
        const { error } = await db.rpcCloseLeague(sb, leagueId);
        if (error) {
          const c = error.code;
          if (c === 'err.db.not_owner') return { ok: false, error: 'not_owner' as SimpleError };
          if (c === 'err.db.already_closed') return { ok: false, error: 'already_closed' as SimpleError };
          if (c === 'err.db.league_not_found') return { ok: false, error: 'not_found' as SimpleError };
          return { ok: false, error: 'not_configured' as SimpleError };
        }
        await loadFromDb({ catalog: false });
        return { ok: true };
      } catch {
        return { ok: false, error: 'not_configured' as SimpleError };
      }
    },
    [getSb, loadFromDb],
  );

  // 타임머신 리그 시작(리그장) 및 가상 날짜 진행(접속 시 advance_tm)
  const startTmLeague = useCallback(
    async (leagueId: string): Promise<{ ok: boolean; error?: SimpleError }> => {
      try {
        const sb = getSb();
        const { league, error } = await db.rpcStartTmLeague(sb, leagueId);
        if (error || !league) {
          const c = error?.code ?? null;
          if (c === 'err.db.not_owner') return { ok: false, error: 'not_owner' };
          if (c === 'err.db.league_not_found') return { ok: false, error: 'not_found' };
          if (c === 'err.db.already_started' || c === 'err.db.already_closed') {
            return { ok: false, error: 'not_scheduled' };
          }
          if (c === 'err.db.tm_days_not_ready') return { ok: false, error: 'history_failed' };
          return { ok: false, error: 'not_configured' };
        }
        await loadFromDb({ catalog: false });
        return { ok: true };
      } catch {
        return { ok: false, error: 'not_configured' };
      }
    },
    [getSb, loadFromDb],
  );

  const advanceTm = useCallback(
    async (leagueId: string): Promise<{ ok: boolean; error?: SimpleError }> => {
      try {
        const sb = getSb();
        const { error } = await db.rpcAdvanceTm(sb, leagueId);
        if (error) return { ok: false, error: 'not_configured' };
        // D-118: 상태를 다시 읽고, 새 가상일이면 카드 5장을 다시 배분한다
        await reloadAndRefreshCards(sb, leagueId);
        return { ok: true };
      } catch {
        return { ok: false, error: 'not_configured' };
      }
    },
    [getSb, reloadAndRefreshCards],
  );


  // D-108: 타임머신 Ready — 사람 참가자가 모두 매매까지 마치면 다음 가상일로 넘어간다
  const readyTm = useCallback(
    async (leagueId: string): Promise<{ ok: boolean; error?: SimpleError; allDone?: boolean; advanced?: boolean }> => {
      try {
        const sb = getSb();
        const { data, error } = await db.rpcTmReady(sb, leagueId);
        if (error) {
          if (error.code === 'err.db.card_unavailable') return { ok: false, error: 'no_card' };
          if (error.code === 'err.db.not_in_league') return { ok: false, error: 'not_member' };
          return { ok: false, error: 'not_configured' };
        }
        await reloadAndRefreshCards(sb, leagueId);
        return {
          ok: true,
          allDone: Boolean(data?.all_done),
          advanced: Boolean(data?.advanced),
        };
      } catch {
        return { ok: false, error: 'not_configured' };
      }
    },
    [getSb, reloadAndRefreshCards],
  );

  const tmReadyStatus = useCallback(
    async (leagueId: string) => {
      try {
        const sb = getSb();
        return await db.rpcTmReadyStatus(sb, leagueId);
      } catch {
        return null;
      }
    },
    [getSb],
  );

  // D-106: 방장이 시작 전(scheduled) 방에 봇을 수동 추가한다(rpc add_my_bots)
  const addBots = useCallback(
    async (leagueId: string, count = 1) => {
      try {
        const sb = getSb();
        const want = Math.max(1, Math.floor(count) || 1);
        let added = 0;
        for (let i = 0; i < want; i++) {
          const res = await db.rpcAddMyBots(sb, leagueId, 1);
          if (res.error) {
            const c = res.error.code;
            if (c === 'err.db.not_owner') return { ok: false, added, error: 'not_owner' as SimpleError };
            if (c === 'err.db.already_started') {
              return { ok: false, added, error: 'not_scheduled' as SimpleError };
            }
            if (c === 'err.db.league_closed') {
              return { ok: false, added, error: 'already_closed' as SimpleError };
            }
            if (c === 'err.db.league_not_found') {
              return { ok: false, added, error: 'not_found' as SimpleError };
            }
            return { ok: false, added, error: 'not_configured' as SimpleError };
          }
          if (res.count <= 0) break;
          added += res.count;
        }
        await loadFromDb({ catalog: false });
        return { ok: true, added };
      } catch {
        return { ok: false, error: 'not_configured' as SimpleError };
      }
    },
    [getSb, loadFromDb],
  );

  // D-113: 방장이 시작 전(scheduled) 대기 방에서 봇 한 명을 뺀다(rpc remove_my_bot)
  const removeBot = useCallback(
    async (leagueId: string, botUserId: string) => {
      try {
        const sb = getSb();
        const res = await db.rpcRemoveMyBot(sb, leagueId, botUserId);
        if (res.error) {
          const c = res.error.code;
          if (c === 'err.db.not_owner') return { ok: false, error: 'not_owner' as SimpleError };
          if (c === 'err.db.already_started') {
            return { ok: false, error: 'not_scheduled' as SimpleError };
          }
          if (c === 'err.db.league_closed') {
            return { ok: false, error: 'already_closed' as SimpleError };
          }
          if (c === 'err.db.league_not_found') {
            return { ok: false, error: 'not_found' as SimpleError };
          }
          if (c === 'err.db.not_bot') return { ok: false, error: 'not_bot' as SimpleError };
          return { ok: false, error: 'not_configured' as SimpleError };
        }
        await loadFromDb({ catalog: false });
        return { ok: true, removed: res.removed };
      } catch {
        return { ok: false, error: 'not_configured' as SimpleError };
      }
    },
    [getSb, loadFromDb],
  );

  /* ---------------- BO (인증 API + 서버 액션) ---------------- */
  const adminLogin = useCallback(async (password: string, actorRaw: string): Promise<AdminLoginResult> => {
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, actor: actorRaw }),
      });
      const json = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            error?: string;
            remaining?: number;
            blockedUntil?: number;
            message?: string;
            session?: AdminSession;
          }
        | null;
      if (json?.ok && json.session) {
        try {
          sessionStorage.removeItem(ADMIN_EXPIRED_KEY);
        } catch {
          // ignore
        }
        setAdminSession(json.session);
        return { ok: true };
      }
      if (json?.error === 'blocked') {
        return { ok: false, error: 'blocked', blockedUntil: json.blockedUntil };
      }
      if (json?.error === 'not_configured') {
        return { ok: false, error: 'not_configured', message: json.message };
      }
      return { ok: false, error: 'wrong', remaining: json?.remaining };
    } catch {
      return { ok: false, error: 'not_configured', message: '서버에 연결하지 못했어요.' };
    }
  }, []);

  const adminLogout = useCallback(async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // 무시
    }
    adminDashSeqRef.current += 1;
    setAdminDashboard(null);
    setAdminSession(null);
    try {
      sessionStorage.removeItem(ADMIN_EXPIRED_KEY);
    } catch {
      // ignore
    }
  }, []);

  const runAdminAction = useCallback(
    async (payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/admin/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; error?: string }
          | null;
        if (res.status === 401) {
          // D-115: 30분 만료 → 만료 쿠키는 서버가 지우고, 화면은 /admin/login으로 이동
          expireAdminSession();
          return { ok: false, error: 'unauthorized' };
        }
        if (!json?.ok) return { ok: false, error: json?.error ?? 'failed' };
        await loadFromDb({ catalog: true });
        if (pathname.startsWith('/admin') && pathname !== '/admin/login') {
          await loadAdminDashboard();
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'failed' };
      }
    },
    [loadFromDb, loadAdminDashboard, pathname, expireAdminSession],
  );

  const toggleAllowLeagueCreation = useCallback(async () => {
    const next = !stateRef.current.admin.allowLeagueCreation;
    await runAdminAction({ action: 'toggle_league_creation', allow: next });
  }, [runAdminAction]);

  const toggleStockSuspend = useCallback(
    async (stockId: string) => {
      const stock = stateRef.current.stocks.find((s) => s.id === stockId);
      if (!stock) return { ok: false };
      const res = await runAdminAction({
        action: 'stock_suspend',
        stockId,
        suspended: !stock.isSuspended,
      });
      return { ok: res.ok };
    },
    [runAdminAction],
  );

  const forceCloseLeague = useCallback(
    async (leagueId: string, reasonRaw: string) => {
      const reason = reasonRaw.trim();
      if (!reason) return { ok: false, error: 'reason_required' as SimpleError };
      const res = await runAdminAction({ action: 'force_close', leagueId, reason });
      if (res.ok) return { ok: true };
      if (res.error === 'already_closed') return { ok: false, error: 'already_closed' as SimpleError };
      if (res.error === 'not_found') return { ok: false, error: 'not_found' as SimpleError };
      return { ok: false, error: 'not_configured' as SimpleError };
    },
    [runAdminAction],
  );

  const deleteLeague = useCallback(
    async (leagueId: string, reasonRaw?: string) => {
      // D-104: 사유 미지정 호출은 방장 본인의 시작 전 방 삭제(delete_my_league RPC)
      if (reasonRaw === undefined) {
        try {
          const sb = getSb();
          const { error } = await db.rpcDeleteMyLeague(sb, leagueId);
          if (error) {
            const c = error.code;
            if (c === 'err.db.not_owner') return { ok: false, error: 'not_owner' as SimpleError };
            if (c === 'err.db.already_started') return { ok: false, error: 'not_scheduled' as SimpleError };
            if (c === 'err.db.league_closed') return { ok: false, error: 'already_closed' as SimpleError };
            if (c === 'err.db.league_not_found') return { ok: false, error: 'not_found' as SimpleError };
            return { ok: false, error: 'not_configured' as SimpleError };
          }
          // 직접 삭제한 리그 링크를 다시 열었을 때 '삭제된 리그예요'를 보여 준다(FO-43)
          rememberDeletedLeague(leagueId);
          await loadFromDb({ catalog: false });
          return { ok: true };
        } catch {
          return { ok: false, error: 'not_configured' as SimpleError };
        }
      }
      // BO: 강제 중지된 방 삭제(사유 필수)
      const reason = reasonRaw.trim();
      if (!reason) return { ok: false, error: 'reason_required' as SimpleError };
      const res = await runAdminAction({ action: 'delete_league', leagueId, reason });
      if (res.ok) return { ok: true };
      if (res.error === 'not_closed') return { ok: false, error: 'not_forced' as SimpleError };
      if (res.error === 'not_found') return { ok: false, error: 'not_found' as SimpleError };
      if (res.error === 'reason_required') return { ok: false, error: 'reason_required' as SimpleError };
      return { ok: false, error: 'not_configured' as SimpleError };
    },
    [runAdminAction, getSb, loadFromDb],
  );

  const saveCardTypes = useCallback(
    async (next: CardType[]) => {
      const items = next.map((c) => ({
        code: c.code,
        is_enabled: c.isEnabled,
        probability: Number(c.probability) || 0,
      }));
      const res = await runAdminAction({ action: 'card_probabilities', items });
      if (res.ok) return { ok: true };
      if (res.error === 'card_probability_sum' || res.error === 'bad_card_probabilities') {
        return { ok: false, error: 'prob_sum' as SimpleError };
      }
      return { ok: false, error: 'not_configured' as SimpleError };
    },
    [runAdminAction],
  );

  // D-109: BO 지정 날짜 수동 배치 — 서버 라우트가 CRON_SECRET으로 시세·뉴스를 1회 수집한다
  const runManualSync = useCallback(async (date: string): Promise<ManualSyncResult> => {
    try {
      const res = await fetch('/api/admin/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; result?: ManualSyncResult['result'] }
        | null;
      if (res.status === 401) {
        // D-115: 30분 만료 → 만료 쿠키는 서버가 지우고, 화면은 /admin/login으로 이동
        expireAdminSession();
        return { ok: false, error: 'unauthorized' };
      }
      if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? 'failed', result: json?.result };
      await loadAdminDashboard();
      return { ok: true, result: json.result };
    } catch {
      return { ok: false, error: 'failed' };
    }
  }, [loadAdminDashboard, expireAdminSession]);

  const value: MockContextValue | null = useMemo(() => {
    if (!enabled) return null;
    return {
      state,
      hydrated,
      currentUser,
      adminSession,
      adminReady,
      isLive: true,
      liveError,
      refreshLive,
      reissueRecoveryCode,
      linkDevice,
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
      ensureCards,
      switchUser,
      updateNickname,
      updateAvatar,
      createLeague,
      joinLeague,
      editLeague,
      placeOrder,
      pickCard,
      pickCards,
      useCard,
      resetCards,
      closeLeagueByOwner,
      startTmLeague,
      advanceTm,
      addBots,
      removeBot,
      adminDashboard,
      loadAdminDashboard,
      adminLogin,
      adminLogout,
      toggleAllowLeagueCreation,
      toggleStockSuspend,
      forceCloseLeague,
      deleteLeague,
      saveCardTypes,
      runManualSync,
      readyTm,
      tmReadyStatus,
      resetMockData: () => undefined,
    };
  }, [
    enabled,
    state,
    hydrated,
    currentUser,
    adminSession,
    adminReady,
    liveError,
    refreshLive,
    reissueRecoveryCode,
    linkDevice,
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
    ensureCards,
    switchUser,
    updateNickname,
    updateAvatar,
    createLeague,
    joinLeague,
    editLeague,
    placeOrder,
    pickCard,
    pickCards,
    useCard,
    resetCards,
    closeLeagueByOwner,
    startTmLeague,
    advanceTm,
    addBots,
    removeBot,
    adminDashboard,
    loadAdminDashboard,
    adminLogin,
    adminLogout,
    toggleAllowLeagueCreation,
    toggleStockSuspend,
    forceCloseLeague,
    deleteLeague,
    saveCardTypes,
    runManualSync,
    readyTm,
    tmReadyStatus,
  ]);

  return value;
}
