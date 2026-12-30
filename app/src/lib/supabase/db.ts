/**
 * Supabase 데이터 어댑터 — app/supabase/schema.sql 의 실제 테이블·뷰·DB 함수 이름/파라미터와 1:1로 호출한다.
 * 모든 함수는 브라우저의 공개 키(anon) 클라이언트를 받아 RLS 아래에서만 읽고, 쓰기는 RPC로만 한다.
 * 클라이언트 번들에는 공개 키와 공개 조회/RPC 이름만 들어가며 비밀 키는 쓰지 않는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/* ------------------------------------------------------------------ */
/* 행(row) 타입 — schema.sql 컬럼 이름 그대로                            */
/* ------------------------------------------------------------------ */

export interface ThemeRow {
  id: string;
  name: string;
  krics_level?: number;
  sort_order: number;
}

export interface StockRow {
  id: string;
  code: string;
  name: string;
  market: string;
  price: number;
  prev_price: number;
  base_date: string | null;
  is_suspended: boolean;
  suspended_reason: string | null;
  theme_id: string;
  updated_at?: string;
}

export interface StockPriceRow {
  stock_id: string;
  bas_dt: string;
  close_price: number;
  change_rate: number | null;
}

export interface StockNewsRow {
  id: number | string;
  stock_id: string;
  bas_dt: string;
  rank: number;
  title: string;
  link: string;
  pub_date: string | null;
}

export interface CardTypeRow {
  code: string;
  name: string;
  probability: number;
  is_enabled: boolean;
}

export interface AppSettingsRow {
  id: number;
  allow_league_creation: boolean;
}

export interface LeagueRow {
  id: string;
  name: string;
  owner_id: string;
  initial_cash: number;
  league_type: 'live' | 'time_machine';
  start_date: string | null;
  end_date: string | null;
  invite_code: string;
  closed_at: string | null;
  closed_reason: 'owner' | 'admin' | 'auto' | null;
  edited_at: string | null;
  created_at: string;
  theme_id: string;
  cards_per_day: number;
  same_target_limit: number;
  nearby_count: number;
  bot_fill: boolean;
  bot_count: number;
  bots_added_at: string | null;
  tm_start_date: string | null;
  tm_trading_days: number | null;
  tm_day_minutes: number | null;
  started_at: string | null;
}

export interface LeagueMemberRow {
  id: string;
  league_id: string;
  user_id: string;
  cash: number;
  final_return: number | null;
  joined_at: string;
  tm_last_seen_seq?: number | null;
}

export interface UserRow {
  id: string;
  nickname: string;
  is_bot: boolean;
  bot_strategy: 'random' | 'momentum' | 'hold' | null;
  /** D-107: 프로필 캐릭터 키 (마이그레이션 전 DB에는 없을 수 있다) */
  avatar_key?: string | null;
}

export interface OrderRow {
  id: string;
  member_id: string;
  stock_id: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  card_day: string;
  created_at: string;
}

/** my_card_draws 뷰 (본인 행만, 고르기 전 card_code NULL 마스킹) */
export interface MyCardDrawRow {
  id: string;
  member_id: string;
  draw_date: string;
  slot: number;
  card_code: string | null;
  picked_at: string | null;
  used_at: string | null;
  target_member_id: string | null;
  target_stock_id: string | null;
  fee_consumed_at: string | null;
  shield_consumed_at: string | null;
  triggered_at: string | null;
  blocked_by_shield: boolean;
}

export interface CardEventRow {
  id: number | string;
  league_id: string;
  draw_id: string | null;
  kind: 'dealt' | 'picked' | 'used' | 'blocked' | 'applied' | 'hit' | 'expired';
  actor_member_id: string | null;
  target_member_id: string | null;
  payload: Record<string, unknown> | null;
  created_at: string;
}

export interface TmDayRow {
  league_id: string;
  seq: number;
  bas_dt: string;
}

export interface RankingRow {
  member_id: string;
  user_id: string;
  nickname: string;
  is_bot: boolean;
  pos: number;
  return_pct: number | string;
}

