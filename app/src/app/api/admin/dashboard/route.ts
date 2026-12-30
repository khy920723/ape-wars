import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, verifyAdminSessionToken } from '@/lib/admin/session';
import { adminUnauthorizedResponse } from '@/lib/admin/http';
import { getSupabaseServiceClient, isServerSupabaseConfigured } from '@/lib/supabase/server';
import { parseDbError } from '@/lib/supabase/db';
import type {
  AdminCardStatRow,
  AdminDailyMetricData,
  AdminDashboardData,
  AdminLeagueSummary,
  AdminPurgeData,
  AdminRange,
  AdminSyncLogData,
} from '@/lib/admin/dashboard';
import type { AdminAction, AdminActionType, CardCode, LeagueType } from '@/lib/mock/data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RANGES: AdminRange[] = ['today', '7d', 'all'];
const CARD_CODES: CardCode[] = ['order_block', 'stock_lock', 'cash_freeze', 'fee_bomb', 'shield', 'peek'];

/* ------------------------------------------------------------------ */
/* 값 정규화                                                           */
/* ------------------------------------------------------------------ */

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function kstDateOfIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function todayKst(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mapSyncLog(row: Record<string, unknown> | null | undefined): AdminSyncLogData | null {
  if (!row || typeof row !== 'object') return null;
  const statusRaw = str(row.status);
  const status: AdminSyncLogData['status'] =
    statusRaw === 'success' ||
    statusRaw === 'no_new_data' ||
    statusRaw === 'error' ||
    statusRaw === 'skipped_duplicate'
      ? statusRaw
      : 'error';
  return {
    id: str(row.id) || `${str(row.run_at)}-${status}`,
    runAt: str(row.run_at),
    basDt: row.bas_dt ? str(row.bas_dt) : null,
    status,
    rowCount: num(row.row_count),
    message: str(row.message),
  };
}

function mapPurge(row: Record<string, unknown> | null | undefined): AdminPurgeData | null {
  if (!row || typeof row !== 'object') return null;
  return {
    ranAt: str(row.ran_at),
    leaguesDeleted: num(row.leagues_deleted),
    usersDeleted: num(row.users_deleted),
    message: row.message == null ? null : str(row.message),
  };
}

function mapDailyMetric(row: Record<string, unknown>): AdminDailyMetricData {
  return {
    metricDate: str(row.metric_date),
    newUsers: num(row.new_users),
    deviceLinks: num(row.device_links),
    linkFailures: num(row.link_failures),
    linkBlocks: num(row.link_blocks),
  };
}

interface LeagueRowForBo {
  id: string;
  name: string;
  owner_id: string;
  league_type: LeagueType;
  start_date: string | null;
  end_date: string | null;
  invite_code: string;
  closed_at: string | null;
  closed_reason: 'owner' | 'admin' | 'auto' | null;
  created_at: string;
  started_at: string | null;
  tm_trading_days: number | null;
  tm_day_minutes: number | null;
}

/** 리그 삭제 예정일 — schema.sql league_purge_date() 와 같은 규칙(D-055·D-086) */
function purgeDateOf(l: LeagueRowForBo, today: string): string | null {
  const liveScheduled = l.league_type === 'live' && l.start_date != null && today < l.start_date;
  const tmScheduled = l.league_type === 'time_machine' && !l.started_at && !l.closed_at;
  if (liveScheduled || tmScheduled) {
    const created = kstDateOfIso(l.created_at);
    return created ? addDays(created, 7) : null;
  }
  if (l.league_type === 'live') {
    const base = kstDateOfIso(l.closed_at) ?? l.end_date ?? null;
    return base ? addDays(base, 30) : null;
  }
  const closed = kstDateOfIso(l.closed_at);
  if (closed) return addDays(closed, 30);
  if (!l.started_at) return null;
  const startMs = Date.parse(l.started_at);
  if (!Number.isFinite(startMs)) return null;
  const mins = num(l.tm_trading_days) * num(l.tm_day_minutes || 5) * 60000;
  const end = kstDateOfIso(new Date(startMs + mins).toISOString());
  return end ? addDays(end, 30) : null;
}

function statusOf(l: LeagueRowForBo, today: string): 'scheduled' | 'active' | 'closed' {
  if (l.closed_at) return 'closed';
  if (l.league_type === 'live') {
    if (!l.start_date || !l.end_date) return 'scheduled';
    if (today < l.start_date) return 'scheduled';
    if (today > l.end_date) return 'closed';
    return 'active';
  }
  if (!l.started_at) return 'scheduled';
  const mins = num(l.tm_day_minutes) || 5;
  const seq = Math.floor((Date.now() - Date.parse(l.started_at)) / (mins * 60000)) + 1;
  return seq > num(l.tm_trading_days) ? 'closed' : 'active';
}

function actionTargetLabel(a: {
  action: AdminActionType;
  target_type: string;
  detail: Record<string, unknown> | null;
}): string {
  const d = a.detail ?? {};
  if (a.target_type === 'league') return str(d.league_name) || '리그';
  if (a.target_type === 'stock') {
    const name = str(d.stock_name);
    const code = str(d.stock_code);
    if (name && code) return `${name} (${code})`;
    return name || code || '종목';
  }
  if (a.action === 'toggle_league_creation') {
    return d.allow_league_creation === true ? '방 생성 허용' : '방 생성 금지';
  }
  if (a.action === 'card_probability') return '카드 확률 설정';
  return '시스템';
}

function actionDetailText(a: {
  action: AdminActionType;
  detail: Record<string, unknown> | null;
}): string {
  const d = a.detail ?? {};
  if (a.action === 'toggle_league_creation') {
    return `allow_league_creation = ${d.allow_league_creation === true ? 'true' : 'false'}`;
  }
  if (a.action === 'card_probability') {
    const items = Array.isArray(d.items) ? d.items : [];
    return items
      .map((it) => {
        const o = (it ?? {}) as Record<string, unknown>;
        return `${str(o.code)}:${o.is_enabled === true ? 'ON' : 'OFF'} ${num(o.probability)}%`;
      })
      .join(' · ');
  }
  if (a.action === 'force_close') return 'closed_reason = admin';
  if (a.action === 'suspend' || a.action === 'unsuspend') {
    return `is_suspended = ${a.action === 'suspend' ? 'true' : 'false'}`;
  }
  if (a.action === 'delete_league') return '리그·참가자·주문·카드 함께 삭제';
  return '';
}

/* ------------------------------------------------------------------ */
/* GET /api/admin/dashboard?range=today|7d|all                         */
/* ------------------------------------------------------------------ */

export async function GET(req: NextRequest) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_COOKIE)?.value);
  if (!session) {
    // D-115: 쿠키 없음·30분 만료·위조 → 401 + Max-Age=0 만료 쿠키 정리
    return adminUnauthorizedResponse();
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }

  const rangeRaw = req.nextUrl.searchParams.get('range') ?? 'all';
  if (!RANGES.includes(rangeRaw as AdminRange)) {
    return NextResponse.json({ ok: false, error: 'bad_range' }, { status: 400 });
  }
  const range = rangeRaw as AdminRange;

  const sb = getSupabaseServiceClient();

  // 1) admin_dashboard(p_range) — 7개 영역 집계 RPC
  const { data: dashRaw, error: dashErr } = await sb.rpc('admin_dashboard', { p_range: range });
  if (dashErr || !dashRaw || typeof dashRaw !== 'object') {
    const code = dashErr ? parseDbError(dashErr).code ?? 'dashboard_failed' : 'dashboard_failed';
    return NextResponse.json({ ok: false, error: code }, { status: 500 });
  }
  const dash = dashRaw as Record<string, any>;

  // 2) 최근 개입 기록(admin_actions, 최대 30건) + 3) 전체 리그 목록(BO 리그 관리 화면) + 4) 카드 공격 시도 수
  const [actionsRes, leaguesRes, attackRes] = await Promise.all([
    sb
      .from('admin_actions')
      .select('id,action,target_type,target_id,reason,detail,actor,created_at')
      .order('created_at', { ascending: false })
      .limit(30),
    sb
      .from('leagues')
      .select(
        'id,name,owner_id,league_type,start_date,end_date,invite_code,closed_at,closed_reason,created_at,started_at,tm_trading_days,tm_day_minutes',
      )
      .order('created_at', { ascending: false }),
    sb
      .from('card_draws')
      .select('id', { count: 'exact', head: true })
      .not('used_at', 'is', null)
      .not('target_member_id', 'is', null),
  ]);

  const actionRows = (actionsRes.data ?? []) as Array<Record<string, any>>;
  const actions: AdminAction[] = actionRows
    .filter((r) => typeof r.action === 'string')
    .map((r) => {
      const detailObj =
        r.detail && typeof r.detail === 'object' ? (r.detail as Record<string, unknown>) : null;
      const action = r.action as AdminActionType;
      return {
        id: str(r.id),
        action,
        targetType: r.target_type === 'stock' || r.target_type === 'league' ? r.target_type : 'system',
        targetId: r.target_id ?? null,
        targetLabel: actionTargetLabel({ action, target_type: str(r.target_type), detail: detailObj }),
        reason: r.reason == null ? '' : str(r.reason),
        detail: actionDetailText({ action, detail: detailObj }),
        actor: str(r.actor) || 'admin',
        createdAt: str(r.created_at),
      };
    });

  const leagueRows = (leaguesRes.data ?? []) as unknown as LeagueRowForBo[];
  const leagueIds = leagueRows.map((l) => l.id);

  let memberRows: Array<{ league_id: string; user_id: string }> = [];
  if (leagueIds.length > 0) {
    const { data: mem } = await sb
      .from('league_members')
      .select('league_id,user_id')
      .in('league_id', leagueIds);
    memberRows = (mem ?? []) as Array<{ league_id: string; user_id: string }>;
  }
  const userIds = Array.from(
    new Set([...leagueRows.map((l) => l.owner_id), ...memberRows.map((m) => m.user_id)].filter(Boolean)),
  );
  const userNameById = new Map<string, { nickname: string; isBot: boolean }>();
  if (userIds.length > 0) {
    const { data: us } = await sb.from('users').select('id,nickname,is_bot').in('id', userIds);
    for (const u of (us ?? []) as Array<{ id: string; nickname: string; is_bot: boolean }>) {
      userNameById.set(u.id, { nickname: u.nickname, isBot: !!u.is_bot });
    }
  }
  const membersByLeague = new Map<string, { humans: number; bots: number }>();
  for (const m of memberRows) {
    const stat = membersByLeague.get(m.league_id) ?? { humans: 0, bots: 0 };
    const u = userNameById.get(m.user_id);
    if (u?.isBot) stat.bots += 1;
    else stat.humans += 1;
    membersByLeague.set(m.league_id, stat);
  }

  const today = todayKst();
  const purgeSoon: { id: string; name: string; date: string }[] = [];
  const leaguesList: AdminLeagueSummary[] = leagueRows.map((l) => {
    const pd = purgeDateOf(l, today);
    if (pd && pd >= today && pd <= addDays(today, 7)) {
      purgeSoon.push({ id: l.id, name: l.name, date: pd });
    }
    const stat = membersByLeague.get(l.id) ?? { humans: 0, bots: 0 };
    return {
      id: l.id,
      name: l.name,
      ownerId: l.owner_id,
      ownerNickname: userNameById.get(l.owner_id)?.nickname ?? l.owner_id,
      leagueType: l.league_type === 'time_machine' ? 'time_machine' : 'live',
      status: statusOf(l, today),
      closedReason: l.closed_reason ?? null,
      forceClosed: l.closed_reason === 'admin',
      closedAt: l.closed_at,
      createdAt: l.created_at,
      inviteCode: l.invite_code,
      humans: stat.humans,
      bots: stat.bots,
      purgeDate: pd,
    };
  });
  purgeSoon.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // 카드 집계(방패로 막힌 비율의 분모 = 다른 참가자에게 쓴 카드 수)
  const byCardRaw = Array.isArray(dash?.cards?.by_card) ? dash.cards.by_card : [];
  const byCardMap = new Map<string, { drawn: number; used: number; blocked: number }>();
  for (const row of byCardRaw as Array<Record<string, unknown>>) {
    const code = str(row.code);
    if (!code) continue;
    byCardMap.set(code, {
      drawn: num(row.drawn),
      used: num(row.used),
      blocked: num(row.blocked),
    });
  }
  const byCard: AdminCardStatRow[] = CARD_CODES.map((code) => ({
    code,
    drawn: byCardMap.get(code)?.drawn ?? 0,
    used: byCardMap.get(code)?.used ?? 0,
    blocked: byCardMap.get(code)?.blocked ?? 0,
  }));

  const accountsDaily = Array.isArray(dash?.accounts?.daily_metrics)
    ? (dash.accounts.daily_metrics as Array<Record<string, unknown>>).map(mapDailyMetric)
    : [];

  const byTheme = Array.isArray(dash?.leagues?.by_theme)
    ? (dash.leagues.by_theme as Array<Record<string, unknown>>).map((t) => ({
        theme: str(t.theme),
        leagues: num(t.leagues),
      }))
    : [];

  const botsStrategy = Array.isArray(dash?.bots?.avg_return_by_strategy)
    ? (dash.bots.avg_return_by_strategy as Array<Record<string, unknown>>)
        .map((b) => ({ strategy: str(b.strategy), avgReturn: num(b.avg_return) }))
        .filter((b) => b.strategy !== '')
    : [];

  const recentLogs = Array.isArray(dash?.price_sync?.recent)
    ? (dash.price_sync.recent as Array<Record<string, unknown>>)
        .map((r) => mapSyncLog(r))
        .filter((r): r is AdminSyncLogData => !!r)
    : [];

  const data: AdminDashboardData = {
    range,
    generatedAt: str(dash?.generated_at) || new Date().toISOString(),
    priceSync: {
      lastSuccess: mapSyncLog(dash?.price_sync?.last_success),
      recent: recentLogs,
    },
    participants: {
      leagues: num(dash?.participants?.leagues),
      people: num(dash?.participants?.people),
      orders: num(dash?.participants?.orders),
    },
    leagues: {
      scheduled: num(dash?.leagues?.scheduled),
      active: num(dash?.leagues?.active),
      closed: num(dash?.leagues?.closed),
      live: num(dash?.leagues?.live),
      timeMachine: num(dash?.leagues?.time_machine),
      byTheme,
    },
    cards: {
      drawn: num(dash?.cards?.drawn),
      used: num(dash?.cards?.used),
      blocked: num(dash?.cards?.blocked),
      attacksTotal: attackRes.count ?? 0,
      blockedRatio: numOrNull(dash?.cards?.blocked_ratio),
      byCard,
    },
    cleanup: {
      dueWithin7Days: num(dash?.cleanup?.due_within_7_days),
      nearestPurgeDate: dash?.cleanup?.nearest_purge_date ? str(dash.cleanup.nearest_purge_date) : null,
      lastPurge: mapPurge(dash?.cleanup?.last_purge),
      dbSizeBytes: num(dash?.cleanup?.db_size_bytes),
      dbLimitBytes: num(dash?.cleanup?.db_limit_bytes) || 524288000,
    },
    accounts: {
      people: num(dash?.accounts?.people),
      devices: num(dash?.accounts?.devices),
      recoveryAttempts: num(dash?.accounts?.recovery_attempts),
      recoveryFailures: num(dash?.accounts?.recovery_failures),
      dailyMetrics: accountsDaily,
    },
    bots: {
      inActiveLeagues: num(dash?.bots?.in_active_leagues),
      runsYesterday: num(dash?.bots?.runs_yesterday),
      avgReturnByStrategy: botsStrategy,
    },
    purgeSoon,
    actions,
    leaguesList,
  };

  return NextResponse.json({ ok: true, data });
}
