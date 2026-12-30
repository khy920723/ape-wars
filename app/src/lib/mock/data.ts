export type Lang = 'ko' | 'en' | 'zh' | 'ja' | 'es';
export type CardCode =
  | 'order_block'
  | 'stock_lock'
  | 'cash_freeze'
  | 'fee_bomb'
  | 'shield'
  | 'peek';
export type LeagueType = 'live' | 'time_machine';
export type LeagueStatus = 'scheduled' | 'active' | 'closed';
export type ClosedReason = 'owner' | 'admin' | 'auto';
export type BotStrategy = 'random' | 'trend' | 'hold';

export const CARD_CODES: CardCode[] = [
  'order_block',
  'stock_lock',
  'cash_freeze',
  'fee_bomb',
  'shield',
  'peek',
];

export const CARD_META: Record<
  CardCode,
  { sfx: string; color: string }
> = {
  order_block: { sfx: '/audio/sfx/01-order-block.wav', color: '#E53935' },
  stock_lock: { sfx: '/audio/sfx/02-stock-lock.wav', color: '#B8860B' },
  cash_freeze: { sfx: '/audio/sfx/03-cash-freeze.wav', color: '#1E88E5' },
  fee_bomb: { sfx: '/audio/sfx/04-fee-bomb.wav', color: '#F57C00' },
  shield: { sfx: '/audio/sfx/05-shield.wav', color: '#F5C542' },
  peek: { sfx: '/audio/sfx/06-peek.wav', color: '#7E57C2' },
};

export const MOCK_CARD_DAY = '2026-12-29';
export const BASE_DATE = '2026-12-28';

// D-107: 선택 가능한 16비트 도트 캐릭터 6종 (기본 bull = 황소 개미)
export type AvatarKey = 'bull' | 'bear' | 'cat' | 'dog' | 'rabbit' | 'frog';
export const AVATAR_KEYS: AvatarKey[] = ['bull', 'bear', 'cat', 'dog', 'rabbit', 'frog'];
export const DEFAULT_AVATAR_KEY: AvatarKey = 'bull';
export const AVATAR_STORAGE_KEY = 'apewars.avatar';

export function isAvatarKey(v: unknown): v is AvatarKey {
  return typeof v === 'string' && (AVATAR_KEYS as string[]).includes(v);
}

export function normalizeAvatarKey(v: unknown): AvatarKey {
  return isAvatarKey(v) ? v : DEFAULT_AVATAR_KEY;
}

export interface User {
  id: string;
  nickname: string;
  isBot: boolean;
  botStrategy?: BotStrategy;
  avatarKey?: AvatarKey;
}

export interface Theme {
  id: string;
  name: string;
  stockIds: string[];
}

export interface Stock {
  id: string;
  code: string;
  name: string;
  market: string;
  themeId: string;
  price: number;
  prevPrice: number;
  changeRate: number;
  baseDate: string;
  isSuspended: boolean;
  suspendedReason?: string | null;
}

export interface NewsItem {
  id: string;
  stockId: string;
  rank: number;
  title: string;
  publisher: string;
  link: string;
  pubDate: string;
  /** D-112: 실연동 뉴스의 기준일(stock_news.bas_dt). 시세 기준일과 같은 날만 표시한다. 목업 뉴스는 없음 */
  baseDate?: string;
}

export interface Holding {
  stockId: string;
  quantity: number;
  avgPrice: number;
}

export interface Member {
  id: string;
  leagueId: string;
  userId: string;
  cash: number;
  holdings: Holding[];
  joinedAt: string;
  finalReturn?: number | null;
  /** 실연동 모드에서 서버 랭킹(league_ranking)이 준 수익률(%)·순위 */
  liveReturn?: number | null;
  livePos?: number | null;
}

export interface League {
  id: string;
  name: string;
  ownerId: string;
  themeId: string;
  leagueType: LeagueType;
  status: LeagueStatus;
  initialCash: number;
  startDate: string | null;
  endDate: string | null;
  tmStartDate?: string | null;
  tmTradingDays?: number;
  tmDayMinutes?: number;
  inviteCode: string;
  cardsPerDay: number;
  sameTargetLimit: number;
  nearbyCount: number;
  botFill: boolean;
  botCount: number;
  createdAt: string;
  editedAt?: string | null;
  closedReason?: ClosedReason | null;
  closedAt?: string | null;
  forceClosed?: boolean;
  /** 타임머신 실제 시작 시각(가상 하루 계산용, D-108) */
  startedAt?: string | null;
  /** 타임머신: 시작 시점 종가가 없어 빠진 종목 id (D-085) */
  excludedStockIds?: string[];
}