/* ------------------------------------------------------------------ */
/* 오류 파싱 — DB 함수는 err.db.* 메시지를 던진다(D-082)                  */
/* ------------------------------------------------------------------ */

export interface DbErrorInfo {
  code: string | null;
  detail: Record<string, unknown>;
  message: string;
}

export function parseDbError(error: unknown): DbErrorInfo {
  const e = (error ?? {}) as { message?: string; details?: string | null; hint?: string | null };
  const message = typeof e.message === 'string' ? e.message : '';
  let code: string | null = null;
  const match = message.match(/err\.db\.[a-z_]+/);
  if (match) code = match[0];
  else if (message.startsWith('err.db.')) code = message.trim();
  let detail: Record<string, unknown> = {};
  if (typeof e.details === 'string' && e.details.trim().startsWith('{')) {
    try {
      detail = JSON.parse(e.details) as Record<string, unknown>;
    } catch {
      detail = {};
    }
  }
  return { code, detail, message };
}

/* ------------------------------------------------------------------ */
/* 인증 · 프로필                                                        */
/* ------------------------------------------------------------------ */

export async function signInAnonymouslyIfNeeded(sb: SupabaseClient): Promise<boolean> {
  const { data } = await sb.auth.getSession();
  if (data.session) return true;
  const { error } = await sb.auth.signInAnonymously();
  return !error;
}

export async function currentUserId(sb: SupabaseClient): Promise<string | null> {
  const { data, error } = await sb.rpc('current_user_id');
  if (error) return null;
  return typeof data === 'string' && data.length > 0 ? data : null;
}

export async function fetchProfile(sb: SupabaseClient, userId: string): Promise<UserRow | null> {
  // D-107: avatar_key 컬럼이 아직 없는 DB(마이그레이션 전)에서도 프로필을 읽도록 폴백
  const withAvatar = await sb
    .from('users')
    .select('id,nickname,is_bot,bot_strategy,avatar_key')
    .eq('id', userId)
    .maybeSingle();
  if (!withAvatar.error) return (withAvatar.data as UserRow | null) ?? null;
  const legacy = await sb
    .from('users')
    .select('id,nickname,is_bot,bot_strategy')
    .eq('id', userId)
    .maybeSingle();
  if (legacy.error || !legacy.data) return null;
  return { ...(legacy.data as UserRow), avatar_key: null };
}

export async function createProfile(
  sb: SupabaseClient,
  nickname: string,
): Promise<{ data: { user_id: string; nickname: string; recovery_code: string } | null; error: DbErrorInfo | null }> {
  const { data, error } = await sb.rpc('create_profile', { p_nickname: nickname });
  if (error) return { data: null, error: parseDbError(error) };
  const d = (data ?? {}) as { user_id?: string; nickname?: string; recovery_code?: string };
  if (!d.user_id) return { data: null, error: { code: null, detail: {}, message: 'empty create_profile result' } };
  return {
    data: { user_id: d.user_id, nickname: d.nickname ?? nickname, recovery_code: d.recovery_code ?? '' },
    error: null,
  };
}

export async function linkDevice(
  sb: SupabaseClient,
  code: string,
  label: string | null = null,
): Promise<{ data: { ok?: boolean; error?: string; user_id?: string; nickname?: string } | null; error: DbErrorInfo | null }> {
  // link_device(p_code text, p_label text default null) returns jsonb
  const { data, error } = await sb.rpc('link_device', { p_code: code, p_label: label });
  if (error) return { data: null, error: parseDbError(error) };
  return { data: (data ?? null) as { ok?: boolean; error?: string; user_id?: string; nickname?: string } | null, error: null };
}

export async function reissueRecoveryCode(
  sb: SupabaseClient,
): Promise<{ code: string | null; error: DbErrorInfo | null }> {
  const { data, error } = await sb.rpc('reissue_recovery_code');
  if (error) return { code: null, error: parseDbError(error) };
  const d = (data ?? {}) as { recovery_code?: string };
  return { code: d.recovery_code ?? null, error: null };
}

