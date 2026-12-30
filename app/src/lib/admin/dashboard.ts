/**
 * BO 운영 대시보드(/api/admin/dashboard) 응답 타입 — 목업(MockProvider)과 실연동(live.ts)이 함께 쓴다.
 * 값은 서버 라우트가 admin_dashboard(p_range) RPC + service_role 조회 결과를 정규화해 내려준다.
 */
import type { AdminAction, CardCode, LeagueType } from '@/lib/mock/data';

export type AdminRange = 'today' | '7d' | 'all';

export interface AdminSyncLogData {
  id: string;
  runAt: string;
  basDt: string | null;
  status: 'success' | 'no_new_data' | 'error' | 'skipped_duplicate';
  rowCount: number;
  message: string;
}

export interface AdminPurgeData {
  ranAt: string;
  leaguesDeleted: number;
  usersDeleted: number;
  message: string | null;
}

export interface AdminDailyMetricData {
  metricDate: string;
  newUsers: number;
  deviceLinks: number;
  linkFailures: number;
  linkBlocks: number;
}

export interface AdminLeagueSummary {
  id: string;
  name: string;
  ownerId: string;
  ownerNickname: string;
  leagueType: LeagueType;
  status: 'scheduled' | 'active' | 'closed';
  closedReason: 'owner' | 'admin' | 'auto' | null;
  forceClosed: boolean;
  closedAt: string | null;
  createdAt: string;
  inviteCode: string;
  humans: number;
  bots: number;
  purgeDate: string | null;
}

export interface AdminCardStatRow {
  code: CardCode;
  drawn: number;
  used: number;
  blocked: number;
}

export interface AdminDashboardData {
  range: AdminRange;
  generatedAt: string;
  priceSync: {
    lastSuccess: AdminSyncLogData | null;
    recent: AdminSyncLogData[];
  };
  participants: { leagues: number; people: number; orders: number };
  leagues: {
    scheduled: number;
    active: number;
    closed: number;
    live: number;
    timeMachine: number;
    byTheme: { theme: string; leagues: number }[];
  };
  cards: {
    drawn: number;
    used: number;
    blocked: number;
    attacksTotal: number;
    blockedRatio: number | null;
    byCard: AdminCardStatRow[];
  };
  cleanup: {
    dueWithin7Days: number;
    nearestPurgeDate: string | null;
    lastPurge: AdminPurgeData | null;
    dbSizeBytes: number;
    dbLimitBytes: number;
  };
  accounts: {
    people: number;
    devices: number;
    recoveryAttempts: number;
    recoveryFailures: number;
    dailyMetrics: AdminDailyMetricData[];
  };
  bots: {
    inActiveLeagues: number;
    runsYesterday: number;
    avgReturnByStrategy: { strategy: string; avgReturn: number }[];
  };
  purgeSoon: { id: string; name: string; date: string }[];
  actions: AdminAction[];
  leaguesList: AdminLeagueSummary[];
}