export interface Order {
  id: string;
  leagueId: string;
  memberId: string;
  stockId: string;
  side: 'buy' | 'sell';
  quantity: number;
  price: number;
  cardDay: string;
  createdAt: string;
}

export interface CardType {
  code: CardCode;
  probability: number;
  isEnabled: boolean;
}

export interface CardSlot {
  slot: number;
  cardCode: CardCode;
  picked: boolean;
  used: boolean;
  targetMemberId?: string | null;
  targetStockId?: string | null;
  blockedByShield?: boolean;
  /** 실연동: card_draws.id (use_card의 p_draw_id), 방패 소모 여부 */
  drawId?: string;
  shieldConsumed?: boolean;
}

export interface CardState {
  leagueId: string;
  memberId: string;
  cardDay: string;
  slots: CardSlot[];
}

export interface Effect {
  id: string;
  leagueId: string;
  cardCode: CardCode;
  fromUserId: string;
  targetMemberId: string;
  cardDay: string;
  stockId?: string | null;
  consumed?: boolean;
}

export interface CardEvent {
  id: string;
  leagueId: string;
  kind: 'dealt' | 'picked' | 'used' | 'blocked' | 'applied' | 'hit' | 'expired';
  cardDay?: string;
  actorUserId?: string;
  targetUserId?: string;
  cardCode?: CardCode;
  /** D-118: 카드 슬롯(card_draws.id)과 card_events.draw_id를 매칭해 정산 상태 배지를 구분한다 */
  drawId?: string | null;
  message?: string;
  createdAt: string;
}

export type AdminActionType =
  | 'suspend'
  | 'unsuspend'
  | 'force_close'
  | 'delete_league'
  | 'toggle_league_creation'
  | 'card_probability';

export interface AdminAction {
  id: string;
  action: AdminActionType;
  targetType: 'stock' | 'league' | 'system';
  targetId?: string | null;
  targetLabel: string;
  reason: string;
  detail?: string;
  actor: string;
  createdAt: string;
}

export interface SyncLog {
  id: string;
  runAt: string;
  basDt: string;
  status: 'success' | 'no_new_data' | 'error';
  rowCount: number;
  message: string;
  runBy: 'cron';
}

export interface SyncStats {
  dbUsedMb: number;
  dbLimitMb: number;
  lastPurgeAt: string;
  lastPurgeLeagues: number;
  lastPurgeUsers: number;
  dailyMetrics: {
    metricDate: string;
    newUsers: number;
    deviceLinks: number;
    linkFailures: number;
    linkBlocks: number;
  };
  cardStats: {
    totalDraws: number;
    counts: Record<CardCode, number>;
    shieldBlocked: number;
    attacksTotal: number;
  };
}

export interface AdminState {
  allowLeagueCreation: boolean;
  actions: AdminAction[];
  syncLogs: SyncLog[];
  loginFailCount: number;
  loginBlockedUntil: number | null;
}

export interface MockState {
  version: number;
  currentUserId: string;
  nicknameSet: boolean;
  users: User[];
  themes: Theme[];
  stocks: Stock[];
  news: NewsItem[];
  leagues: League[];
  members: Member[];
  orders: Order[];
  cardStates: CardState[];
  cardTypes: CardType[];
  effects: Effect[];
  events: CardEvent[];
  deletedLeagueIds: string[];
  /** 타임머신 가상 날짜별 테마 종목 시세(실연동 전용) */
  tmPriceMap?: Record<string, Record<string, { price: number; changeRate: number; baseDate: string }>>;
  admin: AdminState;
  syncStats: SyncStats;
  seq: number;
}

export const STORAGE_KEY = 'apewars.mock.v1';

export function memberIdOf(leagueId: string, userId: string) {
  return `${leagueId}:${userId}`;
}