export async function touchDevice(sb: SupabaseClient): Promise<void> {
  try {
    await sb.rpc('touch_device');
  } catch {
    // 접속 시각 갱신 실패는 무시
  }
}

/* ------------------------------------------------------------------ */
/* 공개 카탈로그 조회                                                    */
/* ------------------------------------------------------------------ */

export async function fetchThemes(sb: SupabaseClient): Promise<ThemeRow[]> {
  const { data, error } = await sb
    .from('themes')
    .select('id,name,sort_order,krics_level')
    .order('sort_order', { ascending: true });
  if (error || !data) return [];
  return data as ThemeRow[];
}

export async function fetchStocks(sb: SupabaseClient): Promise<StockRow[]> {
  const { data, error } = await sb
    .from('stocks')
    .select('id,code,name,market,price,prev_price,base_date,is_suspended,suspended_reason,theme_id,updated_at')
    .order('code', { ascending: true });
  if (error || !data) return [];
  return data as StockRow[];
}

/** 최신 거래일 2일치 이내의 종가 행(종목별 등락률 계산용) — 215종목 × 2일 ≈ 430행 */
export async function fetchRecentPrices(sb: SupabaseClient): Promise<StockPriceRow[]> {
  const { data, error } = await sb
    .from('stock_prices')
    .select('stock_id,bas_dt,close_price,change_rate')
    .order('bas_dt', { ascending: false })
    .limit(600);
  if (error || !data) return [];
  return data as StockPriceRow[];
}

/**
 * 지정한 기준일(basDt)의 종목 뉴스(상위 3개씩).
 * D-112: stock_news의 최신 날짜가 아니라 화면에 표시 중인 시세 기준일과 같은 날짜만 읽는다.
 */
export async function fetchLatestNews(sb: SupabaseClient, basDt: string): Promise<StockNewsRow[]> {
  if (!basDt) return [];
  const { data, error } = await sb
    .from('stock_news')
    .select('id,stock_id,bas_dt,rank,title,link,pub_date')
    .eq('bas_dt', basDt)
    .order('rank', { ascending: true })
    .limit(1000);
  if (error || !data) return [];
  return data as StockNewsRow[];
}

export async function fetchCardTypes(sb: SupabaseClient): Promise<CardTypeRow[]> {
  const { data, error } = await sb
    .from('card_types')
    .select('code,name,probability,is_enabled')
    .order('code', { ascending: true });
  if (error || !data) return [];
  return data as CardTypeRow[];
}

export async function fetchAppSettings(sb: SupabaseClient): Promise<AppSettingsRow | null> {
  const { data, error } = await sb
    .from('app_settings')
    .select('id,allow_league_creation')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data) return null;
  return data as AppSettingsRow;
}

/* ------------------------------------------------------------------ */
/* 내 리그 · 참가자 · 주문 · 카드                                         */
/* ------------------------------------------------------------------ */

export async function fetchMyLeagues(sb: SupabaseClient): Promise<LeagueRow[]> {
  const { data, error } = await sb
    .from('leagues')
    .select(
      'id,name,owner_id,initial_cash,league_type,start_date,end_date,invite_code,closed_at,closed_reason,edited_at,created_at,theme_id,cards_per_day,same_target_limit,nearby_count,bot_fill,bot_count,bots_added_at,tm_start_date,tm_trading_days,tm_day_minutes,started_at',
    )
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data as LeagueRow[];
}

export async function fetchLeagueMembers(sb: SupabaseClient): Promise<LeagueMemberRow[]> {
  const { data, error } = await sb
    .from('league_members')
    .select('id,league_id,user_id,cash,final_return,joined_at')
    .order('joined_at', { ascending: true });
  if (error || !data) return [];
  return data as LeagueMemberRow[];
}

/** RLS: 나 + 같은 리그 참가자(사람·봇)의 닉네임·캐릭터만 보인다 */
export async function fetchVisibleUsers(sb: SupabaseClient): Promise<UserRow[]> {
  const withAvatar = await sb.from('users').select('id,nickname,is_bot,bot_strategy,avatar_key');
  if (!withAvatar.error && withAvatar.data) return withAvatar.data as UserRow[];
  const legacy = await sb.from('users').select('id,nickname,is_bot,bot_strategy');
  if (legacy.error || !legacy.data) return [];
  return legacy.data as UserRow[];
}

export async function rpcSetMyAvatar(
  sb: SupabaseClient,
  avatarKey: string,
): Promise<{ user: UserRow | null; error: DbErrorInfo | null }> {
  // D-107: set_my_avatar(p_avatar_key text) returns users — auth.uid() 본인 행만 갱신
  const { data, error } = await sb.rpc('set_my_avatar', { p_avatar_key: avatarKey });
  if (error) return { user: null, error: parseDbError(error) };
  return { user: (data ?? null) as UserRow | null, error: null };
}

/** RLS: 내 주문만 보인다(member_id in my_member_ids()) */
export async function fetchMyOrders(sb: SupabaseClient): Promise<OrderRow[]> {
  const { data, error } = await sb
    .from('orders')
    .select('id,member_id,stock_id,side,quantity,price,card_day,created_at')
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error || !data) return [];
  return data as OrderRow[];
}

/** 내가 주거나 받은 카드 사건(오늘 카드 하루 계산용으로 최근 것부터) */
export async function fetchMyCardEvents(sb: SupabaseClient): Promise<CardEventRow[]> {
  const { data, error } = await sb
    .from('card_events')
    .select('id,league_id,draw_id,kind,actor_member_id,target_member_id,payload,created_at')
    .order('created_at', { ascending: false })
    .limit(400);
  if (error || !data) return [];
  return data as CardEventRow[];
}

export async function fetchTmDays(sb: SupabaseClient): Promise<TmDayRow[]> {
  const { data, error } = await sb.from('tm_days').select('league_id,seq,bas_dt').order('seq', { ascending: true });
  if (error || !data) return [];
  return data as TmDayRow[];
}

export async function fetchLeagueExcludedStocks(
  sb: SupabaseClient,
): Promise<Array<{ league_id: string; stock_id: string }>> {
  const { data, error } = await sb.from('league_excluded_stocks').select('league_id,stock_id');
  if (error || !data) return [];
  return data as Array<{ league_id: string; stock_id: string }>;
}

export async function fetchStockPricesForDate(
  sb: SupabaseClient,
  basDt: string,
  stockIds: string[],
): Promise<Array<{ stock_id: string; close_price: number; change_rate: number | null }>> {
  if (stockIds.length === 0) return [];
  const { data, error } = await sb
    .from('stock_prices')
    .select('stock_id,close_price,change_rate')
    .eq('bas_dt', basDt)
    .in('stock_id', stockIds);
  if (error || !data) return [];
  return data as Array<{ stock_id: string; close_price: number; change_rate: number | null }>;
}

/** my_card_draws 뷰(본인 행만) — 오늘 카드 하루 행 조회 */
export async function fetchMyCardDraws(sb: SupabaseClient): Promise<MyCardDrawRow[]> {
  const { data, error } = await sb
    .from('my_card_draws')
    .select(
      'id,member_id,draw_date,slot,card_code,picked_at,used_at,target_member_id,target_stock_id,fee_consumed_at,shield_consumed_at,triggered_at,blocked_by_shield',
    )
    .order('draw_date', { ascending: false })
    .order('slot', { ascending: true })
    .limit(200);
  if (error || !data) return [];
  return data as MyCardDrawRow[];
}

/* ------------------------------------------------------------------ */
/* DB 함수(RPC) 래퍼 — 이름·파라미터는 schema.sql 7장과 동일              */
/* ------------------------------------------------------------------ */

export async function rpcDrawCards(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ rows: MyCardDrawRow[]; error: DbErrorInfo | null }> {
  // draw_cards(p_league_id uuid) returns setof my_card_draws
  const { data, error } = await sb.rpc('draw_cards', { p_league_id: leagueId });
  if (error) return { rows: [], error: parseDbError(error) };
  return { rows: (data ?? []) as MyCardDrawRow[], error: null };
}