export const STOCKS: Stock[] = [
  {
    id: '005930',
    code: '005930',
    name: '삼성전자',
    market: 'KOSPI',
    themeId: 'semiconductor',
    price: 178700,
    prevPrice: 183700,
    changeRate: -2.72,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '000660',
    code: '000660',
    name: 'SK하이닉스',
    market: 'KOSPI',
    themeId: 'semiconductor',
    price: 1134000,
    prevPrice: 1178000,
    changeRate: -3.74,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '373220',
    code: '373220',
    name: 'LG에너지솔루션',
    market: 'KOSPI',
    themeId: 'battery',
    price: 342000,
    prevPrice: 338500,
    changeRate: 1.03,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '207940',
    code: '207940',
    name: '삼성바이오로직스',
    market: 'KOSPI',
    themeId: 'bio',
    price: 1464000,
    prevPrice: 1426000,
    changeRate: 2.66,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '005380',
    code: '005380',
    name: '현대차',
    market: 'KOSPI',
    themeId: 'auto',
    price: 311000,
    prevPrice: 326500,
    changeRate: -4.75,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '000270',
    code: '000270',
    name: '기아',
    market: 'KOSPI',
    themeId: 'auto',
    price: 108900,
    prevPrice: 111500,
    changeRate: -2.33,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '068270',
    code: '068270',
    name: '셀트리온',
    market: 'KOSPI',
    themeId: 'bio',
    price: 222000,
    prevPrice: 212000,
    changeRate: 4.72,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '035420',
    code: '035420',
    name: 'NAVER',
    market: 'KOSPI',
    themeId: 'internet',
    price: 154600,
    prevPrice: 158500,
    changeRate: -2.46,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '035720',
    code: '035720',
    name: '카카오',
    market: 'KOSPI',
    themeId: 'internet',
    price: 30750,
    prevPrice: 30900,
    changeRate: -0.49,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
  {
    id: '105560',
    code: '105560',
    name: 'KB금융',
    market: 'KOSPI',
    themeId: 'finance',
    price: 143500,
    prevPrice: 143500,
    changeRate: 0,
    baseDate: BASE_DATE,
    isSuspended: false,
    suspendedReason: null,
  },
];

const THEMES: Theme[] = [
  {
    id: 'kospi10',
    name: 'KOSPI 대표주',
    stockIds: STOCKS.map((s) => s.id),
  },
  {
    id: 'semiconductor',
    name: '반도체·전자',
    stockIds: ['005930', '000660'],
  },
  {
    id: 'bio',
    name: '바이오·제약',
    stockIds: ['068270', '207940'],
  },
  {
    id: 'auto',
    name: '자동차',
    stockIds: ['005380', '000270'],
  },
  {
    id: 'battery',
    name: '2차전지·전기장비',
    stockIds: ['373220'],
  },
  {
    id: 'internet',
    name: '인터넷·통신',
    stockIds: ['035420', '035720'],
  },
  {
    id: 'finance',
    name: '금융',
    stockIds: ['105560'],
  },
];

function googleNewsLink(name: string) {
  return `https://news.google.com/search?q=${encodeURIComponent(name)}%20%EC%A3%BC%EA%B0%80&hl=ko&gl=KR&ceid=KR%3Ako`;
}

const NEWS_SEED: Array<{
  stockId: string;
  items: Array<[string, string, string]>;
}> = [
  {
    stockId: '005930',
    items: [
      ['연합인포맥스', '삼성전자, 4Q 영업익 사상 최대 전망', '2026-12-28'],
      ['디일렉', '삼성전자, 테크윙과 메모리 핸들러 공동개발', '2026-12-28'],
      ['연합뉴스', '삼성전자 업무용 AI에이전트 스피카 도입', '2026-12-27'],
    ],
  },
  {
    stockId: '000660',
    items: [
      ['연합인포맥스', 'SK하이닉스, HBM4 양산 확대 기대감', '2026-12-28'],
      ['매일경제', 'SK하이닉스, 용인 클러스터 증설 속도', '2026-12-28'],
      ['이데일리', 'SK하이닉스, AI 메모리 수요에 실적 개선 전망', '2026-12-27'],
    ],
  },
  {
    stockId: '373220',
    items: [
      ['한국경제', 'LG에너지솔루션, 북미 ESS 수주 확대', '2026-12-28'],
      ['이데일리', 'LG에너지솔루션, 4680 배터리 생산 라인 가동', '2026-12-28'],
      ['연합뉴스', 'LG에너지솔루션, 재활용 원소재 확보 나서', '2026-12-27'],
    ],
  },
  {
    stockId: '207940',
    items: [
      ['연합인포맥스', '삼성바이오로직스, 5공장 가동률 상승', '2026-12-28'],
      ['디일렉', '삼성바이오로직스, ADC 생산 능력 확대', '2026-12-28'],
      ['매일경제', '삼성바이오로직스, 연간 수주 목표 달성 전망', '2026-12-27'],
    ],
  },
  {
    stockId: '005380',
    items: [
      ['연합인포맥스', '현대차, 전기차 신모델 출시 앞두고 기대감', '2026-12-28'],
      ['한국경제', '현대차, 미국 하이브리드 판매 확대', '2026-12-28'],
      ['연합뉴스', '현대차, 자율주행 소프트웨어 협력 확대', '2026-12-27'],
    ],
  },
  {
    stockId: '000270',
    items: [
      ['이데일리', '기아, EV 라인업 판매 호조', '2026-12-28'],
      ['매일경제', '기아, 인도 공장 생산능력 확대', '2026-12-28'],
      ['연합인포맥스', '기아, PBV 신사업 청사진 공개', '2026-12-27'],
    ],
  },
  {
    stockId: '068270',
    items: [
      ['연합뉴스', '셀트리온, 짐펜트라 유럽 판매 확대', '2026-12-28'],
      ['이데일리', '셀트리온, 후속 바이오시밀러 임상 순항', '2026-12-28'],
      ['한국경제', '셀트리온, 미국 직접 판매 체계 안착', '2026-12-27'],
    ],
  },
  {
    stockId: '035420',
    items: [
      ['디일렉', 'NAVER, 하이퍼클로바X 기업 공급 확대', '2026-12-28'],
      ['연합인포맥스', 'NAVER, 커머스 거래액 회복세', '2026-12-28'],
      ['매일경제', 'NAVER, AI 검색 서비스 개편', '2026-12-27'],
    ],
  },
  {
    stockId: '035720',
    items: [
      ['한국경제', '카카오, 톡비즈 광고 매출 회복 기대', '2026-12-28'],
      ['이데일리', '카카오, AI 에이전트 서비스 출시 예고', '2026-12-28'],
      ['연합뉴스', '카카오, 모빌리티 수익성 개선', '2026-12-27'],
    ],
  },
  {
    stockId: '105560',
    items: [
      ['연합인포맥스', 'KB금융, 주주환원 확대 기대', '2026-12-28'],
      ['매일경제', 'KB금융, 비이자이익 성장세', '2026-12-28'],
      ['한국경제', 'KB금융, 디지털 자산 서비스 준비', '2026-12-27'],
    ],
  },
];

function buildNews(): NewsItem[] {
  const out: NewsItem[] = [];
  NEWS_SEED.forEach((entry) => {
    const stock = STOCKS.find((s) => s.id === entry.stockId);
    entry.items.forEach(([publisher, title, pubDate], i) => {
      out.push({
        id: `news-${entry.stockId}-${i + 1}`,
        stockId: entry.stockId,
        rank: i + 1,
        title,
        publisher,
        link: googleNewsLink(stock?.name ?? ''),
        pubDate,
      });
    });
  });
  return out;
}

const INITIAL_CARD_PROBS: Record<CardCode, number> = {
  order_block: 15,
  stock_lock: 20,
  cash_freeze: 20,
  fee_bomb: 15,
  shield: 15,
  peek: 15,
};

function defaultCardTypes(): CardType[] {
  return CARD_CODES.map((code) => ({
    code,
    probability: INITIAL_CARD_PROBS[code],
    isEnabled: true,
  }));
}

const USERS: User[] = [
  { id: 'u_minsu', nickname: '민수', isBot: false },
  { id: 'u_hayeon', nickname: '하연', isBot: false },
  { id: 'u_jieun', nickname: '지은', isBot: false },
  { id: 'u_junho', nickname: '준호', isBot: false },
  { id: 'u_alpha', nickname: '알파봇', isBot: true, botStrategy: 'random' },
  { id: 'u_trend', nickname: '추세봇', isBot: true, botStrategy: 'trend' },
];

const LEAGUES: League[] = [
  {
    id: 'league-semicon',
    name: '연말 수익률 챔피언십',
    ownerId: 'u_minsu',
    themeId: 'kospi10',
    leagueType: 'live',
    status: 'active',
    initialCash: 10000000,
    startDate: '2026-12-21',
    endDate: '2027-01-15',
    inviteCode: 'AB2CD34E',
    cardsPerDay: 2,
    sameTargetLimit: 1,
    nearbyCount: 5,
    botFill: false, // D-113: 리그 생성 시 봇 자동 채움 없음
    botCount: 1,
    createdAt: '2026-12-20T10:00:00+09:00',
    editedAt: null,
    closedReason: null,
    closedAt: null,
    forceClosed: false,
  },
  {
    id: 'league-bio',
    name: '바이오 빅매치',
    ownerId: 'u_minsu',
    themeId: 'bio',
    leagueType: 'live',
    status: 'scheduled',
    initialCash: 5000000,
    startDate: '2026-12-31',
    endDate: '2027-01-20',
    inviteCode: 'BIO7X2Q9',
    cardsPerDay: 2,
    sameTargetLimit: 1,
    nearbyCount: 5,
    botFill: false, // D-113: 리그 생성 시 봇 자동 채움 없음
    botCount: 1,
    createdAt: '2026-12-27T09:00:00+09:00',
    editedAt: '2026-12-28T14:22:00+09:00',
    closedReason: null,
    closedAt: null,
    forceClosed: false,
  },
  {
    id: 'league-tm-2020',
    name: '2020 코로나 폭락 타임머신',
    ownerId: 'u_hayeon',
    themeId: 'auto',
    leagueType: 'time_machine',
    status: 'closed',
    initialCash: 10000000,
    startDate: null,
    endDate: null,
    tmStartDate: '2020-02-27',
    tmTradingDays: 20,
    tmDayMinutes: 5,
    inviteCode: 'TM2X7Q9K',
    cardsPerDay: 1,
    sameTargetLimit: 1,
    nearbyCount: 5,
    botFill: false, // D-113: 리그 생성 시 봇 자동 채움 없음
    botCount: 1,
    createdAt: '2026-12-26T18:00:00+09:00',
    editedAt: null,
    closedReason: 'auto',
    closedAt: '2026-12-27T19:40:00+09:00',
    forceClosed: false,
  },
  {
    id: 'league-newyear',
    name: '새해 첫 리그',
    ownerId: 'u_jieun',
    themeId: 'semiconductor',
    leagueType: 'live',
    status: 'scheduled',
    initialCash: 3000000,
    startDate: '2027-01-04',
    endDate: '2027-01-29',
    inviteCode: 'KS5X7Q9M',
    cardsPerDay: 2,
    sameTargetLimit: 1,
    nearbyCount: 5,
    botFill: false,
    botCount: 1,
    createdAt: '2026-12-28T11:00:00+09:00',
    editedAt: null,
    closedReason: null,
    closedAt: null,
    forceClosed: false,
  },
];

const MEMBERS: Member[] = [
  // league-semicon
  {
    id: memberIdOf('league-semicon', 'u_minsu'),
    leagueId: 'league-semicon',
    userId: 'u_minsu',
    cash: 713000,
    holdings: [
      { stockId: '005930', quantity: 30, avgPrice: 168000 },
      { stockId: '000660', quantity: 4, avgPrice: 1100000 },
    ],
    joinedAt: '2026-12-20T10:00:00+09:00',
  },
  {
    id: memberIdOf('league-semicon', 'u_hayeon'),
    leagueId: 'league-semicon',
    userId: 'u_hayeon',
    cash: 1719000,
    holdings: [
      { stockId: '005930', quantity: 30, avgPrice: 168733 },
      { stockId: '000660', quantity: 3, avgPrice: 1073000 },
    ],
    joinedAt: '2026-12-20T10:05:00+09:00',
  },
  {
    id: memberIdOf('league-semicon', 'u_jieun'),
    leagueId: 'league-semicon',
    userId: 'u_jieun',
    cash: 1328400,
    holdings: [
      { stockId: '005930', quantity: 18, avgPrice: 170000 },
      { stockId: '000660', quantity: 5, avgPrice: 1100000 },
    ],
    joinedAt: '2026-12-20T11:20:00+09:00',
  },
  {
    id: memberIdOf('league-semicon', 'u_junho'),
    leagueId: 'league-semicon',
    userId: 'u_junho',
    cash: 1028500,
    holdings: [
      { stockId: '005930', quantity: 5, avgPrice: 176000 },
      { stockId: '000660', quantity: 7, avgPrice: 1120000 },
    ],
    joinedAt: '2026-12-20T12:40:00+09:00',
  },
  {
    id: memberIdOf('league-semicon', 'u_alpha'),
    leagueId: 'league-semicon',
    userId: 'u_alpha',
    cash: 2942000,
    holdings: [{ stockId: '005930', quantity: 40, avgPrice: 175000 }],
    joinedAt: '2026-12-21T09:00:00+09:00',
  },
  {
    id: memberIdOf('league-semicon', 'u_trend'),
    leagueId: 'league-semicon',
    userId: 'u_trend',
    cash: 780000,
    holdings: [{ stockId: '005930', quantity: 50, avgPrice: 186000 }],
    joinedAt: '2026-12-21T09:00:00+09:00',
  },
  // league-bio (scheduled)
  {
    id: memberIdOf('league-bio', 'u_minsu'),
    leagueId: 'league-bio',
    userId: 'u_minsu',
    cash: 5000000,
    holdings: [],
    joinedAt: '2026-12-27T09:00:00+09:00',
  },
  {
    id: memberIdOf('league-bio', 'u_hayeon'),
    leagueId: 'league-bio',
    userId: 'u_hayeon',
    cash: 5000000,
    holdings: [],
    joinedAt: '2026-12-27T09:30:00+09:00',
  },
  {
    id: memberIdOf('league-bio', 'u_jieun'),
    leagueId: 'league-bio',
    userId: 'u_jieun',
    cash: 5000000,
    holdings: [],
    joinedAt: '2026-12-28T08:10:00+09:00',
  },
  // league-tm-2020 (closed)
  ...[
    ['u_hayeon', 12.4],
    ['u_minsu', 9.8],
    ['u_jieun', 4.1],
    ['u_junho', -3.2],
    ['u_alpha', 6.7],
    ['u_trend', -6.5],
  ].map(
    ([userId, finalReturn]) =>
      ({
        id: memberIdOf('league-tm-2020', userId as string),
        leagueId: 'league-tm-2020',
        userId: userId as string,
        cash: 0,
        holdings: [],
        joinedAt: '2026-12-26T18:00:00+09:00',
        finalReturn: finalReturn as number,
      }) as Member,
  ),
  // league-newyear (scheduled, joinable with KS5X7Q9M)
  {
    id: memberIdOf('league-newyear', 'u_jieun'),
    leagueId: 'league-newyear',
    userId: 'u_jieun',
    cash: 3000000,
    holdings: [],
    joinedAt: '2026-12-28T11:00:00+09:00',
  },
  {
    id: memberIdOf('league-newyear', 'u_junho'),
    leagueId: 'league-newyear',
    userId: 'u_junho',
    cash: 3000000,
    holdings: [],
    joinedAt: '2026-12-28T11:20:00+09:00',
  },
];

const ORDERS: Order[] = [
  {
    id: 'ord-1',
    leagueId: 'league-semicon',
    memberId: memberIdOf('league-semicon', 'u_hayeon'),
    stockId: '005930',
    side: 'buy',
    quantity: 20,
    price: 168000,
    cardDay: '2026-12-22',
    createdAt: '2026-12-22T09:30:00+09:00',
  },
  {
    id: 'ord-2',
    leagueId: 'league-semicon',
    memberId: memberIdOf('league-semicon', 'u_hayeon'),
    stockId: '000660',
    side: 'buy',
    quantity: 3,
    price: 1073000,
    cardDay: '2026-12-24',
    createdAt: '2026-12-24T14:03:00+09:00',
  },
  {
    id: 'ord-3',
    leagueId: 'league-semicon',
    memberId: memberIdOf('league-semicon', 'u_hayeon'),
    stockId: '005930',
    side: 'buy',
    quantity: 10,
    price: 170200,
    cardDay: '2026-12-26',
    createdAt: '2026-12-26T10:12:00+09:00',
  },
];

const CARD_STATES: CardState[] = [
  {
    leagueId: 'league-semicon',
    memberId: memberIdOf('league-semicon', 'u_hayeon'),
    cardDay: MOCK_CARD_DAY,
    slots: [
      { slot: 1, cardCode: 'stock_lock', picked: false, used: false },
      { slot: 2, cardCode: 'shield', picked: false, used: false },
      { slot: 3, cardCode: 'cash_freeze', picked: false, used: false },
      { slot: 4, cardCode: 'fee_bomb', picked: false, used: false },
      { slot: 5, cardCode: 'peek', picked: false, used: false },
    ],
  },
];

const ADMIN_ACTIONS: AdminAction[] = [
  {
    id: 'act-1',
    action: 'card_probability',
    targetType: 'system',
    targetId: null,
    targetLabel: '카드 확률',
    reason: '기본 확률 시드 확인',
    detail: '주문 봉쇄 15 · 종목 잠금 20 · 현금 동결 20 · 수수료 폭탄 15 · 방패 15 · 엿보기 15',
    actor: 'admin',
    createdAt: '2026-12-28T13:10:00+09:00',
  },
  {
    id: 'act-2',
    action: 'toggle_league_creation',
    targetType: 'system',
    targetId: null,
    targetLabel: '방 생성 금지',
    reason: '운영 정책: 방 생성 허용',
    detail: 'allow_league_creation = true',
    actor: 'admin',
    createdAt: '2026-12-27T09:20:00+09:00',
  },
  {
    id: 'act-3',
    action: 'force_close',
    targetType: 'league',
    targetId: 'league-old-demo',
    targetLabel: '테스트 방',
    reason: '시연 점검용 방 정리',
    detail: 'closed_reason = admin',
    actor: 'admin',
    createdAt: '2026-12-26T16:00:00+09:00',
  },
  {
    id: 'act-4',
    action: 'delete_league',
    targetType: 'league',
    targetId: 'league-old-demo',
    targetLabel: '테스트 방',
    reason: '강제 중지된 방 삭제',
    detail: '리그·참가·주문·카드 함께 삭제',
    actor: 'admin',
    createdAt: '2026-12-26T16:05:00+09:00',
  },
  {
    id: 'act-5',
    action: 'suspend',
    targetType: 'stock',
    targetId: '005380',
    targetLabel: '현대차',
    reason: '액면분할 대응 (임시 거래정지)',
    actor: 'admin',
    createdAt: '2026-12-24T09:05:00+09:00',
  },
  {
    id: 'act-6',
    action: 'unsuspend',
    targetType: 'stock',
    targetId: '005380',
    targetLabel: '현대차',
    reason: '거래정지 해제',
    actor: 'admin',
    createdAt: '2026-12-24T15:30:00+09:00',
  },
];

const SYNC_LOGS: SyncLog[] = [
  {
    id: 'sync-1',
    runAt: '2026-12-28T14:05:00+09:00',
    basDt: '2026-12-28',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
  {
    id: 'sync-2',
    runAt: '2026-12-27T14:03:00+09:00',
    basDt: '2026-12-27',
    status: 'no_new_data',
    rowCount: 0,
    message: '새 시세가 아직 없어요. 현재 기준일은 2026-12-24예요.',
    runBy: 'cron',
  },
  {
    id: 'sync-3',
    runAt: '2026-12-26T14:07:00+09:00',
    basDt: '2026-12-26',
    status: 'no_new_data',
    rowCount: 0,
    message: '새 시세가 아직 없어요. 현재 기준일은 2026-12-24예요.',
    runBy: 'cron',
  },
  {
    id: 'sync-4',
    runAt: '2026-12-25T14:02:00+09:00',
    basDt: '2026-12-25',
    status: 'no_new_data',
    rowCount: 0,
    message: '휴장일: 새 시세가 없어요. 현재 기준일은 2026-12-24예요.',
    runBy: 'cron',
  },
  {
    id: 'sync-5',
    runAt: '2026-12-24T14:04:00+09:00',
    basDt: '2026-12-24',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
  {
    id: 'sync-6',
    runAt: '2026-12-23T14:06:00+09:00',
    basDt: '2026-12-23',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
  {
    id: 'sync-7',
    runAt: '2026-12-22T14:03:00+09:00',
    basDt: '2026-12-22',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
  {
    id: 'sync-8',
    runAt: '2026-12-21T14:05:00+09:00',
    basDt: '2026-12-21',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
  {
    id: 'sync-9',
    runAt: '2026-12-18T14:02:00+09:00',
    basDt: '2026-12-18',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
  {
    id: 'sync-10',
    runAt: '2026-12-17T14:04:00+09:00',
    basDt: '2026-12-17',
    status: 'success',
    rowCount: 10,
    message: '시세 10건 · 뉴스 30건 저장',
    runBy: 'cron',
  },
];

export function createInitialState(): MockState {
  return {
    version: 1,
    currentUserId: 'u_hayeon',
    nicknameSet: false,
    users: USERS.map((u) => ({ ...u })),
    themes: THEMES.map((t) => ({ ...t, stockIds: [...t.stockIds] })),
    stocks: STOCKS.map((s) => ({ ...s })),
    news: buildNews(),
    leagues: LEAGUES.map((l) => ({ ...l })),
    members: MEMBERS.map((m) => ({
      ...m,
      holdings: m.holdings.map((h) => ({ ...h })),
    })),
    orders: ORDERS.map((o) => ({ ...o })),
    cardStates: CARD_STATES.map((c) => ({
      ...c,
      slots: c.slots.map((s) => ({ ...s })),
    })),
    cardTypes: defaultCardTypes(),
    effects: [],
    events: [],
    deletedLeagueIds: [],
    admin: {
      allowLeagueCreation: true,
      actions: ADMIN_ACTIONS.map((a) => ({ ...a })),
      syncLogs: SYNC_LOGS.map((l) => ({ ...l })),
      loginFailCount: 0,
      loginBlockedUntil: null,
    },
    syncStats: {
      dbUsedMb: 128,
      dbLimitMb: 500,
      lastPurgeAt: '2026-12-29T04:00:00+09:00',
      lastPurgeLeagues: 2,
      lastPurgeUsers: 1,
      dailyMetrics: {
        metricDate: '2026-12-28',
        newUsers: 12,
        deviceLinks: 3,
        linkFailures: 2,
        linkBlocks: 1,
      },
      cardStats: {
        totalDraws: 1240,
        counts: {
          order_block: 186,
          stock_lock: 251,
          cash_freeze: 246,
          fee_bomb: 189,
          shield: 182,
          peek: 186,
        },
        shieldBlocked: 37,
        attacksTotal: 124,
      },
    },
    seq: 100,
  };
}

export function botStrategyForIndex(i: number): BotStrategy {
  return (['random', 'trend', 'hold'] as BotStrategy[])[i % 3];
}

export function botNameForStrategy(strategy: BotStrategy, n: number) {
  if (strategy === 'trend') return `추세봇 ${n}`;
  if (strategy === 'hold') return `존버봇 ${n}`;
  return `알파봇 ${n}`;
}

export function nowKstIso() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 19) + '+09:00';
}

export function kstDatePlus(days: number) {
  const d = new Date(Date.now() + 9 * 3600 * 1000 + days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

/** ISO 시각 문자열을 Asia/Seoul 날짜(YYYY-MM-DD)로 변환한다. 이미 +09:00 오프셋이면 그대로 자른다. */
const KST_OFFSET_RE = /\+09(?::?00)?$/;

export function kstDateOf(iso: string | null | undefined, fallback = ''): string {
  if (!iso) return fallback;
  if (/^\d{4}-\d{2}-\d{2}/.test(iso) && KST_OFFSET_RE.test(iso)) return iso.slice(0, 10);
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso.slice(0, 10) || fallback;
  return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** ISO 시각 문자열을 Asia/Seoul 'YYYY-MM-DD HH:mm'로 표시한다. (+09:00로 표기된 문자열만 그대로 자른다) */
export function formatKstDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) && KST_OFFSET_RE.test(iso)) {
    return iso.slice(0, 16).replace('T', ' ');
  }
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso.slice(0, 16).replace('T', ' ');
  return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

export const DELETED_LEAGUES_KEY = 'apewars.deleted_leagues';

/** 방장이 직접 삭제한 시작 전 리그 id를 기기에 기억해 '삭제된 리그예요' 안내에 쓴다. */
export function rememberDeletedLeague(leagueId: string) {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(DELETED_LEAGUES_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    if (!list.includes(leagueId)) {
      const next = [leagueId, ...list].slice(0, 30);
      localStorage.setItem(DELETED_LEAGUES_KEY, JSON.stringify(next));
    }
  } catch {
    // storage unavailable
  }
}

export function getRememberedDeletedLeagues(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DELETED_LEAGUES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