export async function rpcPickCards(
  sb: SupabaseClient,
  leagueId: string,
  slots: number[],
): Promise<{ rows: MyCardDrawRow[]; error: DbErrorInfo | null }> {
  // pick_cards(p_league_id uuid, p_slots smallint[]) returns setof my_card_draws
  const { data, error } = await sb.rpc('pick_cards', { p_league_id: leagueId, p_slots: slots });
  if (error) return { rows: [], error: parseDbError(error) };
  return { rows: (data ?? []) as MyCardDrawRow[], error: null };
}

export interface UsedCardRow {
  id: string;
  member_id: string;
  draw_date: string;
  slot: number;
  card_code: string;
  picked_at: string | null;
  used_at: string | null;
  target_member_id: string | null;
  target_stock_id: string | null;
  fee_consumed_at: string | null;
  shield_consumed_at: string | null;
  triggered_at: string | null;
  blocked_by_shield: boolean;
}

export async function rpcUseCard(
  sb: SupabaseClient,
  drawId: string,
  targetMemberId: string,
  stockId: string | null,
): Promise<{ row: UsedCardRow | null; error: DbErrorInfo | null }> {
  // use_card(p_draw_id uuid, p_target_member_id uuid default null, p_stock_id uuid default null) returns card_draws
  const { data, error } = await sb.rpc('use_card', {
    p_draw_id: drawId,
    p_target_member_id: targetMemberId,
    p_stock_id: stockId,
  });
  if (error) return { row: null, error: parseDbError(error) };
  return { row: (data ?? null) as UsedCardRow | null, error: null };
}

export async function rpcPlaceOrder(
  sb: SupabaseClient,
  leagueId: string,
  stockId: string,
  side: 'buy' | 'sell',
  qty: number,
): Promise<{ row: OrderRow | null; error: DbErrorInfo | null }> {
  // place_order(p_league_id uuid, p_stock_id uuid, p_side text, p_qty integer) returns orders
  const { data, error } = await sb.rpc('place_order', {
    p_league_id: leagueId,
    p_stock_id: stockId,
    p_side: side,
    p_qty: qty,
  });
  if (error) return { row: null, error: parseDbError(error) };
  return { row: (data ?? null) as OrderRow | null, error: null };
}

export interface CreateLeagueRpcInput {
  name: string;
  themeId: string;
  leagueType: 'live' | 'time_machine';
  initialCash: number;
  startDate: string | null;
  endDate: string | null;
  tmStartDate: string | null;
  tmTradingDays: number | null;
  tmDayMinutes: number | null;
  cardsPerDay: number;
  sameTargetLimit: number;
  nearbyCount: number;
  botFill: boolean;
  botCount: number;
}

export async function rpcCreateLeague(
  sb: SupabaseClient,
  input: CreateLeagueRpcInput,
): Promise<{ league: LeagueRow | null; error: DbErrorInfo | null }> {
  // create_league(p_name, p_theme_id, p_initial_cash, p_start_date, p_end_date, p_league_type,
  //   p_cards_per_day, p_same_target_limit, p_nearby_count, p_bot_fill, p_bot_count,
  //   p_tm_start_date, p_tm_trading_days, p_tm_day_minutes) returns leagues
  const { data, error } = await sb.rpc('create_league', {
    p_name: input.name,
    p_theme_id: input.themeId,
    p_initial_cash: input.initialCash,
    p_start_date: input.leagueType === 'live' ? input.startDate : null,
    p_end_date: input.leagueType === 'live' ? input.endDate : null,
    p_league_type: input.leagueType,
    p_cards_per_day: input.cardsPerDay,
    p_same_target_limit: input.sameTargetLimit,
    p_nearby_count: input.nearbyCount,
    p_bot_fill: input.botFill,
    p_bot_count: input.botCount,
    p_tm_start_date: input.leagueType === 'time_machine' ? input.tmStartDate : null,
    p_tm_trading_days: input.leagueType === 'time_machine' ? input.tmTradingDays : null,
    p_tm_day_minutes: input.leagueType === 'time_machine' ? input.tmDayMinutes : null,
  });
  if (error) return { league: null, error: parseDbError(error) };
  return { league: (data ?? null) as LeagueRow | null, error: null };
}

export async function rpcJoinLeague(
  sb: SupabaseClient,
  code: string,
): Promise<{ league: LeagueRow | null; error: DbErrorInfo | null }> {
  // join_league(p_code text) returns leagues
  const { data, error } = await sb.rpc('join_league', { p_code: code });
  if (error) return { league: null, error: parseDbError(error) };
  return { league: (data ?? null) as LeagueRow | null, error: null };
}

export async function rpcUpdateLeague(
  sb: SupabaseClient,
  leagueId: string,
  patch: {
    name?: string | null;
    initialCash?: number | null;
    startDate?: string | null;
    endDate?: string | null;
    tmStartDate?: string | null;
    tmTradingDays?: number | null;
  },
): Promise<{ league: LeagueRow | null; error: DbErrorInfo | null }> {
  // update_league(p_league_id, p_name, p_initial_cash, p_start_date, p_end_date, p_tm_start_date, p_tm_trading_days) returns leagues
  const { data, error } = await sb.rpc('update_league', {
    p_league_id: leagueId,
    p_name: patch.name ?? null,
    p_initial_cash: patch.initialCash ?? null,
    p_start_date: patch.startDate ?? null,
    p_end_date: patch.endDate ?? null,
    p_tm_start_date: patch.tmStartDate ?? null,
    p_tm_trading_days: patch.tmTradingDays ?? null,
  });
  if (error) return { league: null, error: parseDbError(error) };
  return { league: (data ?? null) as LeagueRow | null, error: null };
}

export async function rpcCloseLeague(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ league: LeagueRow | null; error: DbErrorInfo | null }> {
  // close_league(p_league_id uuid) returns leagues
  const { data, error } = await sb.rpc('close_league', { p_league_id: leagueId });
  if (error) return { league: null, error: parseDbError(error) };
  return { league: (data ?? null) as LeagueRow | null, error: null };
}

export async function rpcDeleteMyLeague(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ ok: boolean; error: DbErrorInfo | null }> {
  // delete_my_league(p_league_id uuid) returns boolean — 방장 본인·시작 전 방만 삭제(D-104)
  const { data, error } = await sb.rpc('delete_my_league', { p_league_id: leagueId });
  if (error) return { ok: false, error: parseDbError(error) };
  return { ok: data === true, error: null };
}

export async function rpcAddMyBots(
  sb: SupabaseClient,
  leagueId: string,
  count = 1,
): Promise<{ count: number; error: DbErrorInfo | null }> {
  // add_my_bots(p_league_id uuid, p_count smallint) returns integer — 방장·시작 전 방 봇 수동 추가(D-106)
  const { data, error } = await sb.rpc('add_my_bots', {
    p_league_id: leagueId,
    p_count: count,
  });
  if (error) return { count: 0, error: parseDbError(error) };
  return { count: typeof data === 'number' ? data : Number(data ?? 0), error: null };
}

export async function rpcRemoveMyBot(
  sb: SupabaseClient,
  leagueId: string,
  botUserId: string,
): Promise<{ removed: number; error: DbErrorInfo | null }> {
  // remove_my_bot(p_league_id uuid, p_bot_user_id uuid) returns integer — D-113 방장·시작 전 봇 개별 제거
  const { data, error } = await sb.rpc('remove_my_bot', {
    p_league_id: leagueId,
    p_bot_user_id: botUserId,
  });
  if (error) return { removed: 0, error: parseDbError(error) };
  return { removed: typeof data === 'number' ? data : Number(data ?? 0), error: null };
}

export async function rpcStartTmLeague(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ league: LeagueRow | null; error: DbErrorInfo | null }> {
  // start_tm_league(p_league_id uuid) returns leagues
  const { data, error } = await sb.rpc('start_tm_league', { p_league_id: leagueId });
  if (error) return { league: null, error: parseDbError(error) };
  return { league: (data ?? null) as LeagueRow | null, error: null };
}

export async function rpcAdvanceTm(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ league: LeagueRow | null; error: DbErrorInfo | null }> {
  // advance_tm(p_league_id uuid) returns leagues
  const { data, error } = await sb.rpc('advance_tm', { p_league_id: leagueId });
  if (error) return { league: null, error: parseDbError(error) };
  return { league: (data ?? null) as LeagueRow | null, error: null };
}

export async function rpcAddBots(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ count: number; error: DbErrorInfo | null }> {
  // add_bots(p_league_id uuid) returns integer
  const { data, error } = await sb.rpc('add_bots', { p_league_id: leagueId });
  if (error) return { count: 0, error: parseDbError(error) };
  return { count: typeof data === 'number' ? data : Number(data ?? 0), error: null };
}


export interface TmReadyStatus {
  active: boolean;
  seq?: number;
  baseDate?: string | null;
  need?: number;
  ready?: number;
  allDone?: boolean;
  startedAt?: string | null;
}

export async function rpcTmReady(
  sb: SupabaseClient,
  leagueId: string,
): Promise<{ data: Record<string, unknown> | null; error: DbErrorInfo | null }> {
  // tm_ready(p_league_id uuid) returns jsonb — D-108 타임머신 준비 완료
  const { data, error } = await sb.rpc('tm_ready', { p_league_id: leagueId });
  if (error) return { data: null, error: parseDbError(error) };
  return { data: (data ?? null) as Record<string, unknown> | null, error: null };
}

export async function rpcTmReadyStatus(
  sb: SupabaseClient,
  leagueId: string,
): Promise<TmReadyStatus | null> {
  // tm_ready_status(p_league_id uuid) returns jsonb — 부수효과 없는 상태 읽기
  const { data, error } = await sb.rpc('tm_ready_status', { p_league_id: leagueId });
  if (error || !data) return null;
  return data as TmReadyStatus;
}

/** 서버 라우트(/api/leagues/[id]/ranking)로 리그 랭킹(수익률)을 가져온다. service_role 은 서버에서만 쓴다. */
export async function fetchLeagueRanking(
  leagueId: string,
  accessToken: string | null,
): Promise<RankingRow[] | null> {
  try {
    const headers: Record<string, string> = {};
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch(`/api/leagues/${encodeURIComponent(leagueId)}/ranking`, {
      headers,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; ranking?: RankingRow[] };
    if (!json.ok || !Array.isArray(json.ranking)) return null;
    return json.ranking;
  } catch {
    return null;
  }
}

export interface TmNewsResponse {
  ok: boolean;
  error?: string;
  basDt: string;
  seq: number;
  currentBasDt?: string;
  isCurrent?: boolean;
  cached?: boolean;
  tried?: number;
  collected?: number;
  zero?: number;
  failed?: number;
  news: Array<{
    stock_id: string;
    bas_dt: string;
    rank: number;
    title: string;
    link: string;
    pub_date: string | null;
  }>;
}

/**
 * D-116: 타임머신 리그 현재 가상일(또는 지정 date) 종목 뉴스 — 서버 라우트가 캐시를 확인하고
 * 없는 종목만 구글 뉴스 RSS로 온디맨드 수집해 stock_news에 영구 저장한 뒤 돌려준다.
 */
export async function fetchTmNews(
  leagueId: string,
  accessToken: string | null,
  date?: string | null,
): Promise<TmNewsResponse | null> {
  if (!accessToken) return null;
  try {
    const q = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await fetch(`/api/leagues/${encodeURIComponent(leagueId)}/news${q}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as TmNewsResponse | null;
    if (!res.ok || !json || !json.ok || !Array.isArray(json.news)) return null;
    return json;
  } catch {
    return null;
  }
}
