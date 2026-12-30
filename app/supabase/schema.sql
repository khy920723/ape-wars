-- ============================================================================
-- 개미대전(Ape Wars) Supabase 완전 스키마 (schema.sql)
-- 기준 문서: docs/03_기술설계.md, 07_테이블정의서.md, 08_데이터정의서.md,
--            06_의사결정기록.md(D-001~D-096), 09_공통코드정의서.md
-- 구성: 테이블 22개 · 뷰 2개 · RLS 전 테이블 활성화 · DB 함수(RPC) ·
--       card_types 6종/봇 사용자 6명/앱 설정 시드
-- 실행: Supabase SQL Editor(postgres)에서 1회 실행. 재실행 가능(idempotent).
-- 개인정보·비밀 키 값은 포함하지 않는다.
--
-- DB 함수 오류 키(err.db.*): 문서에 명시된 12개
--   not_in_league, order_closed, stock_suspended, not_theme_stock, bad_quantity,
--   order_blocked, stock_locked, no_price, insufficient_cash, insufficient_shares,
--   bad_side, max_active_leagues
-- 그 밖의 함수 오류 키(동일한 err.db.* 규칙, D-082에 따라 5개 사전에 추가):
--   not_authenticated, no_profile, already_profile, nickname_length, nickname_reserved,
--   bad_name, bad_theme, bad_initial_cash, bad_league_type, bad_dates,
--   bad_tm_settings, bad_card_settings, bad_bot_settings, league_creation_disabled,
--   invite_code_failed, league_not_found, not_owner, already_closed, already_started,
--   league_closed, league_started, league_full, already_joined, tm_days_not_ready,
--   card_unavailable, card_not_found, card_not_picked, card_already_used, card_expired,
--   card_not_usable, no_cards_enabled, no_cards, bad_slots, already_picked,
--   target_required, self_target, bad_target, not_nearby, same_target_limit,
--   effect_exists, no_held_stock, bad_locked_stock,
--   invalid_recovery_code, recovery_blocked, reason_required, not_closed,
--   stock_not_found, bad_card_probabilities, card_probability_sum, bad_range, bad_avatar
-- ============================================================================

begin;

-- (난수·해시는 core의 gen_random_uuid()·sha256()만 사용하므로 별도 extension이 필요 없다)

-- Supabase 기본 역할(로컬/신규 DB에서도 스크립트가 그대로 실행되도록 안전장치)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'create role anon nologin noinherit';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'create role authenticated nologin noinherit';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'create role service_role nologin noinherit bypassrls';
  end if;
end $$;

-- ============================================================================
-- 1. 테이블 (22개)
-- ============================================================================

-- 1) themes: 테마(KRX KRICS 2단계 산업군 24개)
create table if not exists themes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  krics_level smallint not null default 2,
  sort_order smallint not null default 0
);

-- 2) users: 사용자(사람·봇) 프로필. 닉네임·캐릭터 외 개인정보 컬럼 없음(S10)
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid unique references auth.users(id) on delete set null,
  nickname text not null check (char_length(btrim(nickname)) between 2 and 12),
  is_bot boolean not null default false,
  bot_strategy text check (bot_strategy in ('random', 'momentum', 'hold')),
  -- D-107: 선택 가능한 16비트 도트 캐릭터 6종 (기본 bull)
  avatar_key text not null default 'bull' check (avatar_key in ('bull', 'bear', 'cat', 'dog', 'rabbit', 'frog')),
  created_at timestamptz not null default now(),
  recovery_code_hash bytea unique,
  recovery_code_issued_at timestamptz,
  check ((is_bot and bot_strategy is not null and auth_id is null) or (not is_bot and bot_strategy is null))
);

-- 3) user_devices: 기기(익명 계정) ↔ 사용자 연결. 항상 1대만 유지(D-068)
create table if not exists user_devices (
  auth_id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  label text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists user_devices_user_id_idx on user_devices (user_id);

-- 4) recovery_attempts: 복구 코드 입력 기록(15분에 5번 실패 시 차단)
create table if not exists recovery_attempts (
  id bigint generated always as identity primary key,
  auth_id uuid not null,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists recovery_attempts_auth_created_idx on recovery_attempts (auth_id, created_at);

-- 5) daily_metrics: 날짜별 계정 카운트(개인 식별 정보 없음)
create table if not exists daily_metrics (
  metric_date date primary key,
  new_users integer not null,
  device_links integer not null,
  link_failures integer not null,
  link_blocks integer not null
);

-- 6) stocks: 상장사 종목 시드·현재가·거래정지 상태
create table if not exists stocks (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  market text not null default 'KOSPI',
  price bigint not null check (price > 0),
  prev_price bigint not null check (prev_price > 0),
  base_date date,
  is_suspended boolean not null default false,
  suspended_reason text,
  updated_at timestamptz not null default now(),
  theme_id uuid not null references themes(id)
);
create index if not exists stocks_theme_id_idx on stocks (theme_id);

-- 7) stock_prices: 일별 종가 이력(영구 보관, D-073)
create table if not exists stock_prices (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references stocks(id) on delete cascade,
  bas_dt date not null,
  close_price bigint not null check (close_price > 0),
  change_rate numeric(6,2),
  created_at timestamptz not null default now(),
  unique (stock_id, bas_dt)
);

-- 8) stock_news: 종목별 구글 뉴스 제목 상위 3개 이력(영구 보관, D-076)
create table if not exists stock_news (
  id bigint generated always as identity primary key,
  stock_id uuid not null references stocks(id) on delete cascade,
  bas_dt date not null,
  rank smallint not null check (rank between 1 and 3),
  title text not null,
  link text not null,
  pub_date timestamptz,
  created_at timestamptz not null default now(),
  unique (stock_id, bas_dt, rank)
);

-- 9) price_sync_logs: 시세 수집 실행 기록(run_by = cron만, D-061)
create table if not exists price_sync_logs (
  id uuid primary key default gen_random_uuid(),
  run_at timestamptz not null default now(),
  bas_dt date,
  status text not null check (status in ('success', 'no_new_data', 'error')),
  row_count integer not null default 0,
  run_by text not null default 'cron' check (run_by = 'cron'),
  message text
);

-- 10) leagues: 리그 설정·초대 코드·마감/수정/타임머신/카드/봇 설정
create table if not exists leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 20),
  owner_id uuid not null references users(id),
  initial_cash bigint not null check (initial_cash between 1000000 and 100000000 and initial_cash % 100000 = 0),
  league_type text not null default 'live' check (league_type in ('live', 'time_machine')),
  start_date date,
  end_date date,
  invite_code text not null unique check (invite_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  closed_at timestamptz,
  closed_reason text check (closed_reason in ('owner', 'admin', 'auto')),
  edited_at timestamptz,
  created_at timestamptz not null default now(),
  theme_id uuid not null references themes(id),
  cards_per_day smallint not null default 2 check (cards_per_day between 1 and 5),
  same_target_limit smallint not null default 1,
  nearby_count smallint not null default 5 check (nearby_count between 1 and 5),
  bot_fill boolean not null default false,
  bot_count smallint not null default 1 check (bot_count between 1 and 5),
  bots_added_at timestamptz,
  tm_start_date date check (tm_start_date >= date '2020-01-02'),
  tm_trading_days smallint check (tm_trading_days between 5 and 60),
  tm_day_minutes smallint check (tm_day_minutes in (1, 3, 5, 10)),
  started_at timestamptz,
  check (same_target_limit between 1 and cards_per_day),
  check (start_date is null or end_date is null or end_date >= start_date),
  constraint leagues_type_period_check check (
    (league_type = 'live' and start_date is not null and end_date is not null and end_date >= start_date
      and tm_start_date is null and tm_trading_days is null and tm_day_minutes is null)
    or (league_type = 'time_machine' and start_date is null and end_date is null
      and tm_start_date is not null and tm_trading_days is not null and tm_day_minutes is not null)
  )
);

-- 11) league_members: 리그별 참가자, 현금 잔고, 최종 수익률
create table if not exists league_members (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues(id) on delete cascade,
  user_id uuid not null references users(id),
  cash bigint not null check (cash >= 0),
  final_return numeric(8,2),
  joined_at timestamptz not null default now(),
  tm_last_seen_seq smallint,
  unique (league_id, user_id)
);

-- 12) tm_days: 타임머신 거래일 순서(seq ↔ bas_dt)
create table if not exists tm_days (
  league_id uuid not null references leagues(id) on delete cascade,
  seq smallint not null,
  bas_dt date not null,
  primary key (league_id, seq)
);

-- 13) league_excluded_stocks: 타임머신 시작 시점에 종가가 없어 빠진 종목
create table if not exists league_excluded_stocks (
  league_id uuid not null references leagues(id) on delete cascade,
  stock_id uuid not null references stocks(id),
  primary key (league_id, stock_id)
);

-- 14) bot_runs: 봇 하루 두 단계(cards·trades) 실행 기록(잠금 격)
create table if not exists bot_runs (
  league_id uuid not null references leagues(id) on delete cascade,
  card_day date not null,
  phase text not null check (phase in ('cards', 'trades')),
  ran_at timestamptz not null default now(),
  run_by text not null check (run_by in ('visit', 'cron')),
  order_count smallint not null default 0,
  card_count smallint not null default 0,
  primary key (league_id, card_day, phase)
);

-- 15) orders: 체결 주문(보유 종목·평균 단가는 orders에서 계산)
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references league_members(id) on delete cascade,
  stock_id uuid not null references stocks(id),
  side text not null check (side in ('buy', 'sell')),
  quantity integer not null check (quantity > 0),
  price bigint not null check (price > 0),
  card_day date not null,
  created_at timestamptz not null default now()
);
create index if not exists orders_member_card_day_idx on orders (member_id, card_day);

-- 16) card_types: 카드 6종 확률·ON/OFF 설정(B12, D-083)
create table if not exists card_types (
  code text primary key check (code in ('order_block', 'stock_lock', 'cash_freeze', 'fee_bomb', 'shield', 'peek')),
  name text not null,
  probability numeric(5,2) not null check (probability between 0 and 100),
  is_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 17) card_draws: 하루 카드 배분·고름·사용·효과 기록(공개 키 직접 접근 불가)
create table if not exists card_draws (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references league_members(id) on delete cascade,
  draw_date date not null,
  slot smallint not null check (slot between 1 and 5),
  card_code text not null references card_types(code),
  picked_at timestamptz,
  used_at timestamptz,
  target_member_id uuid references league_members(id),
  target_stock_id uuid references stocks(id),
  fee_consumed_at timestamptz,
  shield_consumed_at timestamptz,
  triggered_at timestamptz,
  blocked_by_shield boolean not null default false,
  unique (member_id, draw_date, slot)
);

-- 같은 효과 중복 방지(종목 잠금·엿보기·방패 제외)
create unique index if not exists card_effect_once on card_draws (target_member_id, draw_date, card_code)
  where used_at is not null and not blocked_by_shield
    and card_code not in ('stock_lock', 'peek', 'shield');

-- 종목 잠금은 같은 종목에만 겹치지 않게 한다
create unique index if not exists card_lock_once on card_draws (target_member_id, draw_date, target_stock_id)
  where used_at is not null and not blocked_by_shield and card_code = 'stock_lock';

-- 18) card_events: 카드 사건 기록(알림 원천, 추가만)
create table if not exists card_events (
  id bigint generated always as identity primary key,
  league_id uuid not null references leagues(id) on delete cascade,
  draw_id uuid references card_draws(id) on delete cascade,
  kind text not null check (kind in ('dealt', 'picked', 'used', 'blocked', 'applied', 'hit', 'expired')),
  actor_member_id uuid references league_members(id) on delete cascade,
  target_member_id uuid references league_members(id) on delete cascade,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- 19) app_settings: 방 생성 금지 토글(한 행만, D-061)
create table if not exists app_settings (
  id smallint primary key default 1 check (id = 1),
  allow_league_creation boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 20) admin_actions: BO 개입 기록(추가만, target_id FK 없음)
create table if not exists admin_actions (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('suspend', 'unsuspend', 'force_close', 'delete_league', 'toggle_league_creation', 'card_probability')),
  target_type text not null check (target_type in ('stock', 'league', 'system')),
  target_id uuid,
  reason text,
  detail jsonb,
  actor text not null default 'admin',
  created_at timestamptz not null default now()
);

-- 21) admin_login_attempts: BO 로그인 실패 기록(IP별 5회 → 15분 차단)
create table if not exists admin_login_attempts (
  ip text primary key,
  fail_count integer not null default 0,
  last_failed_at timestamptz,
  blocked_until timestamptz
);

-- 22) purge_logs: purge_expired 실행 기록(prices_deleted 없음, D-073)
create table if not exists purge_logs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  leagues_deleted integer not null,
  users_deleted integer not null,
  message text
);

-- ============================================================================
-- 2. 초기 마스터 시드(재실행 안전: on conflict do nothing/update)
-- ============================================================================

-- 2.1 app_settings: 한 행(방 생성 허용 기본 true)
insert into app_settings (id, allow_league_creation)
values (1, true)
on conflict (id) do nothing;

-- 2.2 card_types: 카드 6종 초기 마스터(확률 합 100, 모두 ON)
insert into card_types (code, name, probability, is_enabled) values
  ('order_block', '주문 봉쇄', 15, true),
  ('stock_lock',  '종목 잠금', 20, true),
  ('cash_freeze', '현금 동결', 20, true),
  ('fee_bomb',    '수수료 폭탄', 15, true),
  ('shield',      '방패', 15, true),
  ('peek',        '엿보기', 15, true)
on conflict (code) do nothing;

-- 2.3 봇 사용자 6명(성향별 2명, 고정 명단) — 리그 삭제·계정 정리에서 제외
insert into users (id, nickname, is_bot, bot_strategy) values
  ('b0b00000-0000-4000-8000-000000000001'::uuid, '랜덤 개미 1', true, 'random'),
  ('b0b00000-0000-4000-8000-000000000002'::uuid, '랜덤 개미 2', true, 'random'),
  ('b0b00000-0000-4000-8000-000000000003'::uuid, '추세 개미 1', true, 'momentum'),
  ('b0b00000-0000-4000-8000-000000000004'::uuid, '추세 개미 2', true, 'momentum'),
  ('b0b00000-0000-4000-8000-000000000005'::uuid, '존버 개미 1', true, 'hold'),
  ('b0b00000-0000-4000-8000-000000000006'::uuid, '존버 개미 2', true, 'hold')
on conflict (id) do nothing;

-- ============================================================================
-- 3. RLS 도우미 함수(정책·뷰에서 사용)
-- ============================================================================
create or replace function current_user_id() returns uuid
language sql stable security definer set search_path = public as $$
  select user_id from user_devices where auth_id = auth.uid()
$$;

create or replace function visible_league_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select league_id from league_members where user_id = current_user_id()
$$;

create or replace function my_member_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from league_members where user_id = current_user_id()
$$;

-- ============================================================================
-- 4. 뷰 (2개)
-- ============================================================================

-- 4.1 테마 선택 목록: 종목이 1개 이상인 테마만, 종목 수와 함께
create or replace view theme_options as
  select t.id, t.name, count(s.id) as stock_count
  from themes t
  join stocks s on s.theme_id = t.id
  group by t.id, t.name, t.sort_order
  order by t.sort_order;

-- 4.2 본인 card_draws 행만 보여 주는 뷰(고르기 전에는 card_code NULL 마스킹)
--     card_draws는 공개 키 직접 접근을 막고(revoke all), 이 뷰로만 본인 행을 읽는다.
revoke all on card_draws from anon, authenticated;
create or replace view my_card_draws as
  select id, member_id, draw_date, slot,
         case when picked_at is null then null else card_code end as card_code,
         picked_at, used_at, target_member_id, target_stock_id,
         fee_consumed_at, shield_consumed_at, triggered_at, blocked_by_shield
  from card_draws
  where member_id in (select id from league_members where user_id = current_user_id());

-- ============================================================================
-- 5. 모든 테이블 RLS 활성화 + 공개 키 SELECT 정책만(쓰기 정책 없음)
-- ============================================================================
alter table users enable row level security;
alter table user_devices enable row level security;
alter table recovery_attempts enable row level security;
alter table daily_metrics enable row level security;
alter table leagues enable row level security;
alter table league_members enable row level security;
alter table tm_days enable row level security;
alter table league_excluded_stocks enable row level security;
alter table bot_runs enable row level security;
alter table themes enable row level security;
alter table stocks enable row level security;
alter table stock_prices enable row level security;
alter table stock_news enable row level security;
alter table price_sync_logs enable row level security;
alter table orders enable row level security;
alter table card_types enable row level security;
alter table card_draws enable row level security;
alter table card_events enable row level security;
alter table app_settings enable row level security;
alter table admin_actions enable row level security;
alter table admin_login_attempts enable row level security;
alter table purge_logs enable row level security;

drop policy if exists "종목 공개" on stocks;
create policy "종목 공개" on stocks for select using (true);

drop policy if exists "시세 공개" on stock_prices;
create policy "시세 공개" on stock_prices for select using (true);

drop policy if exists "종목 뉴스 공개" on stock_news;
create policy "종목 뉴스 공개" on stock_news for select using (true);

drop policy if exists "테마 공개" on themes;
create policy "테마 공개" on themes for select using (true);

drop policy if exists "카드 종류·확률 공개" on card_types;
create policy "카드 종류·확률 공개" on card_types for select using (true);

drop policy if exists "설정 공개" on app_settings;
create policy "설정 공개" on app_settings for select using (true);

drop policy if exists "보이는 리그" on leagues;
create policy "보이는 리그" on leagues for select using (id in (select visible_league_ids()));

drop policy if exists "보이는 리그의 참가자" on league_members;
create policy "보이는 리그의 참가자" on league_members for select using (league_id in (select visible_league_ids()));

drop policy if exists "나와 같은 리그 사람의 닉네임" on users;
create policy "나와 같은 리그 사람의 닉네임" on users for select using (
  id = current_user_id()
  or id in (select user_id from league_members where league_id in (select visible_league_ids()))
);

drop policy if exists "내 주문" on orders;
create policy "내 주문" on orders for select using (member_id in (select my_member_ids()));

drop policy if exists "보이는 리그의 거래일" on tm_days;
create policy "보이는 리그의 거래일" on tm_days for select using (league_id in (select visible_league_ids()));

drop policy if exists "보이는 리그의 제외 종목" on league_excluded_stocks;
create policy "보이는 리그의 제외 종목" on league_excluded_stocks for select using (league_id in (select visible_league_ids()));

drop policy if exists "내가 받거나 쓴 카드 기록" on card_events;
create policy "내가 받거나 쓴 카드 기록" on card_events for select using (
  actor_member_id in (select my_member_ids()) or target_member_id in (select my_member_ids())
);

-- ============================================================================
-- 6. 테이블·뷰 권한: 공개 키(anon/authenticated)는 SELECT만, 쓰기는 service_role 전용
--    (정책이 없는 테이블은 SELECT 권한도 주지 않는다 = 서버 전용)
-- ============================================================================
revoke all on table users, user_devices, recovery_attempts, daily_metrics,
  leagues, league_members, tm_days, league_excluded_stocks, bot_runs,
  themes, stocks, stock_prices, stock_news, price_sync_logs,
  orders, card_types, card_draws, card_events,
  app_settings, admin_actions, admin_login_attempts, purge_logs
  from anon, authenticated;

grant select on table
  users, leagues, league_members, tm_days, league_excluded_stocks,
  themes, stocks, stock_prices, stock_news,
  orders, card_types, card_events, app_settings
  to anon, authenticated;

revoke all on table theme_options, my_card_draws from anon, authenticated, public;
grant select on table theme_options to anon, authenticated;
grant select on table my_card_draws to authenticated;
grant select on table my_card_draws, theme_options to service_role;

grant all on table users, user_devices, recovery_attempts, daily_metrics,
  leagues, league_members, tm_days, league_excluded_stocks, bot_runs,
  themes, stocks, stock_prices, stock_news, price_sync_logs,
  orders, card_types, card_draws, card_events,
  app_settings, admin_actions, admin_login_attempts, purge_logs
  to service_role;

revoke all on all sequences in schema public from anon, authenticated, public;
grant usage, select, update on all sequences in schema public to service_role;

-- ============================================================================
-- 7. DB 함수(RPC)
--    모두 security definer, search_path 고정, 오류는 err.db.* 키로 반환(D-082)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 7.1 내부 공통 도우미
-- ----------------------------------------------------------------------------

-- 코드 생성: 32종 알파벳(0~9 + I·L·O·U 제외 대문자)에서 무작위로 뽑는다.
-- 32는 256의 약수라 바이트 % 32에 치우침이 없다.
-- 난수 바이트: gen_random_uuid()(core CSPRNG v4)에서 고정 비트가 없는 바이트(0~5, 9~14)만 모아 쓴다.
create or replace function generate_code(p_length integer, p_alphabet text)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  v_u1 bytea := uuid_send(gen_random_uuid());
  v_u2 bytea := uuid_send(gen_random_uuid());
  v_bytes bytea;
  v_out text := '';
  v_alpha_len integer := char_length(p_alphabet);
  v_i integer;
begin
  v_bytes := substring(v_u1 from 1 for 6) || substring(v_u1 from 10 for 6)
          || substring(v_u2 from 1 for 6) || substring(v_u2 from 10 for 6);
  for v_i in 0 .. p_length - 1 loop
    v_out := v_out || substr(p_alphabet, (get_byte(v_bytes, v_i) % v_alpha_len) + 1, 1);
  end loop;
  return v_out;
end $$;

-- 시드 문자열 → 0 이상 1 미만 난수(봇 행동 고정용, 결정적)
create or replace function hash_fraction(p_seed text)
returns numeric
language sql immutable security definer set search_path = public as $$
  select (hashtextextended(p_seed, 0) & 9223372036854775807)::numeric / 9223372036854775807::numeric
$$;

-- 리그가 지금 진행 중(active)인가 (R1)
create or replace function is_league_active(p_league_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when l.closed_at is not null then false
    when l.league_type = 'live' then
      (now() at time zone 'Asia/Seoul')::date between l.start_date and l.end_date
    when l.league_type = 'time_machine' then
      l.started_at is not null
      and floor(extract(epoch from now() - l.started_at) / (l.tm_day_minutes * 60))::int + 1
          between 1 and l.tm_trading_days
    else false
  end
  from leagues l
  where l.id = p_league_id
$$;

-- 지금 가상 날짜 번호(부수효과 없음): 시작 시각부터 흐른 시간 ÷ 하루 길이 + 1
create or replace function current_tm_day_raw(p_league_id uuid)
returns table (seq integer, bas_dt date)
language sql stable security definer set search_path = public as $$
  select floor(extract(epoch from now() - l.started_at) / (l.tm_day_minutes * 60))::int + 1,
         d.bas_dt
  from leagues l
  left join tm_days d on d.league_id = l.id
   and d.seq = floor(extract(epoch from now() - l.started_at) / (l.tm_day_minutes * 60))::int + 1
  where l.id = p_league_id and l.started_at is not null
$$;

-- 리그의 오늘 카드 하루(draw_date·card_day): 일반 16:00 KST 기준 날짜, 타임머신 가상 날짜
create or replace function league_card_day(p_league_id uuid)
returns date
language plpgsql stable security definer set search_path = public as $$
declare
  v_l leagues;
  v_dt date;
begin
  select * into v_l from leagues where id = p_league_id;
  if v_l.id is null then
    return null;
  end if;
  if v_l.league_type = 'time_machine' then
    select tm.bas_dt into v_dt from current_tm_day_raw(v_l.id) tm;
    return v_dt;
  end if;
  return ((now() at time zone 'Asia/Seoul') - interval '16 hours')::date;
end $$;

-- 사용자 1명의 진행·대기 리그 수(D-094: active + scheduled, 방장·참가 합산, closed 제외)
create or replace function active_league_count(p_user_id uuid)
returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int
  from leagues l
  where l.closed_at is null
    and (l.owner_id = p_user_id
         or exists (select 1 from league_members m where m.league_id = l.id and m.user_id = p_user_id))
    and (
      (l.league_type = 'live'
        and (now() at time zone 'Asia/Seoul')::date <= l.end_date)
      or (l.league_type = 'time_machine'
        and (l.started_at is null
             or floor(extract(epoch from now() - l.started_at) / (l.tm_day_minutes * 60))::int + 1 <= l.tm_trading_days))
    )
$$;

-- 정리 예정일 계산(D-055·D-072·D-086): 저장하지 않고 계산
create or replace function league_purge_date(p_league leagues)
returns date
language sql stable security definer set search_path = public as $$
  select case
    when (p_league.league_type = 'live'
          and (now() at time zone 'Asia/Seoul')::date < p_league.start_date)
      or (p_league.league_type = 'time_machine'
          and p_league.started_at is null and p_league.closed_at is null)
      then ((p_league.created_at at time zone 'Asia/Seoul')::date + 7)
    when p_league.league_type = 'live'
      then coalesce((p_league.closed_at at time zone 'Asia/Seoul')::date, p_league.end_date) + 30
    else coalesce(
           (p_league.closed_at at time zone 'Asia/Seoul')::date,
           ((p_league.started_at + make_interval(
               mins => p_league.tm_trading_days::int * p_league.tm_day_minutes::int)) at time zone 'Asia/Seoul')::date
         ) + 30
  end
$$;

-- 종목의 특정 카드 하루 체결가(일반: stocks.price, 타임머신: 해당 가상 날짜 종가)
create or replace function stock_day_price(p_stock_id uuid, p_bas_dt date, p_time_machine boolean)
returns bigint
language sql stable security definer set search_path = public as $$
  select case when p_time_machine then
           (select sp.close_price from stock_prices sp where sp.stock_id = p_stock_id and sp.bas_dt = p_bas_dt)
         else
           (select s.price from stocks s where s.id = p_stock_id)
         end
$$;

-- 리그 참가자별 수익률(%, 소수 2자리). 타임머신은 현재(또는 마지막) 가상 날짜 종가로 평가.
create or replace function league_member_returns(p_league_id uuid)
returns table (member_id uuid, return_pct numeric)
language sql stable security definer set search_path = public as $$
  with l as (
    select * from leagues where id = p_league_id
  ),
  d as (
    select case when l.league_type = 'time_machine' then
             coalesce(
               (select tm.bas_dt from current_tm_day_raw(l.id) tm),
               (select td.bas_dt from tm_days td where td.league_id = l.id order by td.seq desc limit 1)
             )
           else null end as as_of
    from l
  ),
  priced as (
    select s.id as stock_id,
           case when l.league_type = 'time_machine' then
             coalesce(
               (select sp.close_price from stock_prices sp where sp.stock_id = s.id and sp.bas_dt = d.as_of),
               (select sp.close_price from stock_prices sp where sp.stock_id = s.id and sp.bas_dt <= d.as_of order by sp.bas_dt desc limit 1),
               s.price
             )
           else s.price end as val_price
    from stocks s cross join l cross join d
  ),
  holdings as (
    select o.member_id, o.stock_id,
           sum(case when o.side = 'buy' then o.quantity else -o.quantity end) as qty
    from orders o
    join league_members lm on lm.id = o.member_id
    where lm.league_id = p_league_id
    group by o.member_id, o.stock_id
  ),
  per_member as (
    select lm.id as member_id_n, lm.cash,
           coalesce((
             select sum(h.qty * pr.val_price)
             from holdings h join priced pr on pr.stock_id = h.stock_id
             where h.member_id = lm.id and h.qty > 0
           ), 0) as stock_value
    from league_members lm
    where lm.league_id = p_league_id
  )
  select pm.member_id_n,
         round(((pm.cash + pm.stock_value - l.initial_cash)::numeric / l.initial_cash) * 100, 2)
  from per_member pm cross join l
$$;

-- 리그 랭킹(R9): 수익률 내림차순, 동률은 마지막 주문 시각이 이른 사람 위, 주문 없는 사람은 같은 수익률 안에서 맨 아래
create or replace function league_ranking(p_league_id uuid)
returns table (member_id uuid, user_id uuid, nickname text, is_bot boolean, pos integer, return_pct numeric)
language sql stable security definer set search_path = public as $$
  with r as (
    select lm.id as m_id, lm.user_id as u_id, u.nickname as nick, u.is_bot as bot,
           coalesce(mr.return_pct, 0) as ret,
           (select max(o.created_at) from orders o where o.member_id = lm.id) as last_order_at
    from league_members lm
    join users u on u.id = lm.user_id
    left join league_member_returns(p_league_id) mr on mr.member_id = lm.id
    where lm.league_id = p_league_id
  )
  select r.m_id, r.u_id, r.nick, r.bot,
         row_number() over (
           order by r.ret desc, (r.last_order_at is null), r.last_order_at asc, r.m_id
         )::int,
         r.ret
  from r
$$;

-- ----------------------------------------------------------------------------
-- 7.2 프로필·기기 연결 (F1, F24, §14)
-- ----------------------------------------------------------------------------

create or replace function create_profile(p_nickname text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_auth uuid := auth.uid();
  v_nick text := btrim(coalesce(p_nickname, ''));
  v_code text;
  v_hash bytea;
  v_user_id uuid;
  v_existing uuid;
begin
  if v_auth is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select d.user_id into v_existing from user_devices d where d.auth_id = v_auth;
  if v_existing is not null then
    raise exception using errcode = 'P0001', message = 'err.db.already_profile';
  end if;
  select u.id into v_existing from users u where u.auth_id = v_auth;
  if v_existing is not null then
    raise exception using errcode = 'P0001', message = 'err.db.already_profile';
  end if;
  if char_length(v_nick) < 2 or char_length(v_nick) > 12 then
    raise exception using errcode = 'P0001', message = 'err.db.nickname_length';
  end if;
  if v_nick ~ '개미\s*[0-9]+$' then
    raise exception using errcode = 'P0001', message = 'err.db.nickname_reserved';
  end if;

  v_code := generate_code(12, '0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  v_hash := sha256(convert_to(v_code, 'UTF8'));

  insert into users (auth_id, nickname, is_bot, recovery_code_hash, recovery_code_issued_at)
  values (v_auth, v_nick, false, v_hash, now())
  returning id into v_user_id;

  insert into user_devices (auth_id, user_id, label, created_at, last_seen_at)
  values (v_auth, v_user_id, null, now(), now());

  return jsonb_build_object('user_id', v_user_id, 'nickname', v_nick, 'recovery_code', v_code);
end $$;

create or replace function link_device(p_code text, p_label text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_auth uuid := auth.uid();
  v_norm text;
  v_hash bytea;
  v_user users;
  v_uid uuid;
  v_fail integer;
begin
  if v_auth is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select count(*) into v_fail
    from recovery_attempts ra
   where ra.auth_id = v_auth and not ra.succeeded and ra.created_at > now() - interval '15 minutes';
  if v_fail >= 5 then
    return jsonb_build_object('ok', false, 'error', 'err.db.recovery_blocked');
  end if;

  v_norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if v_norm !~ '^[0-9A-Z]{12}$' then
    insert into recovery_attempts (auth_id, succeeded) values (v_auth, false);
    return jsonb_build_object('ok', false, 'error', 'err.db.invalid_recovery_code');
  end if;

  v_hash := sha256(convert_to(v_norm, 'UTF8'));
  select * into v_user from users u where u.recovery_code_hash = v_hash and not u.is_bot;
  if v_user.id is null then
    insert into recovery_attempts (auth_id, succeeded) values (v_auth, false);
    return jsonb_build_object('ok', false, 'error', 'err.db.invalid_recovery_code');
  end if;

  v_uid := v_user.id;
  select * into v_user from users u where u.id = v_uid for update;

  delete from user_devices d where d.user_id = v_uid or d.auth_id = v_auth;
  insert into user_devices (auth_id, user_id, label, created_at, last_seen_at)
  values (v_auth, v_uid, p_label, now(), now());

  insert into recovery_attempts (auth_id, succeeded) values (v_auth, true);
  return jsonb_build_object('ok', true, 'user_id', v_uid, 'nickname', v_user.nickname);
end $$;

create or replace function reissue_recovery_code()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_auth uuid := auth.uid();
  v_code text;
  v_hash bytea;
begin
  if v_uid is null or v_auth is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  v_code := generate_code(12, '0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  v_hash := sha256(convert_to(v_code, 'UTF8'));
  update users u
     set recovery_code_hash = v_hash, recovery_code_issued_at = now()
   where u.id = v_uid;
  delete from user_devices d where d.user_id = v_uid and d.auth_id <> v_auth;
  return jsonb_build_object('recovery_code', v_code);
end $$;

create or replace function touch_device()
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_auth uuid := auth.uid();
begin
  if v_auth is null then
    return;
  end if;
  update user_devices d
     set last_seen_at = now()
   where d.auth_id = v_auth
     and d.last_seen_at < now() - interval '1 day';
end $$;

-- D-107: 내 프로필 캐릭터 저장 — auth.uid() 본인 행만 갱신
create or replace function set_my_avatar(p_avatar_key text)
returns users
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_key text := btrim(coalesce(p_avatar_key, ''));
  v_user users;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  if v_key not in ('bull', 'bear', 'cat', 'dog', 'rabbit', 'frog') then
    raise exception using errcode = 'P0001', message = 'err.db.bad_avatar';
  end if;
  update users u
     set avatar_key = v_key
   where u.id = v_uid
  returning * into v_user;
  if v_user.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_profile';
  end if;
  return v_user;
end $$;

-- ----------------------------------------------------------------------------
-- 7.3 리그 생성·수정·참여·마감·시작 (F2, F3, F10, F20, F21, D-059·079·085·093·094)
-- ----------------------------------------------------------------------------

create or replace function create_league(
  p_name text,
  p_theme_id uuid,
  p_initial_cash bigint,
  p_start_date date default null,
  p_end_date date default null,
  p_league_type text default 'live',
  p_cards_per_day smallint default null,
  p_same_target_limit smallint default null,
  p_nearby_count smallint default 5,
  p_bot_fill boolean default false,
  p_bot_count smallint default 1,
  p_tm_start_date date default null,
  p_tm_trading_days smallint default null,
  p_tm_day_minutes smallint default null
) returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_locked_uid uuid;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_l leagues;
  v_code text;
  v_cards smallint;
  v_same smallint;
  v_nearby smallint;
  v_bots smallint;
  v_tm_days smallint;
  v_tm_minutes smallint;
  v_allow boolean;
  v_i integer;
  v_attempt integer;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_profile';
  end if;

  select s.allow_league_creation into v_allow from app_settings s where s.id = 1;
  if coalesce(v_allow, false) is not true then
    raise exception using errcode = 'P0001', message = 'err.db.league_creation_disabled';
  end if;

  if char_length(btrim(coalesce(p_name, ''))) < 2 or char_length(btrim(coalesce(p_name, ''))) > 20 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_name';
  end if;

  if p_theme_id is null or not exists (select 1 from stocks s where s.theme_id = p_theme_id) then
    raise exception using errcode = 'P0001', message = 'err.db.bad_theme';
  end if;

  if p_initial_cash is null or p_initial_cash < 1000000 or p_initial_cash > 100000000 or p_initial_cash % 100000 <> 0 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_initial_cash';
  end if;

  if p_league_type is null or p_league_type not in ('live', 'time_machine') then
    raise exception using errcode = 'P0001', message = 'err.db.bad_league_type';
  end if;

  if p_league_type = 'live' then
    if p_start_date is null or p_end_date is null or p_start_date < v_today or p_end_date < p_start_date then
      raise exception using errcode = 'P0001', message = 'err.db.bad_dates';
    end if;
    v_tm_days := null;
    v_tm_minutes := null;
  else
    v_tm_days := coalesce(p_tm_trading_days, 20);
    v_tm_minutes := coalesce(p_tm_day_minutes, 5);
    if p_tm_start_date is null or p_tm_start_date < date '2020-01-02'
       or v_tm_days < 5 or v_tm_days > 60
       or v_tm_minutes not in (1, 3, 5, 10) then
      raise exception using errcode = 'P0001', message = 'err.db.bad_tm_settings';
    end if;
  end if;

  v_cards := coalesce(p_cards_per_day, case when p_league_type = 'live' then 2 else 1 end);
  v_same := coalesce(p_same_target_limit, 1);
  v_nearby := coalesce(p_nearby_count, 5);
  v_bots := coalesce(p_bot_count, 1);
  if v_cards < 1 or v_cards > 5 or v_same < 1 or v_same > v_cards then
    raise exception using errcode = 'P0001', message = 'err.db.bad_card_settings';
  end if;
  if v_nearby < 1 or v_nearby > 5 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_card_settings';
  end if;
  if v_bots < 1 or v_bots > 5 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_bot_settings';
  end if;

  -- D-094: 유저 행을 먼저 잠가 같은 사용자의 동시 만들기·참여를 직렬화
  select u.id into v_locked_uid from users u where u.id = v_uid for update;
  if v_locked_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_profile';
  end if;
  if active_league_count(v_uid) >= 2 then
    raise exception using errcode = 'P0001', message = 'err.db.max_active_leagues';
  end if;

  -- 초대 코드: 8자리(0·O·1·I 제외 32종), 겹치면 다시 만든다(S8)
  v_code := null;
  for v_attempt in 1 .. 20 loop
    v_code := generate_code(8, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    exit when not exists (select 1 from leagues l where l.invite_code = v_code);
    v_code := null;
  end loop;
  if v_code is null then
    raise exception using errcode = 'P0001', message = 'err.db.invite_code_failed';
  end if;

  insert into leagues (
    name, owner_id, initial_cash, league_type, start_date, end_date, invite_code,
    theme_id, cards_per_day, same_target_limit, nearby_count, bot_fill, bot_count,
    tm_start_date, tm_trading_days, tm_day_minutes
  ) values (
    btrim(p_name), v_uid, p_initial_cash, p_league_type,
    case when p_league_type = 'live' then p_start_date else null end,
    case when p_league_type = 'live' then p_end_date else null end,
    v_code, p_theme_id, v_cards, v_same, v_nearby, false, v_bots,  -- D-113: p_bot_fill 무시, 항상 bot_fill=false
    case when p_league_type = 'time_machine' then p_tm_start_date else null end,
    v_tm_days, v_tm_minutes
  ) returning * into v_l;

  insert into league_members (league_id, user_id, cash)
  values (v_l.id, v_uid, v_l.initial_cash);

  return v_l;
end $$;

create or replace function update_league(
  p_league_id uuid,
  p_name text default null,
  p_initial_cash bigint default null,
  p_start_date date default null,
  p_end_date date default null,
  p_tm_start_date date default null,
  p_tm_trading_days smallint default null
) returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_l leagues;
  v_name text;
  v_cash bigint;
  v_start date;
  v_end date;
  v_tm_start date;
  v_tm_days smallint;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.owner_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'err.db.not_owner';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.league_closed';
  end if;

  if v_l.league_type = 'live' then
    if v_today >= v_l.start_date then
      raise exception using errcode = 'P0001', message = 'err.db.already_started';
    end if;
  else
    if v_l.started_at is not null then
      raise exception using errcode = 'P0001', message = 'err.db.already_started';
    end if;
  end if;

  v_name := coalesce(nullif(btrim(coalesce(p_name, '')), ''), v_l.name);
  if char_length(v_name) < 2 or char_length(v_name) > 20 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_name';
  end if;

  v_cash := coalesce(p_initial_cash, v_l.initial_cash);
  if v_cash < 1000000 or v_cash > 100000000 or v_cash % 100000 <> 0 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_initial_cash';
  end if;

  if v_l.league_type = 'live' then
    v_start := coalesce(p_start_date, v_l.start_date);
    v_end := coalesce(p_end_date, v_l.end_date);
    if v_start is null or v_end is null or v_start < v_today or v_end < v_start then
      raise exception using errcode = 'P0001', message = 'err.db.bad_dates';
    end if;
    v_tm_start := null;
    v_tm_days := null;
  else
    v_tm_start := coalesce(p_tm_start_date, v_l.tm_start_date);
    v_tm_days := coalesce(p_tm_trading_days, v_l.tm_trading_days);
    if v_tm_start is null or v_tm_start < date '2020-01-02' or v_tm_days < 5 or v_tm_days > 60 then
      raise exception using errcode = 'P0001', message = 'err.db.bad_tm_settings';
    end if;
    v_start := null;
    v_end := null;
  end if;

  update leagues l
     set name = v_name,
         initial_cash = v_cash,
         start_date = v_start,
         end_date = v_end,
         tm_start_date = v_tm_start,
         tm_trading_days = v_tm_days,
         edited_at = now()
   where l.id = v_l.id
   returning * into v_l;

  -- D-059·D-079: 초기 자금을 바꾸면 기존 참가자 cash를 모두 새 초기 자금으로 갱신(시작 전이라 주문 없음)
  update league_members lm
     set cash = v_cash
   where lm.league_id = v_l.id
     and lm.cash <> v_cash;

  return v_l;
end $$;

create or replace function join_league(p_code text)
returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_l leagues;
  v_uid uuid;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_total integer;
begin
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if v_code is null or v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;

  -- D-045: 참가자 행이 아니라 리그 행을 잠가 정원 동시성 확인
  select * into v_l from leagues l where l.invite_code = v_code for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;

  v_uid := current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_profile';
  end if;

  -- D-094: users 행 for update 잠금 뒤 진행·대기 리그 수 확인
  select u.id into v_uid from users u where u.id = v_uid for update;
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_profile';
  end if;

  if exists (select 1 from league_members lm where lm.league_id = v_l.id and lm.user_id = v_uid) then
    raise exception using errcode = 'P0001', message = 'err.db.already_joined';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.league_closed';
  end if;
  if v_l.league_type = 'live' then
    if v_today > v_l.end_date then
      raise exception using errcode = 'P0001', message = 'err.db.league_closed';
    end if;
    if v_today >= v_l.start_date then
      raise exception using errcode = 'P0001', message = 'err.db.league_started';
    end if;
  else
    if v_l.started_at is not null then
      raise exception using errcode = 'P0001', message = 'err.db.league_started';
    end if;
  end if;

  -- D-113: 대기 방에서 넣은 봇이 먼저 자리를 차지하므로 정원 6명은 사람+봇 합산으로 센다
  select count(*) into v_total
    from league_members lm
   where lm.league_id = v_l.id;
  if v_total >= 6 then
    raise exception using errcode = 'P0001', message = 'err.db.league_full';
  end if;

  if active_league_count(v_uid) >= 2 then
    raise exception using errcode = 'P0001', message = 'err.db.max_active_leagues';
  end if;

  insert into league_members (league_id, user_id, cash)
  values (v_l.id, v_uid, v_l.initial_cash);

  return v_l;
end $$;

create or replace function close_league(p_league_id uuid)
returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_l leagues;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.owner_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'err.db.not_owner';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.already_closed';
  end if;
  if v_l.league_type = 'live' and (now() at time zone 'Asia/Seoul')::date > v_l.end_date then
    raise exception using errcode = 'P0001', message = 'err.db.already_closed';
  end if;

  update league_members lm
     set final_return = r.return_pct
    from league_member_returns(v_l.id) r
   where lm.id = r.member_id and lm.league_id = v_l.id;

  update leagues l
     set closed_at = now(), closed_reason = 'owner'
   where l.id = v_l.id
   returning * into v_l;
  return v_l;
end $$;

-- D-104: 방장 본인이 시작 전(scheduled) 방을 삭제한다. on delete cascade로 참가·주문·카드가 함께 지워진다.
create or replace function delete_my_league(p_league_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_l leagues;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.owner_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'err.db.not_owner';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.league_closed';
  end if;
  if v_l.started_at is not null
     or (v_l.league_type = 'live' and v_today >= v_l.start_date) then
    raise exception using errcode = 'P0001', message = 'err.db.already_started';
  end if;
  delete from leagues l where l.id = v_l.id;
  return true;
end $$;

create or replace function start_tm_league(p_league_id uuid)
returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_l leagues;
  v_missing integer;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.owner_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'err.db.not_owner';
  end if;
  if v_l.league_type <> 'time_machine' then
    raise exception using errcode = 'P0001', message = 'err.db.bad_league_type';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.already_closed';
  end if;
  if v_l.started_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.already_started';
  end if;

  select count(*) into v_missing
    from generate_series(1, v_l.tm_trading_days::int) g(seq)
   where not exists (select 1 from tm_days d where d.league_id = v_l.id and d.seq = g.seq::smallint);
  if v_missing > 0 then
    raise exception using errcode = 'P0001', message = 'err.db.tm_days_not_ready';
  end if;

  update leagues l set started_at = now() where l.id = v_l.id returning * into v_l;
  perform add_bots(v_l.id);
  return v_l;
end $$;

create or replace function advance_tm(p_league_id uuid)
returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_l leagues;
  v_seq integer;
  v_s integer;
  v_day date;
begin
  if v_uid is not null and not exists (
    select 1 from league_members lm where lm.league_id = p_league_id and lm.user_id = v_uid
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;

  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.league_type <> 'time_machine' then
    return v_l;
  end if;
  if v_l.started_at is null or v_l.closed_at is not null then
    return v_l;
  end if;

  v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;

  -- 끝난 날의 봇 매매를 차례로 따라잡는다(최대 60일 = tm_trading_days 상한)
  if v_seq > 1 then
    for v_s in 1 .. least(v_seq - 1, v_l.tm_trading_days::int) loop
      select d.bas_dt into v_day from tm_days d where d.league_id = v_l.id and d.seq = v_s::smallint;
      if v_day is not null then
        if not exists (
          select 1 from bot_runs r where r.league_id = v_l.id and r.card_day = v_day and r.phase = 'trades'
        ) then
          perform bot_trades(v_l.id, v_day, 'visit');
        end if;
      end if;
    end loop;
  end if;

  -- 오늘 가상 날짜의 봇 카드
  if v_seq between 1 and v_l.tm_trading_days then
    perform bot_cards(v_l.id);
  end if;

  -- 마지막 가상 날짜를 지났으면 자동 마감(closed_reason = 'auto')
  if v_seq > v_l.tm_trading_days then
    update leagues l
       set closed_at = now(), closed_reason = 'auto'
     where l.id = v_l.id
     returning * into v_l;
  end if;

  return v_l;
end $$;

-- 별칭(문서·클라이언트 표기 호환): edit_league = update_league, start_league = start_tm_league
create or replace function edit_league(
  p_league_id uuid,
  p_name text default null,
  p_initial_cash bigint default null,
  p_start_date date default null,
  p_end_date date default null,
  p_tm_start_date date default null,
  p_tm_trading_days smallint default null
) returns leagues
language sql security definer set search_path = public as $$
  select * from update_league(p_league_id, p_name, p_initial_cash, p_start_date, p_end_date, p_tm_start_date, p_tm_trading_days)
$$;

create or replace function start_league(p_league_id uuid)
returns leagues
language sql security definer set search_path = public as $$
  select * from start_tm_league(p_league_id)
$$;

-- ----------------------------------------------------------------------------
-- 7.4 주문 (F5·F6, S3·S4, 04 카드 효과, §11)
-- ----------------------------------------------------------------------------

-- 주문: 확인, 주문 저장, 현금 증감을 한 트랜잭션에서 처리
-- p_tm_seq: 봇 따라잡기(bot_trades)가 넘기는 가상 날짜 번호. NULL이면 일반 리그 또는 current_tm_day_raw 계산
create or replace function place_order_core(
  p_member_id uuid,
  p_stock_id uuid,
  p_side text,
  p_qty integer,
  p_tm_seq integer default null
) returns orders
language plpgsql security definer set search_path = public as $$
declare
  v_m league_members;
  v_l leagues;
  v_s stocks;
  v_o orders;
  v_price bigint;
  v_held integer;
  v_card_day date := ((now() at time zone 'Asia/Seoul') - interval '16 hours')::date;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_seq integer;
  v_bas_dt date;
  v_blocked boolean;
  v_freeze numeric;
  v_fee boolean;
  v_fee_mult numeric;
  v_need numeric;
  v_max_qty integer;
  v_draw_id uuid;
  v_actor uuid;
begin
  -- S4: 참가자 행을 잠가 동시 주문을 직렬화
  select * into v_m from league_members lm where lm.id = p_member_id for update;
  if v_m.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_l from leagues l where l.id = v_m.league_id;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;

  -- 기간·마감 확인 및 카드 하루 계산
  if v_l.league_type = 'time_machine' then
    if v_l.started_at is null or v_l.closed_at is not null then
      raise exception using errcode = 'P0001', message = 'err.db.order_closed';
    end if;
    select tm.seq, tm.bas_dt into v_seq, v_bas_dt from current_tm_day_raw(v_l.id) tm;
    if v_seq is null then
      raise exception using errcode = 'P0001', message = 'err.db.order_closed';
    end if;
    if p_tm_seq is null then
      -- 사람 주문: 지금 가상 날짜
      if v_seq < 1 or v_seq > v_l.tm_trading_days then
        raise exception using errcode = 'P0001', message = 'err.db.order_closed';
      end if;
      v_card_day := v_bas_dt;
    else
      -- 봇 따라잡기: 지금보다 같거나 이전의 유효한 가상 날짜만 허용(미래 날짜 거절)
      if p_tm_seq < 1 or p_tm_seq > v_l.tm_trading_days or p_tm_seq > v_seq then
        raise exception using errcode = 'P0001', message = 'err.db.order_closed';
      end if;
      select d.bas_dt into v_card_day from tm_days d where d.league_id = v_l.id and d.seq = p_tm_seq::smallint;
      if v_card_day is null then
        raise exception using errcode = 'P0001', message = 'err.db.order_closed';
      end if;
    end if;
  else
    if v_l.closed_at is not null or v_today < v_l.start_date or v_today > v_l.end_date then
      raise exception using errcode = 'P0001', message = 'err.db.order_closed';
    end if;
    v_card_day := ((now() at time zone 'Asia/Seoul') - interval '16 hours')::date;
  end if;

  -- 종목·테마·수량·구분 검사
  select * into v_s from stocks s where s.id = p_stock_id;
  if v_s.id is null or v_s.is_suspended then
    raise exception using errcode = 'P0001', message = 'err.db.stock_suspended';
  end if;
  if v_s.theme_id <> v_l.theme_id then
    raise exception using errcode = 'P0001', message = 'err.db.not_theme_stock';
  end if;
  if v_l.league_type = 'time_machine' and exists (
    select 1 from league_excluded_stocks e where e.league_id = v_l.id and e.stock_id = v_s.id
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.not_theme_stock';
  end if;
  if p_qty is null or p_qty < 1 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_quantity';
  end if;
  if p_side is null or p_side not in ('buy', 'sell') then
    raise exception using errcode = 'P0001', message = 'err.db.bad_side';
  end if;

  -- 체결가(일반: stocks.price, 타임머신: 해당 가상 날짜 종가)
  if v_l.league_type = 'time_machine' then
    select sp.close_price into v_price from stock_prices sp
     where sp.stock_id = v_s.id and sp.bas_dt = v_card_day;
  else
    v_price := v_s.price;
  end if;
  if v_price is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_price';
  end if;

  -- 카드 효과(오늘 card_day 기준, 방패에 막힌 카드 제외)
  select exists (select 1 from orders o where o.member_id = v_m.id and o.card_day = v_card_day)
    into v_blocked;
  if v_blocked and exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_card_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'order_block'
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.order_blocked';
  end if;
  if exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_card_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'stock_lock'
      and d.target_stock_id = v_s.id
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.stock_locked';
  end if;
  select case when exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_card_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'cash_freeze'
  ) then 0.3 else 0 end into v_freeze;
  select exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_card_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'fee_bomb'
      and d.fee_consumed_at is null
  ) into v_fee;
  v_fee_mult := case when v_fee then 1.01 else 1 end;

  if p_side = 'buy' then
    v_need := v_price::numeric * p_qty * v_fee_mult;
    if v_need > v_m.cash::numeric * (1 - v_freeze) then
      v_max_qty := floor((v_m.cash::numeric * (1 - v_freeze)) / (v_price::numeric * v_fee_mult))::int;
      raise exception using errcode = 'P0001', message = 'err.db.insufficient_cash',
        detail = jsonb_build_object('max_qty', v_max_qty)::text;
    end if;
    update league_members lm
       set cash = lm.cash - round(v_price::numeric * p_qty * v_fee_mult)::bigint
     where lm.id = v_m.id;
  else
    select coalesce(sum(case when o.side = 'buy' then o.quantity else -o.quantity end), 0)
      into v_held
      from orders o where o.member_id = v_m.id and o.stock_id = v_s.id;
    if v_held < p_qty then
      raise exception using errcode = 'P0001', message = 'err.db.insufficient_shares',
        detail = jsonb_build_object('held', v_held)::text;
    end if;
    update league_members lm
       set cash = lm.cash + round(v_price::numeric * p_qty * (case when v_fee then 0.99 else 1 end))::bigint
     where lm.id = v_m.id;
  end if;

  -- 수수료 폭탄 사용 처리 + 적중 기록
  if v_fee then
    select d.id, d.member_id into v_draw_id, v_actor
      from card_draws d
     where d.target_member_id = v_m.id and d.draw_date = v_card_day and d.card_code = 'fee_bomb'
       and d.used_at is not null and not d.blocked_by_shield and d.fee_consumed_at is null
     order by d.used_at asc, d.id
     limit 1;
    if v_draw_id is not null then
      update card_draws d
         set fee_consumed_at = now(), triggered_at = coalesce(d.triggered_at, now())
       where d.id = v_draw_id;
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      values (v_l.id, v_draw_id, 'hit', v_actor, v_m.id,
              jsonb_build_object('card_code', 'fee_bomb', 'stock_id', v_s.id, 'side', p_side, 'qty', p_qty));
    end if;
  end if;

  insert into orders (member_id, stock_id, side, quantity, price, card_day)
  values (v_m.id, v_s.id, p_side, p_qty, v_price, v_card_day)
  returning * into v_o;
  return v_o;
end $$;

-- FO가 부르는 함수: 로그인한 본인의 참가 행에만 주문할 수 있다
create or replace function place_order(
  p_league_id uuid,
  p_stock_id uuid,
  p_side text,
  p_qty integer
) returns orders
language plpgsql security definer set search_path = public as $$
declare
  v_member uuid;
begin
  select lm.id into v_member
    from league_members lm
   where lm.league_id = p_league_id and lm.user_id = current_user_id();
  if v_member is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  return place_order_core(v_member, p_stock_id, p_side, p_qty, null);
end $$;

-- 주문 시도(봇용): 카드·잔고 등 게임 규칙 오류(err.db.*)는 건너뛰고 성공 여부만 돌려준다
create or replace function try_order(
  p_member_id uuid,
  p_stock_id uuid,
  p_side text,
  p_qty integer,
  p_tm_seq integer default null
) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform place_order_core(p_member_id, p_stock_id, p_side, p_qty, p_tm_seq);
    return true;
  exception when others then
    if sqlerrm like 'err.db.%' then
      return false;
    end if;
    raise;
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 7.5 카드 (F17~F19, 04 카드 대결 명세, §11)
-- ----------------------------------------------------------------------------

-- 카드 5장 배분(지연 배분). p_seed가 있으면 결정적 추첨(봇), 없으면 random().
-- 이미 그날 카드가 있으면 아무것도 하지 않는다.
create or replace function deal_cards_core(
  p_member_id uuid,
  p_league_id uuid,
  p_card_day date,
  p_seed text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_slot smallint;
  v_roll numeric;
  v_cum numeric;
  v_code text;
  v_ct record;
  v_id uuid;
begin
  if exists (select 1 from card_draws d where d.member_id = p_member_id and d.draw_date = p_card_day) then
    return;
  end if;
  if not exists (select 1 from card_types ct where ct.is_enabled) then
    raise exception using errcode = 'P0001', message = 'err.db.no_cards_enabled';
  end if;

  for v_slot in 1 .. 5 loop
    if p_seed is null then
      v_roll := random() * 100;
    else
      v_roll := hash_fraction(p_seed || ':slot:' || v_slot::text) * 100;
    end if;
    v_cum := 0;
    v_code := null;
    for v_ct in
      select ct.code, ct.probability from card_types ct where ct.is_enabled order by ct.code
    loop
      v_cum := v_cum + v_ct.probability;
      if v_roll < v_cum then
        v_code := v_ct.code;
        exit;
      end if;
    end loop;
    if v_code is null then
      select ct.code into v_code from card_types ct
       where ct.is_enabled and ct.probability > 0
       order by ct.code desc limit 1;
    end if;
    if v_code is null then
      raise exception using errcode = 'P0001', message = 'err.db.no_cards_enabled';
    end if;

    v_id := null;
    insert into card_draws (member_id, draw_date, slot, card_code)
    values (p_member_id, p_card_day, v_slot, v_code)
    on conflict (member_id, draw_date, slot) do nothing
    returning id into v_id;

    if v_id is not null then
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      values (p_league_id, v_id, 'dealt', p_member_id, null, jsonb_build_object('slot', v_slot));
    end if;
  end loop;
end $$;

-- 오늘 카드 배분(FO): 오늘 카드가 없으면 5장 뽑아 저장, 슬롯만(고르기 전 card_code는 NULL 마스킹) 돌려준다
create or replace function draw_cards(p_league_id uuid)
returns setof my_card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_member league_members;
  v_l leagues;
  v_day date;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_member from league_members lm where lm.league_id = p_league_id and lm.user_id = v_uid;
  if v_member.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  -- advance_tm(리그 행 FOR UPDATE)과 같은 순서로 리그 행 FOR SHARE를 먼저 잡아 직렬화한다.
  -- (봇 use_card의 대상 참가 행 잠금 × card_draws FK의 leagues KEY SHARE 잠금 교착 방지)
  select * into v_l from leagues l where l.id = p_league_id for share;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if not is_league_active(v_l.id) then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;

  -- 지난날 안 쓴 카드·남은 방패 소멸 사건 정리(다음 배분 때 함께, 중복 없이)
  insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
  select v_l.id, d.id, 'expired', d.member_id, null,
         case when d.picked_at is null then jsonb_build_object('slot', d.slot)
              else jsonb_build_object('slot', d.slot, 'card_code', d.card_code) end
    from card_draws d
   where d.member_id = v_member.id
     and d.draw_date < v_day
     and d.used_at is null
     and not exists (
       select 1 from card_events e where e.draw_id = d.id and e.kind = 'expired'
     );

  if not exists (select 1 from card_draws d where d.member_id = v_member.id and d.draw_date = v_day) then
    perform deal_cards_core(v_member.id, v_l.id, v_day, null);
  end if;

  return query
    select * from my_card_draws d
     where d.member_id = v_member.id and d.draw_date = v_day
     order by d.slot;
end $$;

-- 카드 고르기(FO): 오늘 카드 중 cards_per_day 이하 슬롯을 뒤집는다(하루 한 번).
create or replace function pick_cards(p_league_id uuid, p_slots smallint[])
returns setof my_card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_member league_members;
  v_l leagues;
  v_day date;
  v_cnt integer;
  v_distinct integer;
  v_done integer;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_member from league_members lm where lm.league_id = p_league_id and lm.user_id = v_uid;
  if v_member.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  -- advance_tm(리그 행 FOR UPDATE)과 같은 순서로 리그 행 FOR SHARE를 먼저 잡아 직렬화한다.
  select * into v_l from leagues l where l.id = p_league_id for share;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if not is_league_active(v_l.id) then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;

  if p_slots is null or array_length(p_slots, 1) is null then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;
  v_cnt := array_length(p_slots, 1);
  select count(distinct s.v) into v_distinct from unnest(p_slots) as s(v);
  if v_distinct <> v_cnt or v_cnt < 1 or v_cnt > v_l.cards_per_day then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;
  if exists (select 1 from unnest(p_slots) as s(v) where s.v is null or s.v < 1 or s.v > 5) then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;

  if not exists (select 1 from card_draws d where d.member_id = v_member.id and d.draw_date = v_day) then
    raise exception using errcode = 'P0001', message = 'err.db.no_cards';
  end if;
  if exists (
    select 1 from card_draws d
     where d.member_id = v_member.id and d.draw_date = v_day and d.picked_at is not null
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.already_picked';
  end if;

  update card_draws d
     set picked_at = now()
   where d.member_id = v_member.id
     and d.draw_date = v_day
     and d.slot = any(p_slots)
     and d.picked_at is null;
  get diagnostics v_done = row_count;
  if v_done <> v_cnt then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;

  insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
  select v_l.id, d.id, 'picked', v_member.id, null,
         jsonb_build_object('slot', d.slot, 'card_code', d.card_code)
    from card_draws d
   where d.member_id = v_member.id and d.draw_date = v_day and d.slot = any(p_slots);

  return query
    select * from my_card_draws d
     where d.member_id = v_member.id and d.draw_date = v_day
     order by d.slot;
end $$;

-- 카드 사용 핵심(사람 use_card·봇 bot_cards 공용): 9단계 검사 → 방패 판정 → 효과 기록(D-101 수신 상한 폐지)
create or replace function use_card_core(
  p_actor_member_id uuid,
  p_draw_id uuid,
  p_target_member_id uuid,
  p_stock_id uuid
) returns card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_actor league_members;
  v_l leagues;
  v_draw card_draws;
  v_target league_members;
  v_day date;
  v_code text;
  v_actor_pos integer;
  v_nearby uuid[];
  v_used_cnt integer;
  v_shield_id uuid;
  v_has_peek boolean;
  v_held uuid[];
  v_stock uuid;
begin
  select * into v_actor from league_members lm where lm.id = p_actor_member_id;
  if v_actor.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_l from leagues l where l.id = v_actor.league_id;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  if not is_league_active(v_l.id) then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;

  -- 3) 내 카드, 고른 상태(보유), 오늘 카드, 아직 안 씀
  select * into v_draw from card_draws d where d.id = p_draw_id for update;
  if v_draw.id is null or v_draw.member_id <> v_actor.id then
    raise exception using errcode = 'P0001', message = 'err.db.card_not_found';
  end if;
  if v_draw.picked_at is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_not_picked';
  end if;
  if v_draw.used_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.card_already_used';
  end if;
  if v_draw.draw_date <> v_day then
    raise exception using errcode = 'P0001', message = 'err.db.card_expired';
  end if;
  v_code := v_draw.card_code;
  if v_code = 'shield' then
    raise exception using errcode = 'P0001', message = 'err.db.card_not_usable';
  end if;

  -- 4~5) 대상 확인 + 대상 참가 행 for update 잠금(동시 요청 직렬화)
  if p_target_member_id is null then
    raise exception using errcode = 'P0001', message = 'err.db.target_required';
  end if;
  if p_target_member_id = v_actor.id then
    raise exception using errcode = 'P0001', message = 'err.db.self_target';
  end if;
  select * into v_target from league_members lm
   where lm.id = p_target_member_id and lm.league_id = v_l.id
   for update;
  if v_target.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.bad_target';
  end if;

  -- 6) 근처 인원(현재 랭킹으로 다시 계산)
  select r.pos into v_actor_pos from league_ranking(v_l.id) r where r.member_id = v_actor.id;
  select array_agg(x.member_id) into v_nearby from (
    select r.member_id
      from league_ranking(v_l.id) r
     where r.member_id <> v_actor.id
     order by abs(r.pos - v_actor_pos), r.pos
     limit greatest(v_l.nearby_count, 1)
  ) x;
  if v_nearby is null or not (v_target.id = any(v_nearby)) then
    raise exception using errcode = 'P0001', message = 'err.db.not_nearby';
  end if;

  -- 7) 같은 상대 하루 제한(엿보기는 세지 않음)
  if v_code <> 'peek' then
    select count(*) into v_used_cnt
      from card_draws d
     where d.member_id = v_actor.id and d.draw_date = v_day
       and d.target_member_id = v_target.id
       and d.used_at is not null and d.card_code <> 'peek';
    if v_used_cnt >= v_l.same_target_limit then
      raise exception using errcode = 'P0001', message = 'err.db.same_target_limit';
    end if;
  end if;

  -- 8~9) 같은 효과 중복 금지 + 종목 잠금 대상 종목 선택
  if v_code = 'peek' then
    if exists (
      select 1 from card_draws d
       where d.member_id = v_actor.id and d.draw_date = v_day
         and d.target_member_id = v_target.id and d.card_code = 'peek'
         and d.used_at is not null and not d.blocked_by_shield
    ) then
      raise exception using errcode = 'P0001', message = 'err.db.effect_exists';
    end if;
  elsif v_code = 'stock_lock' then
    select array_agg(h.stock_id) into v_held from (
      select o.stock_id
        from orders o
       where o.member_id = v_target.id
       group by o.stock_id
      having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
    ) h;
    if v_held is null then
      raise exception using errcode = 'P0001', message = 'err.db.no_held_stock';
    end if;

    select exists (
      select 1 from card_draws d
       where d.member_id = v_actor.id and d.draw_date = v_day
         and d.target_member_id = v_target.id and d.card_code = 'peek'
         and d.used_at is not null and not d.blocked_by_shield
    ) into v_has_peek;
    if v_has_peek then
      -- 같은 날 엿본 상대면 쓰는 사람이 고른 종목(대상 보유 종목 안에서)
      if p_stock_id is null or not (p_stock_id = any(v_held)) then
        raise exception using errcode = 'P0001', message = 'err.db.bad_locked_stock';
      end if;
      v_stock := p_stock_id;
    else
      -- 엿보지 않았으면 서버가 보유 종목 중 무작위로 고른다
      select x.stock_id into v_stock
        from unnest(v_held) as x(stock_id)
       order by hash_fraction(v_draw.id::text || ':' || x.stock_id::text)
       limit 1;
    end if;

    if exists (
      select 1 from card_draws d
       where d.target_member_id = v_target.id and d.draw_date = v_day
         and d.card_code = 'stock_lock' and d.used_at is not null and not d.blocked_by_shield
         and d.target_stock_id = v_stock
    ) then
      raise exception using errcode = 'P0001', message = 'err.db.effect_exists';
    end if;
  else
    if exists (
      select 1 from card_draws d
       where d.target_member_id = v_target.id and d.draw_date = v_day
         and d.card_code = v_code and d.used_at is not null and not d.blocked_by_shield
    ) then
      raise exception using errcode = 'P0001', message = 'err.db.effect_exists';
    end if;
  end if;

  -- 방패 판정: 대상의 오늘 고른 방패 중 shield_consumed_at이 빈 것(가장 먼저 고른 것)을 소모
  select d.id into v_shield_id
    from card_draws d
   where d.member_id = v_target.id and d.draw_date = v_day
     and d.card_code = 'shield' and d.picked_at is not null and d.shield_consumed_at is null
   order by d.picked_at asc, d.slot asc
   limit 1
   for update;

  if v_shield_id is not null then
    update card_draws d set shield_consumed_at = now() where d.id = v_shield_id;
    update card_draws d
       set used_at = now(), target_member_id = v_target.id, blocked_by_shield = true
     where d.id = v_draw.id and d.used_at is null
     returning * into v_draw;
    if v_draw.id is null then
      raise exception using errcode = 'P0001', message = 'err.db.card_already_used';
    end if;
    insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
    values (v_l.id, v_draw.id, 'used', v_actor.id, v_target.id,
            jsonb_build_object('card_code', v_code));
    insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
    values (v_l.id, v_draw.id, 'blocked', v_actor.id, v_target.id,
            jsonb_build_object('card_code', v_code, 'shield_draw_id', v_shield_id));
    return v_draw;
  end if;

  -- 효과 적용
  update card_draws d
     set used_at = now(),
         target_member_id = v_target.id,
         target_stock_id = case when v_code = 'stock_lock' then v_stock else null end,
         blocked_by_shield = false
   where d.id = v_draw.id and d.used_at is null
   returning * into v_draw;
  if v_draw.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_already_used';
  end if;

  insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
  values (v_l.id, v_draw.id, 'used', v_actor.id, v_target.id,
          jsonb_strip_nulls(jsonb_build_object('card_code', v_code, 'target_stock_id', v_stock)));
  insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
  values (v_l.id, v_draw.id, 'applied', v_actor.id, v_target.id,
          jsonb_strip_nulls(jsonb_build_object('card_code', v_code, 'target_stock_id', v_stock)));
  return v_draw;
end $$;

-- FO가 부르는 카드 사용: 로그인한 본인의 고른 카드에만 사용할 수 있다
create or replace function use_card(
  p_draw_id uuid,
  p_target_member_id uuid default null,
  p_stock_id uuid default null
) returns card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_member uuid;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select lm.id into v_member
    from card_draws d
    join league_members lm on lm.id = d.member_id
   where d.id = p_draw_id and lm.user_id = v_uid;
  if v_member is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  return use_card_core(v_member, p_draw_id, p_target_member_id, p_stock_id);
end $$;

-- ----------------------------------------------------------------------------
-- 7.6 봇 참가자 (05 봇 참가자 명세, §17)
-- ----------------------------------------------------------------------------

-- 봇 합류: min(bot_count, 6 - 사람 수)만큼 성향 순서(무작위→추세→장기 보유)로 넣는다.
-- 리그 행 for update, bots_added_at이 비었을 때만. 시작 전이면 아무것도 하지 않는다.
create or replace function add_bots(p_league_id uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_people integer;
  v_n integer;
  v_added integer := 0;
  v_started boolean;
  v_bot record;
begin
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    return 0;
  end if;
  if not v_l.bot_fill then
    return 0;
  end if;
  if v_l.bots_added_at is not null then
    return 0;
  end if;
  if v_l.closed_at is not null then
    return 0;
  end if;

  if v_l.league_type = 'live' then
    v_started := (now() at time zone 'Asia/Seoul')::date >= v_l.start_date;
  else
    v_started := v_l.started_at is not null;
  end if;
  if not v_started then
    return 0;
  end if;

  select count(*) into v_people
    from league_members lm
    join users u on u.id = lm.user_id
   where lm.league_id = v_l.id and not u.is_bot;

  v_n := least(v_l.bot_count, greatest(6 - v_people, 0));

  if v_n > 0 then
    for v_bot in
      select b.id from (
        select u.id,
               row_number() over (partition by u.bot_strategy order by u.nickname, u.id) as w,
               case u.bot_strategy when 'random' then 1 when 'momentum' then 2 else 3 end as s_ord
          from users u
         where u.is_bot
           and not exists (
             select 1 from league_members m2 where m2.league_id = v_l.id and m2.user_id = u.id
           )
      ) b
      order by b.w, b.s_ord, b.id
      limit v_n
    loop
      insert into league_members (league_id, user_id, cash)
      values (v_l.id, v_bot.id, v_l.initial_cash)
      on conflict (league_id, user_id) do nothing;
      if found then
        v_added := v_added + 1;
      end if;
    end loop;
  end if;

  update leagues l set bots_added_at = now() where l.id = v_l.id;
  return v_added;
end $$;

-- D-106: 방장이 시작 전(scheduled) 방에 봇을 수동 추가한다(1회 호출당 p_count명, 기본 1명).
-- add_bots(시작 시 자동 합류, service_role 전용)와 같은 봇 선택 순서를 쓰되, 시작 전 방장 호출만 허용한다.
create or replace function add_my_bots(p_league_id uuid, p_count smallint default 1)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_l leagues;
  v_total integer;
  v_n integer;
  v_added integer := 0;
  v_bot record;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.owner_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'err.db.not_owner';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.league_closed';
  end if;
  if v_l.started_at is not null
     or (v_l.league_type = 'live' and v_today >= v_l.start_date) then
    raise exception using errcode = 'P0001', message = 'err.db.already_started';
  end if;

  select count(*) into v_total from league_members lm where lm.league_id = v_l.id;
  v_n := least(greatest(coalesce(p_count, 1), 0), greatest(6 - v_total, 0));
  if v_n > 0 then
    for v_bot in
      select b.id from (
        select u.id,
               row_number() over (partition by u.bot_strategy order by u.nickname, u.id) as w,
               case u.bot_strategy when 'random' then 1 when 'momentum' then 2 else 3 end as s_ord
          from users u
         where u.is_bot
           and not exists (
             select 1 from league_members m2 where m2.league_id = v_l.id and m2.user_id = u.id
           )
      ) b
      order by b.w, b.s_ord, b.id
      limit v_n
    loop
      insert into league_members (league_id, user_id, cash)
      values (v_l.id, v_bot.id, v_l.initial_cash)
      on conflict (league_id, user_id) do nothing;
      if found then
        v_added := v_added + 1;
      end if;
    end loop;
  end if;
  return v_added;
end $$;

-- 봇 카드: 오늘 card_day의 cards 행이 없을 때만, 봇마다 배분·고르기(cards_per_day)·사용.
-- 봇 난수는 (리그 id, 봇 member id, 카드 하루) 시드로 고정한다.
create or replace function bot_cards(p_league_id uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_day date;
  v_count integer := 0;
  v_bot record;
  v_draw record;
  v_pick smallint[];
  v_seed text;
  v_pos integer;
  v_prefer_above boolean;
  v_targets uuid[];
  v_t uuid;
  v_stock uuid;
  v_peeked uuid;
  v_i integer;
begin
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    return 0;
  end if;
  if not is_league_active(v_l.id) then
    return 0;
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    return 0;
  end if;

  insert into bot_runs (league_id, card_day, phase, run_by)
  values (v_l.id, v_day, 'cards', 'visit')
  on conflict (league_id, card_day, phase) do nothing;
  if not found then
    return 0;
  end if;

  for v_bot in
    select lm.id as member_id
      from league_members lm
      join users u on u.id = lm.user_id
     where lm.league_id = v_l.id and u.is_bot
     order by lm.joined_at, lm.id
  loop
    v_seed := v_l.id::text || ':' || v_bot.member_id::text || ':' || v_day::text;

    -- 배분(5장)
    if not exists (select 1 from card_draws d where d.member_id = v_bot.member_id and d.draw_date = v_day) then
      perform deal_cards_core(v_bot.member_id, v_l.id, v_day, v_seed);
    end if;

    -- 고르기(시드 고정)
    if not exists (
      select 1 from card_draws d
       where d.member_id = v_bot.member_id and d.draw_date = v_day and d.picked_at is not null
    ) then
      select array_agg(x.slot) into v_pick from (
        select gs.slot
          from generate_series(1, 5) as gs(slot)
         order by hash_fraction(v_seed || ':pick:' || gs.slot::text)
         limit v_l.cards_per_day
      ) x;
      update card_draws d
         set picked_at = now()
       where d.member_id = v_bot.member_id
         and d.draw_date = v_day
         and d.slot = any(v_pick)
         and d.picked_at is null;
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      select v_l.id, d.id, 'picked', v_bot.member_id, v_bot.member_id,
             jsonb_build_object('slot', d.slot, 'card_code', d.card_code)
        from card_draws d
       where d.member_id = v_bot.member_id and d.draw_date = v_day and d.slot = any(v_pick)
         and not exists (select 1 from card_events e where e.draw_id = d.id and e.kind = 'picked');
    end if;

    -- 사용: 엿보기 → 기타 → 종목 잠금(엿본 상대 우선) 순서로 고른 즉시 사용
    v_peeked := null;
    for v_draw in
      select d.id, d.card_code, d.slot
        from card_draws d
       where d.member_id = v_bot.member_id
         and d.draw_date = v_day
         and d.picked_at is not null
         and d.used_at is null
         and d.card_code <> 'shield'
       order by case d.card_code when 'peek' then 1 when 'stock_lock' then 3 else 2 end, d.slot
    loop
      select r.pos into v_pos from league_ranking(v_l.id) r where r.member_id = v_bot.member_id;
      v_prefer_above := hash_fraction(v_seed || ':mode:' || v_draw.id::text) < 0.6;

      select array_agg(x.member_id order by x.grp, x.ord) into v_targets
        from (
          select n.member_id,
                 case when v_prefer_above and n.pos = v_pos - 1 then 0 else 1 end as grp,
                 hash_fraction(v_seed || ':cand:' || v_draw.id::text || ':' || n.member_id::text) as ord
            from (
              select r.member_id, r.pos
                from league_ranking(v_l.id) r
               where r.member_id <> v_bot.member_id
               order by abs(r.pos - v_pos), r.pos
               limit greatest(v_l.nearby_count, 1)
            ) n
        ) x;

      if v_targets is not null then
        for v_i in 1 .. array_length(v_targets, 1) loop
          v_t := v_targets[v_i];
          v_stock := null;
          if v_draw.card_code = 'stock_lock' and v_peeked is not null and v_t = v_peeked then
            select o.stock_id into v_stock
              from orders o
             where o.member_id = v_t
             group by o.stock_id
            having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
             order by sum(case when o.side = 'buy' then o.quantity else -o.quantity end) desc, o.stock_id
             limit 1;
          end if;
          begin
            perform use_card_core(v_bot.member_id, v_draw.id, v_t, v_stock);
            if v_draw.card_code = 'peek' then
              v_peeked := v_t;
            end if;
            v_count := v_count + 1;
            exit;
          exception when others then
            if sqlerrm like 'err.db.%' then
              -- 이 후보가 제한에 걸리면 다음 후보로 넘어간다
              null;
            else
              raise;
            end if;
          end;
        end loop;
      end if;
    end loop;
  end loop;

  update bot_runs r
     set card_count = v_count
   where r.league_id = v_l.id and r.card_day = v_day and r.phase = 'cards';
  return v_count;
end $$;

-- 봇 매매: 그 card_day의 trades 행이 없을 때만, 봇마다 성향대로 주문(place_order_core).
-- 막힌 주문은 건너뛴다. 타임머신은 p_tm_seq를 넘겨 그 가상 날짜 종가로 체결한다.
create or replace function bot_trades(
  p_league_id uuid,
  p_card_day date,
  p_run_by text default 'cron'
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_count integer := 0;
  v_bot record;
  v_day_first date;
  v_tm_seq integer;
  v_seed text;
  v_mode numeric;
  v_cash bigint;
  v_price bigint;
  v_frac numeric;
  v_qty integer;
  v_stock uuid;
  v_try record;
  v_is_tm boolean;
begin
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    return 0;
  end if;
  if v_l.closed_at is not null then
    return 0;
  end if;
  if p_card_day is null then
    return 0;
  end if;

  v_is_tm := (v_l.league_type = 'time_machine');

  if not v_is_tm then
    if p_card_day < v_l.start_date or p_card_day > v_l.end_date then
      return 0;
    end if;
    v_day_first := v_l.start_date;
    v_tm_seq := null;
  else
    select d.seq into v_tm_seq from tm_days d
     where d.league_id = v_l.id and d.bas_dt = p_card_day;
    if v_tm_seq is null or v_tm_seq > v_l.tm_trading_days then
      return 0;
    end if;
    select d.bas_dt into v_day_first from tm_days d where d.league_id = v_l.id and d.seq = 1;
  end if;

  insert into bot_runs (league_id, card_day, phase, run_by)
  values (v_l.id, p_card_day, 'trades', case when p_run_by in ('visit', 'cron') then p_run_by else 'cron' end)
  on conflict (league_id, card_day, phase) do nothing;
  if not found then
    return 0;
  end if;

  for v_bot in
    select lm.id as member_id, lm.user_id, u.bot_strategy
      from league_members lm
      join users u on u.id = lm.user_id
     where lm.league_id = v_l.id and u.is_bot
     order by lm.id
  loop
    v_seed := v_l.id::text || ':' || v_bot.member_id::text || ':' || p_card_day::text;
    v_mode := hash_fraction(v_seed || ':trade');

    if v_bot.bot_strategy = 'random' then
      -- 무작위형: 50% 확률로, 무작위 종목 매수 또는 보유 종목 매도. 현금의 10~30%
      if v_mode < 0.5 then
        if hash_fraction(v_seed || ':side') < 0.5 and exists (
          select 1 from orders o where o.member_id = v_bot.member_id
           group by o.stock_id
          having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
        ) then
          select x.stock_id, x.qty into v_stock, v_qty from (
            select o.stock_id,
                   sum(case when o.side = 'buy' then o.quantity else -o.quantity end)::int as qty
              from orders o
             where o.member_id = v_bot.member_id
             group by o.stock_id
            having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
             order by hash_fraction(v_seed || ':sell:' || o.stock_id::text)
          ) x
          limit 1;
          if v_stock is not null and v_qty >= 1 then
            if try_order(v_bot.member_id, v_stock, 'sell', v_qty, v_tm_seq) then
              v_count := v_count + 1;
            end if;
          end if;
        else
          select x.stock_id into v_stock from (
            select s.id as stock_id
              from stocks s
             where s.theme_id = v_l.theme_id
               and not s.is_suspended
               and (not v_is_tm or (
                     not exists (select 1 from league_excluded_stocks e where e.league_id = v_l.id and e.stock_id = s.id)
                     and exists (select 1 from stock_prices sp where sp.stock_id = s.id and sp.bas_dt = p_card_day)
                   ))
             order by hash_fraction(v_seed || ':buy:' || s.id::text)
          ) x
          limit 1;
          if v_stock is not null then
            select lm.cash into v_cash from league_members lm where lm.id = v_bot.member_id;
            v_price := stock_day_price(v_stock, p_card_day, v_is_tm);
            if v_price is not null and v_price > 0 then
              v_frac := 0.1 + hash_fraction(v_seed || ':amt:' || v_stock::text) * 0.2;
              v_qty := floor(v_cash * v_frac / v_price)::int;
              if v_qty >= 1 then
                if try_order(v_bot.member_id, v_stock, 'buy', v_qty, v_tm_seq) then
                  v_count := v_count + 1;
                end if;
              end if;
            end if;
          end if;
        end if;
      end if;

    elsif v_bot.bot_strategy = 'momentum' then
      -- 추세형: 70% 확률. 전날 등락률 ≤ -3% 보유 종목 매도, 등락률 상위 2개 매수. 현금의 20~40%
      if v_mode < 0.7 then
        for v_try in
          select o.stock_id,
                 sum(case when o.side = 'buy' then o.quantity else -o.quantity end)::int as qty,
                 case when v_is_tm then coalesce(sp.change_rate, 0)
                      else round((s.price - s.prev_price)::numeric / nullif(s.prev_price, 0) * 100, 2) end as chg
            from orders o
            join stocks s on s.id = o.stock_id
            left join stock_prices sp
              on v_is_tm and sp.stock_id = s.id and sp.bas_dt = p_card_day
           where o.member_id = v_bot.member_id
           group by o.stock_id, s.price, s.prev_price, sp.change_rate
          having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
        loop
          if coalesce(v_try.chg, 0) <= -3 and v_try.qty >= 1 then
            if try_order(v_bot.member_id, v_try.stock_id, 'sell', v_try.qty, v_tm_seq) then
              v_count := v_count + 1;
            end if;
          end if;
        end loop;

        for v_try in
          select x.stock_id from (
            select s.id as stock_id,
                   case when v_is_tm then coalesce(sp.change_rate, -999)
                        else round((s.price - s.prev_price)::numeric / nullif(s.prev_price, 0) * 100, 2) end as chg
              from stocks s
              left join stock_prices sp
                on v_is_tm and sp.stock_id = s.id and sp.bas_dt = p_card_day
             where s.theme_id = v_l.theme_id
               and not s.is_suspended
               and (not v_is_tm or (
                     not exists (select 1 from league_excluded_stocks e where e.league_id = v_l.id and e.stock_id = s.id)
                     and sp.close_price is not null
                   ))
             order by chg desc, s.id
             limit 2
          ) x
        loop
          select lm.cash into v_cash from league_members lm where lm.id = v_bot.member_id;
          v_price := stock_day_price(v_try.stock_id, p_card_day, v_is_tm);
          if v_price is not null and v_price > 0 and v_cash > 0 then
            v_frac := 0.2 + hash_fraction(v_seed || ':amt:' || v_try.stock_id::text) * 0.2;
            v_qty := floor(v_cash * v_frac / v_price)::int;
            if v_qty >= 1 then
              if try_order(v_bot.member_id, v_try.stock_id, 'buy', v_qty, v_tm_seq) then
                v_count := v_count + 1;
              end if;
            end if;
          end if;
        end loop;
      end if;

    elsif v_bot.bot_strategy = 'hold' then
      -- 장기 보유형: 첫날 무작위 3개에 같은 금액(현금 90%), 이후 10% 확률로 10% 추가 매수
      if p_card_day = v_day_first then
        select lm.cash into v_cash from league_members lm where lm.id = v_bot.member_id;
        for v_try in
          select x.stock_id from (
            select s.id as stock_id
              from stocks s
             where s.theme_id = v_l.theme_id
               and not s.is_suspended
               and (not v_is_tm or (
                     not exists (select 1 from league_excluded_stocks e where e.league_id = v_l.id and e.stock_id = s.id)
                     and exists (select 1 from stock_prices sp where sp.stock_id = s.id and sp.bas_dt = p_card_day)
                   ))
             order by hash_fraction(v_seed || ':hold:' || s.id::text)
          ) x
          limit 3
        loop
          v_price := stock_day_price(v_try.stock_id, p_card_day, v_is_tm);
          if v_price is not null and v_price > 0 then
            v_qty := floor(v_cash * 0.9 / 3 / v_price)::int;
            if v_qty >= 1 then
              if try_order(v_bot.member_id, v_try.stock_id, 'buy', v_qty, v_tm_seq) then
                v_count := v_count + 1;
              end if;
            end if;
          end if;
        end loop;
      elsif v_mode < 0.1 then
        select x.stock_id into v_stock from (
          select s.id as stock_id
            from stocks s
           where s.theme_id = v_l.theme_id
             and not s.is_suspended
             and (not v_is_tm or (
                   not exists (select 1 from league_excluded_stocks e where e.league_id = v_l.id and e.stock_id = s.id)
                   and exists (select 1 from stock_prices sp where sp.stock_id = s.id and sp.bas_dt = p_card_day)
                 ))
           order by hash_fraction(v_seed || ':hold2:' || s.id::text)
        ) x
        limit 1;
        if v_stock is not null then
          select lm.cash into v_cash from league_members lm where lm.id = v_bot.member_id;
          v_price := stock_day_price(v_stock, p_card_day, v_is_tm);
          if v_price is not null and v_price > 0 then
            v_qty := floor(v_cash * 0.1 / v_price)::int;
            if v_qty >= 1 then
              if try_order(v_bot.member_id, v_stock, 'buy', v_qty, v_tm_seq) then
                v_count := v_count + 1;
              end if;
            end if;
          end if;
        end if;
      end if;
    end if;
  end loop;

  update bot_runs r
     set order_count = v_count
   where r.league_id = v_l.id and r.card_day = p_card_day and r.phase = 'trades';
  return v_count;
end $$;

-- ----------------------------------------------------------------------------
-- 7.7 운영(BO) 서버 함수 · 정리 (service_role 전용, §15·§16)
-- ----------------------------------------------------------------------------

create or replace function admin_force_close(
  p_league_id uuid,
  p_reason text,
  p_actor text default 'admin'
) returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_actor text := coalesce(nullif(btrim(coalesce(p_actor, '')), ''), 'admin');
begin
  if p_reason is null or btrim(p_reason) = '' then
    raise exception using errcode = 'P0001', message = 'err.db.reason_required';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.already_closed';
  end if;

  update league_members lm
     set final_return = r.return_pct
    from league_member_returns(v_l.id) r
   where lm.id = r.member_id and lm.league_id = v_l.id;

  update leagues l
     set closed_at = now(), closed_reason = 'admin'
   where l.id = v_l.id
   returning * into v_l;

  insert into admin_actions (action, target_type, target_id, reason, detail, actor)
  values ('force_close', 'league', v_l.id, btrim(p_reason),
          jsonb_build_object('league_name', v_l.name), v_actor);
  return v_l;
end $$;

create or replace function admin_delete_league(
  p_league_id uuid,
  p_reason text,
  p_actor text default 'admin'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_actor text := coalesce(nullif(btrim(coalesce(p_actor, '')), ''), 'admin');
begin
  if p_reason is null or btrim(p_reason) = '' then
    raise exception using errcode = 'P0001', message = 'err.db.reason_required';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.closed_at is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_closed';
  end if;

  insert into admin_actions (action, target_type, target_id, reason, detail, actor)
  values ('delete_league', 'league', v_l.id, btrim(p_reason),
          jsonb_build_object('league_name', v_l.name), v_actor);

  -- cascade 순서대로 삭제: card_events → card_draws → orders → league_members → tm_days·league_excluded_stocks → bot_runs → leagues
  delete from card_events ce where ce.league_id = v_l.id;
  delete from card_draws cd where cd.member_id in (select lm.id from league_members lm where lm.league_id = v_l.id);
  delete from orders o where o.member_id in (select lm.id from league_members lm where lm.league_id = v_l.id);
  delete from league_members lm where lm.league_id = v_l.id;
  delete from tm_days td where td.league_id = v_l.id;
  delete from league_excluded_stocks le where le.league_id = v_l.id;
  delete from bot_runs br where br.league_id = v_l.id;
  delete from leagues l where l.id = v_l.id;

  -- 리그를 지워도 기록은 남기고 target_id만 비운다
  update admin_actions aa
     set target_id = null
   where aa.target_type = 'league' and aa.target_id = v_l.id;

  return jsonb_build_object('deleted', true, 'league_id', v_l.id);
end $$;

create or replace function admin_set_league_creation(
  p_allow boolean,
  p_actor text default 'admin'
) returns app_settings
language plpgsql security definer set search_path = public as $$
declare
  v_row app_settings;
  v_actor text := coalesce(nullif(btrim(coalesce(p_actor, '')), ''), 'admin');
begin
  update app_settings s
     set allow_league_creation = coalesce(p_allow, false), updated_at = now()
   where s.id = 1
   returning * into v_row;
  if v_row.id is null then
    insert into app_settings (id, allow_league_creation)
    values (1, coalesce(p_allow, false))
    returning * into v_row;
  end if;
  insert into admin_actions (action, target_type, target_id, reason, detail, actor)
  values ('toggle_league_creation', 'system', null, null,
          jsonb_build_object('allow_league_creation', v_row.allow_league_creation), v_actor);
  return v_row;
end $$;

create or replace function admin_set_suspend(
  p_stock_id uuid,
  p_suspended boolean,
  p_actor text default 'admin',
  p_reason text default null
) returns stocks
language plpgsql security definer set search_path = public as $$
declare
  v_s stocks;
  v_actor text := coalesce(nullif(btrim(coalesce(p_actor, '')), ''), 'admin');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  update stocks s
     set is_suspended = coalesce(p_suspended, false),
         suspended_reason = case when coalesce(p_suspended, false) then v_reason else null end,
         updated_at = now()
   where s.id = p_stock_id
   returning * into v_s;
  if v_s.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.stock_not_found';
  end if;
  insert into admin_actions (action, target_type, target_id, reason, detail, actor)
  values (case when v_s.is_suspended then 'suspend' else 'unsuspend' end,
          'stock', v_s.id, v_reason,
          jsonb_build_object('stock_code', v_s.code, 'stock_name', v_s.name), v_actor);
  return v_s;
end $$;

create or replace function admin_save_card_probabilities(
  p_items jsonb,
  p_actor text default 'admin'
) returns setof card_types
language plpgsql security definer set search_path = public as $$
declare
  v_actor text := coalesce(nullif(btrim(coalesce(p_actor, '')), ''), 'admin');
  v_item jsonb;
  v_code text;
  v_enabled boolean;
  v_prob numeric;
  v_sum numeric := 0;
  v_codes text[] := '{}';
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
    end if;
    v_code := v_item->>'code';
    if v_code is null or v_code not in ('order_block', 'stock_lock', 'cash_freeze', 'fee_bomb', 'shield', 'peek') then
      raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
    end if;
    if v_code = any(v_codes) then
      raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
    end if;
    v_codes := array_append(v_codes, v_code);

    if (v_item->'is_enabled') is null or jsonb_typeof(v_item->'is_enabled') <> 'boolean' then
      raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
    end if;
    v_enabled := (v_item->>'is_enabled')::boolean;

    if (v_item->'probability') is null or jsonb_typeof(v_item->'probability') <> 'number' then
      raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
    end if;
    v_prob := (v_item->>'probability')::numeric;
    if v_prob < 0 or v_prob > 100 then
      raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
    end if;
    if v_enabled then
      v_sum := v_sum + v_prob;
    end if;
  end loop;

  if coalesce(array_length(v_codes, 1), 0) <> 6 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_card_probabilities';
  end if;
  if v_sum <> 100 then
    raise exception using errcode = 'P0001', message = 'err.db.card_probability_sum';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    update card_types ct
       set is_enabled = (v_item->>'is_enabled')::boolean,
           probability = round((v_item->>'probability')::numeric, 2),
           updated_at = now()
     where ct.code = v_item->>'code';
  end loop;

  insert into admin_actions (action, target_type, target_id, reason, detail, actor)
  values ('card_probability', 'system', null, null,
          jsonb_build_object('items', p_items), v_actor);

  return query select * from card_types ct order by ct.code;
end $$;

create or replace function admin_dashboard(p_range text default 'all')
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_range text := coalesce(p_range, 'all');
  v_since timestamptz;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_price jsonb;
  v_participants jsonb;
  v_leagues jsonb;
  v_cards jsonb;
  v_cleanup jsonb;
  v_accounts jsonb;
  v_bots jsonb;
begin
  if v_range not in ('today', '7d', 'all') then
    raise exception using errcode = 'P0001', message = 'err.db.bad_range';
  end if;
  v_since := case v_range
    when 'today' then (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')
    when '7d' then now() - interval '7 days'
    else timestamptz '1970-01-01 00:00:00+00'
  end;

  -- 1) 시세 수집
  select jsonb_build_object(
    'last_success', (select to_jsonb(x) from (
        select p.id, p.run_at, p.bas_dt, p.status, p.row_count, p.message
          from price_sync_logs p where p.status = 'success' order by p.run_at desc limit 1
      ) x),
    'recent', coalesce((select jsonb_agg(to_jsonb(y) order by y.run_at desc) from (
        select p.id, p.run_at, p.bas_dt, p.status, p.row_count, p.message
          from price_sync_logs p order by p.run_at desc limit 10
      ) y), '[]'::jsonb)
  ) into v_price;

  -- 2) 참가·주문(봇 제외, 현재 남은 리그 기준)
  select jsonb_build_object(
    'leagues', (select count(*) from leagues),
    'people', (select count(distinct lm.user_id)
                 from league_members lm join users u on u.id = lm.user_id
                where not u.is_bot),
    'orders', (select count(*)
                 from orders o
                 join league_members lm on lm.id = o.member_id
                 join users u on u.id = lm.user_id
                where not u.is_bot and o.created_at >= v_since)
  ) into v_participants;

  -- 3) 리그 현황(현재 남은 방만)
  select jsonb_build_object(
    'scheduled', (select count(*) from leagues l
                   where l.closed_at is null
                     and ((l.league_type = 'live' and v_today < l.start_date)
                       or (l.league_type = 'time_machine' and l.started_at is null))),
    'active', (select count(*) from leagues l where is_league_active(l.id)),
    'closed', (select count(*) from leagues l
                where l.closed_at is not null
                   or (l.league_type = 'live' and v_today > l.end_date)
                   or (l.league_type = 'time_machine' and l.started_at is not null and l.closed_at is null
                       and floor(extract(epoch from now() - l.started_at) / (l.tm_day_minutes * 60))::int + 1 > l.tm_trading_days)),
    'live', (select count(*) from leagues l where l.league_type = 'live'),
    'time_machine', (select count(*) from leagues l where l.league_type = 'time_machine'),
    'by_theme', coalesce((
      select jsonb_agg(jsonb_build_object('theme', t.name, 'leagues', c.cnt) order by t.sort_order)
        from (select l.theme_id, count(*) as cnt from leagues l group by l.theme_id) c
        join themes t on t.id = c.theme_id
    ), '[]'::jsonb)
  ) into v_leagues;

  -- 4) 카드(현재 남은 리그의 card_draws)
  select jsonb_build_object(
    'drawn', (select count(*) from card_draws),
    'used', (select count(*) from card_draws d where d.used_at is not null and not d.blocked_by_shield),
    'blocked', (select count(*) from card_draws d where d.used_at is not null and d.blocked_by_shield),
    'by_card', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', x.card_code, 'drawn', x.drawn, 'used', x.used, 'blocked', x.blocked) order by x.card_code)
        from (
          select d.card_code,
                 count(*) as drawn,
                 count(*) filter (where d.used_at is not null and not d.blocked_by_shield) as used,
                 count(*) filter (where d.used_at is not null and d.blocked_by_shield) as blocked
            from card_draws d group by d.card_code
        ) x
    ), '[]'::jsonb),
    'blocked_ratio', (
      select case when count(*) = 0 then null
                  else round(count(*) filter (where d.blocked_by_shield)::numeric / count(*), 4) end
        from card_draws d where d.used_at is not null and d.target_member_id is not null
    )
  ) into v_cards;

  -- 5) 데이터 정리
  select jsonb_build_object(
    'due_within_7_days', (select count(*) from leagues l where league_purge_date(l) between v_today and v_today + 7),
    'nearest_purge_date', (select min(league_purge_date(l)) from leagues l),
    'last_purge', (select to_jsonb(x) from (
        select p.id, p.ran_at, p.leagues_deleted, p.users_deleted, p.message
          from purge_logs p order by p.ran_at desc limit 1
      ) x),
    'db_size_bytes', pg_database_size(current_database()),
    'db_limit_bytes', 524288000
  ) into v_cleanup;

  -- 6) 계정
  select jsonb_build_object(
    'people', (select count(*) from users u where not u.is_bot),
    'devices', (select count(*) from user_devices),
    'recovery_attempts', (select count(*) from recovery_attempts ra where ra.created_at >= v_since),
    'recovery_failures', (select count(*) from recovery_attempts ra where not ra.succeeded and ra.created_at >= v_since),
    'daily_metrics', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.metric_date desc)
        from (select dm.* from daily_metrics dm order by dm.metric_date desc limit 14) m
    ), '[]'::jsonb)
  ) into v_accounts;

  -- 7) 봇 운영
  select jsonb_build_object(
    'in_active_leagues', (select count(*)
                            from league_members lm join users u on u.id = lm.user_id
                           where u.is_bot and is_league_active(lm.league_id)),
    'runs_yesterday', (select count(*) from bot_runs r
                        where r.card_day = v_today - 1 and r.phase = 'trades' and r.run_by = 'cron'),
    'avg_return_by_strategy', coalesce((
      select jsonb_agg(jsonb_build_object('strategy', u.bot_strategy, 'avg_return', r.avg_ret))
        from (
          select lm.user_id, round(avg(mr.return_pct), 2) as avg_ret
            from league_members lm
            join users u2 on u2.id = lm.user_id and u2.is_bot
            join lateral league_member_returns(lm.league_id) mr on mr.member_id = lm.id
           group by lm.user_id
        ) r
        join users u on u.id = r.user_id
    ), '[]'::jsonb)
  ) into v_bots;

  return jsonb_build_object(
    'range', v_range,
    'generated_at', now(),
    'price_sync', v_price,
    'participants', v_participants,
    'leagues', v_leagues,
    'cards', v_cards,
    'cleanup', v_cleanup,
    'accounts', v_accounts,
    'bots', v_bots
  );
end $$;

-- 정리(purge_expired): 마감 후 30일 / 미시작 방 7일 / 빈 계정 7일 / 복구 시도 90일.
-- service_role만 호출. 삭제한 auth_id 목록을 돌려준다(D-071, §15).
create or replace function purge_expired(p_limit integer default 50)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_league_ids uuid[];
  v_leagues_deleted integer := 0;
  v_users_deleted integer := 0;
  v_user_ids uuid[];
  v_auth_ids uuid[];
  v_lid uuid;
begin
  select array_agg(x.id) into v_league_ids from (
    select l.id
      from leagues l
     where league_purge_date(l) < v_today
     order by l.created_at
     limit greatest(coalesce(p_limit, 50), 0)
  ) x;

  if v_league_ids is not null then
    foreach v_lid in array v_league_ids loop
      delete from card_events ce where ce.league_id = v_lid;
      delete from card_draws cd where cd.member_id in (select lm.id from league_members lm where lm.league_id = v_lid);
      delete from orders o where o.member_id in (select lm.id from league_members lm where lm.league_id = v_lid);
      delete from league_members lm where lm.league_id = v_lid;
      delete from tm_days td where td.league_id = v_lid;
      delete from league_excluded_stocks le where le.league_id = v_lid;
      delete from bot_runs br where br.league_id = v_lid;
      delete from leagues l where l.id = v_lid;
      update admin_actions aa set target_id = null
       where aa.target_type = 'league' and aa.target_id = v_lid;
      v_leagues_deleted := v_leagues_deleted + 1;
    end loop;
  end if;

  -- 빈 계정: 봇 제외, 어떤 리그에도 없고 마지막 기기 접속이 7일 지난 사용자
  select array_agg(u.id) into v_user_ids
    from users u
   where not u.is_bot
     and not exists (select 1 from league_members lm where lm.user_id = u.id)
     and coalesce((select max(d.last_seen_at) from user_devices d where d.user_id = u.id), u.created_at)
         < now() - interval '7 days';

  if v_user_ids is not null then
    select array_agg(distinct q.a) into v_auth_ids
      from (
        select d.auth_id as a from user_devices d where d.user_id = any(v_user_ids)
        union
        select u.auth_id as a from users u where u.id = any(v_user_ids) and u.auth_id is not null
      ) q;
    delete from user_devices d where d.user_id = any(v_user_ids);
    delete from users u where u.id = any(v_user_ids);
    v_users_deleted := coalesce(array_length(v_user_ids, 1), 0);
  end if;

  -- 복구 코드 입력 기록 90일 보관
  delete from recovery_attempts ra where ra.created_at < now() - interval '90 days';

  insert into purge_logs (leagues_deleted, users_deleted, message)
  values (v_leagues_deleted, v_users_deleted,
          format('leagues=%s users=%s', v_leagues_deleted, v_users_deleted));

  return jsonb_build_object(
    'leagues_deleted', v_leagues_deleted,
    'users_deleted', v_users_deleted,
    'auth_ids', coalesce(to_jsonb(v_auth_ids), '[]'::jsonb)
  );
end $$;

-- ============================================================================
-- 8. 함수 실행 권한 (기본 PUBLIC 실행 회수 후 역할별로만 허용)
-- ============================================================================

-- 8.1 RLS 도우미: 정책 평가에 필요하므로 anon/authenticated/service_role 허용
revoke all on function current_user_id() from public;
grant execute on function current_user_id() to anon, authenticated, service_role;
revoke all on function visible_league_ids() from public;
grant execute on function visible_league_ids() to anon, authenticated, service_role;
revoke all on function my_member_ids() from public;
grant execute on function my_member_ids() to anon, authenticated, service_role;

-- 8.2 FO 사용자 RPC: authenticated(및 service_role)만
revoke all on function create_profile(text) from public, anon;
grant execute on function create_profile(text) to authenticated, service_role;

revoke all on function link_device(text, text) from public, anon;
grant execute on function link_device(text, text) to authenticated, service_role;

revoke all on function reissue_recovery_code() from public, anon;
grant execute on function reissue_recovery_code() to authenticated, service_role;

revoke all on function touch_device() from public, anon;
grant execute on function touch_device() to authenticated, service_role;

revoke all on function set_my_avatar(text) from public, anon;
grant execute on function set_my_avatar(text) to authenticated, service_role;

revoke all on function create_league(text, uuid, bigint, date, date, text, smallint, smallint, smallint, boolean, smallint, date, smallint, smallint) from public, anon;
grant execute on function create_league(text, uuid, bigint, date, date, text, smallint, smallint, smallint, boolean, smallint, date, smallint, smallint) to authenticated, service_role;

revoke all on function update_league(uuid, text, bigint, date, date, date, smallint) from public, anon;
grant execute on function update_league(uuid, text, bigint, date, date, date, smallint) to authenticated, service_role;

revoke all on function edit_league(uuid, text, bigint, date, date, date, smallint) from public, anon;
grant execute on function edit_league(uuid, text, bigint, date, date, date, smallint) to authenticated, service_role;

revoke all on function join_league(text) from public, anon;
grant execute on function join_league(text) to authenticated, service_role;

revoke all on function close_league(uuid) from public, anon;
grant execute on function close_league(uuid) to authenticated, service_role;

revoke all on function delete_my_league(uuid) from public, anon;
grant execute on function delete_my_league(uuid) to authenticated, service_role;

revoke all on function start_tm_league(uuid) from public, anon;
grant execute on function start_tm_league(uuid) to authenticated, service_role;

revoke all on function start_league(uuid) from public, anon;
grant execute on function start_league(uuid) to authenticated, service_role;

revoke all on function current_tm_day_raw(uuid) from public, anon;
grant execute on function current_tm_day_raw(uuid) to authenticated, service_role;

revoke all on function advance_tm(uuid) from public, anon;
grant execute on function advance_tm(uuid) to authenticated, service_role;

revoke all on function place_order(uuid, uuid, text, integer) from public, anon;
grant execute on function place_order(uuid, uuid, text, integer) to authenticated, service_role;

revoke all on function draw_cards(uuid) from public, anon;
grant execute on function draw_cards(uuid) to authenticated, service_role;

revoke all on function pick_cards(uuid, smallint[]) from public, anon;
grant execute on function pick_cards(uuid, smallint[]) to authenticated, service_role;

revoke all on function use_card(uuid, uuid, uuid) from public, anon;
grant execute on function use_card(uuid, uuid, uuid) to authenticated, service_role;

-- 8.3 내부·서버(service_role) 전용: public·anon·authenticated 회수
revoke all on function generate_code(integer, text) from public, anon, authenticated;
grant execute on function generate_code(integer, text) to service_role;

revoke all on function hash_fraction(text) from public, anon, authenticated;
grant execute on function hash_fraction(text) to service_role;

revoke all on function is_league_active(uuid) from public, anon, authenticated;
grant execute on function is_league_active(uuid) to service_role;

revoke all on function league_card_day(uuid) from public, anon, authenticated;
grant execute on function league_card_day(uuid) to service_role;

revoke all on function active_league_count(uuid) from public, anon, authenticated;
grant execute on function active_league_count(uuid) to service_role;

revoke all on function league_purge_date(leagues) from public, anon, authenticated;
grant execute on function league_purge_date(leagues) to service_role;

revoke all on function stock_day_price(uuid, date, boolean) from public, anon, authenticated;
grant execute on function stock_day_price(uuid, date, boolean) to service_role;

revoke all on function league_member_returns(uuid) from public, anon, authenticated;
grant execute on function league_member_returns(uuid) to service_role;

revoke all on function league_ranking(uuid) from public, anon, authenticated;
grant execute on function league_ranking(uuid) to service_role;

revoke all on function place_order_core(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function place_order_core(uuid, uuid, text, integer, integer) to service_role;

revoke all on function try_order(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function try_order(uuid, uuid, text, integer, integer) to service_role;

revoke all on function deal_cards_core(uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function deal_cards_core(uuid, uuid, date, text) to service_role;

revoke all on function use_card_core(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function use_card_core(uuid, uuid, uuid, uuid) to service_role;

revoke all on function add_bots(uuid) from public, anon, authenticated;
grant execute on function add_bots(uuid) to service_role;

-- D-113: 방장이 시작 전 대기 방에서 봇 한 명을 뺀다. 봇이 아니거나 그 리그 참가자가 아니면 err.db.not_bot.
create or replace function remove_my_bot(p_league_id uuid, p_bot_user_id uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_l leagues;
  v_member_id uuid;
  v_is_bot boolean;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.owner_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'err.db.not_owner';
  end if;
  if v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.league_closed';
  end if;
  if v_l.started_at is not null
     or (v_l.league_type = 'live' and v_today >= v_l.start_date) then
    raise exception using errcode = 'P0001', message = 'err.db.already_started';
  end if;

  select lm.id, u.is_bot into v_member_id, v_is_bot
    from league_members lm
    join users u on u.id = lm.user_id
   where lm.league_id = v_l.id
     and lm.user_id = p_bot_user_id;
  if v_member_id is null or coalesce(v_is_bot, false) is not true then
    raise exception using errcode = 'P0001', message = 'err.db.not_bot';
  end if;

  delete from league_members lm where lm.id = v_member_id;
  return 1;
end $$;

revoke all on function add_my_bots(uuid, smallint) from public, anon;
grant execute on function add_my_bots(uuid, smallint) to authenticated, service_role;

revoke all on function remove_my_bot(uuid, uuid) from public, anon;
grant execute on function remove_my_bot(uuid, uuid) to authenticated, service_role;


revoke all on function bot_cards(uuid) from public, anon, authenticated;
grant execute on function bot_cards(uuid) to service_role;

revoke all on function bot_trades(uuid, date, text) from public, anon, authenticated;
grant execute on function bot_trades(uuid, date, text) to service_role;

revoke all on function admin_force_close(uuid, text, text) from public, anon, authenticated;
grant execute on function admin_force_close(uuid, text, text) to service_role;

revoke all on function admin_delete_league(uuid, text, text) from public, anon, authenticated;
grant execute on function admin_delete_league(uuid, text, text) to service_role;

revoke all on function admin_set_league_creation(boolean, text) from public, anon, authenticated;
grant execute on function admin_set_league_creation(boolean, text) to service_role;

revoke all on function admin_set_suspend(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function admin_set_suspend(uuid, boolean, text, text) to service_role;

revoke all on function admin_save_card_probabilities(jsonb, text) from public, anon, authenticated;
grant execute on function admin_save_card_probabilities(jsonb, text) to service_role;

revoke all on function admin_dashboard(text) from public, anon, authenticated;
grant execute on function admin_dashboard(text) to service_role;

revoke all on function purge_expired(integer) from public, anon, authenticated;
grant execute on function purge_expired(integer) to service_role;

commit;

-- ============================================================================
-- 8. D-108~D-110 추가분 (2026-12-30 구현·배포)
--    아래 정의가 위쪽의 같은 이름 함수 정의를 덮어쓴다(파일을 위에서 아래로 실행).
--      D-108 카드 턴제 마감·일괄 정산 + 타임머신 Ready (tm_ready · card_settlements · settle_cards 등)
--      D-109 지정 날짜 배치 중복 스킵(price_sync_logs.status) · 현재가 동기화(apply_daily_stock_prices)
--      D-110 기간 만료 리그 자동 마감(close_expired_leagues)
-- ============================================================================

-- ---- D-109: price_sync_logs.status 에 skipped_duplicate 추가 ----
-- ============================================================================
-- D-109 (2026-12-30): 지정 기준일 수동 배치 + 중복 날짜 스킵
-- price_sync_logs.status 에 'skipped_duplicate'를 더한다(이미 적재된 기준일을 다시 돌릴 때 기록).
-- 기존 행·컬럼·RLS는 그대로다. 재실행 안전.
-- ============================================================================

alter table price_sync_logs drop constraint if exists price_sync_logs_status_check;
alter table price_sync_logs
  add constraint price_sync_logs_status_check
  check (status in ('success', 'no_new_data', 'error', 'skipped_duplicate'));

-- ---- D-109: 현재가·기준일 동기화 ----
-- ============================================================================
-- D-109 보완: 시세 적재 뒤 stocks(현재가·기준일)를 SQL 한 번으로 갱신한다.
-- 기존 코드는 stocks upsert에 name·market·theme_id 같은 NOT NULL 컬럼을 빼고 보내
-- "null value in column name violates not-null constraint"로 실패했다(2026-12-30 실서버 확인).
-- 이 함수는 stock_prices의 그 기준일 종가로만 현재가를 옮기고, 더 최신 기준일이 있으면 건드리지 않는다.
-- 재실행 안전(멱등).
-- ============================================================================

create or replace function apply_daily_stock_prices(p_bas_dt date)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer := 0;
begin
  if p_bas_dt is null then
    return 0;
  end if;

  update stocks s
     set prev_price = s.price,
         price = p.close_price,
         base_date = p_bas_dt,
         updated_at = now()
    from stock_prices p
   where s.id = p.stock_id
     and p.bas_dt = p_bas_dt
     and (s.base_date is null or s.base_date < p_bas_dt)
     and p.close_price > 0;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function apply_daily_stock_prices(date) from public, anon, authenticated;
grant execute on function apply_daily_stock_prices(date) to service_role;

-- ---- D-108~D-110 본문 ----
-- ============================================================================
-- D-108 (2026-12-30): 공격 카드 턴제 마감 · 일괄 정산 + 타임머신 Ready
--
-- 확정(하연 님, 2026-12-30 08:31 KST)
--  - 방패·엿보기: 기존대로 즉시 처리.
--  - 공격 카드(order_block·stock_lock·cash_freeze·fee_bomb): 사용 시점에는 '예약'만 하고
--    마감 뒤 일괄 정산에서 효과를 적용한다.
--  - 일반 리그: 카드 하루 16:00 KST 시작 → 익일 15:00 KST 선택·사용 마감 → 16:00 KST 정산.
--  - 타임머신: 가상 하루의 1/3 선택·사용, 2/3 효과 적용·매매.
--    (1분 20초/40초, 3분 1분/2분, 5분 1분40초/3분20초, 10분 3분20초/6분40초)
--  - 타임머신 Ready: 봇을 뺀 사람 참가자가 모두 매매까지 마치면 다음 가상일로 넘어간다.
--
-- 새 테이블 2개(tm_ready, card_settlements)와 함수 교체만 한다. 재실행 안전.
-- ============================================================================


-- 1) 타임머신 가상 하루의 '준비 완료' 기록(사람 참가자별 1행)
create table if not exists tm_ready (
  league_id uuid not null references leagues(id) on delete cascade,
  seq smallint not null,
  member_id uuid not null references league_members(id) on delete cascade,
  member_ready_at timestamptz,
  primary key (league_id, seq, member_id)
);

-- 2) 카드 하루 일괄 정산 기록(리그·카드 하루당 1행)
create table if not exists card_settlements (
  league_id uuid not null references leagues(id) on delete cascade,
  card_day date not null,
  settled_at timestamptz not null default now(),
  used_count integer not null default 0,
  applied_count integer not null default 0,
  blocked_count integer not null default 0,
  void_count integer not null default 0,
  message text,
  primary key (league_id, card_day)
);

alter table tm_ready enable row level security;
alter table card_settlements enable row level security;
revoke all on table tm_ready, card_settlements from anon, authenticated;
grant all on table tm_ready, card_settlements to service_role;

-- 3) 선택·사용 마감 시각(그 시각이 지나면 예약·사용 불가)
create or replace function card_use_deadline(p_league_id uuid)
returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare
  v_l leagues;
  v_day date;
  v_seq integer;
begin
  select * into v_l from leagues where id = p_league_id;
  if v_l.id is null then
    return null;
  end if;
  if v_l.league_type = 'time_machine' then
    if v_l.started_at is null then
      return null;
    end if;
    v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;
    -- 가상 하루 길이의 1/3 지점
    return v_l.started_at
         + make_interval(mins => (v_seq - 1) * v_l.tm_day_minutes)
         + make_interval(secs => (v_l.tm_day_minutes * 60) / 3);
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    return null;
  end if;
  -- 카드 하루 D는 D+1 15:00 KST에 선택·사용이 마감된다(16:00 정산 전 1시간 여유)
  return ((v_day + 1)::timestamp + interval '15 hours') at time zone 'Asia/Seoul';
end $$;

-- 4) 공격 카드 '예약': 기존 검증을 그대로 하고 효과는 정산으로 미룬다.
--    방패·엿보기는 use_card_core로 위임해 즉시 처리한다.
create or replace function use_card_pending(
  p_actor_member_id uuid,
  p_draw_id uuid,
  p_target_member_id uuid,
  p_stock_id uuid
) returns card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_actor league_members;
  v_l leagues;
  v_draw card_draws;
  v_target league_members;
  v_day date;
  v_code text;
  v_actor_pos integer;
  v_nearby uuid[];
  v_used_cnt integer;
  v_has_peek boolean;
  v_held uuid[];
  v_stock uuid;
begin
  select * into v_actor from league_members lm where lm.id = p_actor_member_id;
  if v_actor.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_draw from card_draws d where d.id = p_draw_id;
  if v_draw.id is null or v_draw.member_id <> v_actor.id then
    raise exception using errcode = 'P0001', message = 'err.db.card_not_found';
  end if;

  -- 방패·엿보기는 기존대로 즉시 처리
  if v_draw.card_code in ('shield', 'peek') then
    return use_card_core(v_actor.id, p_draw_id, p_target_member_id, p_stock_id);
  end if;

  select * into v_l from leagues l where l.id = v_actor.league_id;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  if not is_league_active(v_l.id) then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  -- D-108: 선택·사용 마감 뒤에는 예약할 수 없다
  if now() > coalesce(card_use_deadline(v_l.id), now()) then
    raise exception using errcode = 'P0001', message = 'err.db.card_closed';
  end if;

  select * into v_draw from card_draws d where d.id = p_draw_id for update;
  if v_draw.id is null or v_draw.member_id <> v_actor.id then
    raise exception using errcode = 'P0001', message = 'err.db.card_not_found';
  end if;
  if v_draw.picked_at is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_not_picked';
  end if;
  if v_draw.used_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.card_already_used';
  end if;
  if v_draw.draw_date <> v_day then
    raise exception using errcode = 'P0001', message = 'err.db.card_expired';
  end if;
  v_code := v_draw.card_code;

  -- 대상 확인 + 대상 참가 행 잠금
  if p_target_member_id is null then
    raise exception using errcode = 'P0001', message = 'err.db.target_required';
  end if;
  if p_target_member_id = v_actor.id then
    raise exception using errcode = 'P0001', message = 'err.db.self_target';
  end if;
  select * into v_target from league_members lm
   where lm.id = p_target_member_id and lm.league_id = v_l.id
   for update;
  if v_target.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.bad_target';
  end if;

  -- 근처 인원(현재 랭킹으로 다시 계산)
  select r.pos into v_actor_pos from league_ranking(v_l.id) r where r.member_id = v_actor.id;
  select array_agg(x.member_id) into v_nearby from (
    select r.member_id
      from league_ranking(v_l.id) r
     where r.member_id <> v_actor.id
     order by abs(r.pos - v_actor_pos), r.pos
     limit greatest(v_l.nearby_count, 1)
  ) x;
  if v_nearby is null or not (v_target.id = any(v_nearby)) then
    raise exception using errcode = 'P0001', message = 'err.db.not_nearby';
  end if;

  -- 같은 상대 하루 제한(예약 포함, 엿보기 제외)
  select count(*) into v_used_cnt
    from card_draws d
   where d.member_id = v_actor.id and d.draw_date = v_day
     and d.target_member_id = v_target.id
     and d.used_at is not null and d.card_code <> 'peek';
  if v_used_cnt >= v_l.same_target_limit then
    raise exception using errcode = 'P0001', message = 'err.db.same_target_limit';
  end if;

  -- 같은 효과 중복 금지 + 종목 잠금 대상 종목 선택
  if v_code = 'stock_lock' then
    select array_agg(h.stock_id) into v_held from (
      select o.stock_id
        from orders o
       where o.member_id = v_target.id
       group by o.stock_id
      having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
    ) h;
    if v_held is null then
      raise exception using errcode = 'P0001', message = 'err.db.no_held_stock';
    end if;

    select exists (
      select 1 from card_draws d
       where d.member_id = v_actor.id and d.draw_date = v_day
         and d.target_member_id = v_target.id and d.card_code = 'peek'
         and d.used_at is not null and not d.blocked_by_shield
    ) into v_has_peek;
    if v_has_peek then
      if p_stock_id is null or not (p_stock_id = any(v_held)) then
        raise exception using errcode = 'P0001', message = 'err.db.bad_locked_stock';
      end if;
      v_stock := p_stock_id;
    else
      select x.stock_id into v_stock
        from unnest(v_held) as x(stock_id)
       order by hash_fraction(v_draw.id::text || ':' || x.stock_id::text)
       limit 1;
    end if;

    if exists (
      select 1 from card_draws d
       where d.target_member_id = v_target.id and d.draw_date = v_day
         and d.card_code = 'stock_lock' and d.used_at is not null and not d.blocked_by_shield
         and d.target_stock_id = v_stock
    ) then
      raise exception using errcode = 'P0001', message = 'err.db.effect_exists';
    end if;
  else
    if exists (
      select 1 from card_draws d
       where d.target_member_id = v_target.id and d.draw_date = v_day
         and d.card_code = v_code and d.used_at is not null and not d.blocked_by_shield
    ) then
      raise exception using errcode = 'P0001', message = 'err.db.effect_exists';
    end if;
  end if;

  -- 예약 저장: 사용 시각만 남기고 효과는 정산에서 적용한다
  update card_draws d
     set used_at = now(),
         target_member_id = v_target.id,
         target_stock_id = case when v_code = 'stock_lock' then v_stock else null end,
         blocked_by_shield = false
   where d.id = v_draw.id and d.used_at is null
   returning * into v_draw;
  if v_draw.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_already_used';
  end if;

  insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
  values (v_l.id, v_draw.id, 'used', v_actor.id, v_target.id,
          jsonb_strip_nulls(jsonb_build_object('card_code', v_code,
                                               'target_stock_id', v_stock,
                                               'pending', true)));
  return v_draw;
end $$;

-- 5) FO가 부르는 카드 사용: 로그인한 본인 카드만, 마감 전까지만
create or replace function use_card(
  p_draw_id uuid,
  p_target_member_id uuid default null,
  p_stock_id uuid default null
) returns card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_member uuid;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select lm.id into v_member
    from card_draws d
    join league_members lm on lm.id = d.member_id
   where d.id = p_draw_id and lm.user_id = v_uid;
  if v_member is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  return use_card_pending(v_member, p_draw_id, p_target_member_id, p_stock_id);
end $$;

-- 6) 일괄 정산: 카드 하루의 예약 카드를 사용 시각순으로 해석·적용한다.
--    대상의 방패가 남아 있으면 그 공격은 무효(방패 소모), 같은 효과는 먼저 쓴 사람만 유효.
create or replace function settle_cards(
  p_league_id uuid,
  p_card_day date
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_used integer := 0;
  v_applied integer := 0;
  v_blocked integer := 0;
  v_void integer := 0;
  v_draw card_draws;
  v_shield_id uuid;
  r record;
begin
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if p_card_day is null then
    return jsonb_build_object('skipped', 'no_card_day');
  end if;
  if exists (select 1 from card_settlements s where s.league_id = v_l.id and s.card_day = p_card_day) then
    return jsonb_build_object('skipped', 'already_settled', 'card_day', p_card_day);
  end if;
  if exists (
    select 1 from card_events e
     where e.league_id = v_l.id and e.kind = 'applied'
       and e.payload->>'card_day' = p_card_day::text
  ) then
    return jsonb_build_object('skipped', 'already_applied', 'card_day', p_card_day);
  end if;

  -- 참가 행을 먼저 잠가 같은 하루의 주문·다른 정산과 직렬화한다
  for r in select lm.id from league_members lm where lm.league_id = v_l.id order by lm.id loop
    perform 1 from league_members lm where lm.id = r.id for update;
  end loop;

  for v_draw in
    select d.* from card_draws d
     where d.draw_date = p_card_day
       and d.used_at is not null and not d.blocked_by_shield
       and d.card_code not in ('shield', 'peek')
       and d.target_member_id is not null
     order by d.used_at asc, d.id asc
  loop
    v_used := v_used + 1;

    -- 대상의 오늘 고른 방패가 남아 있으면 이 공격은 막힌다
    select s.id into v_shield_id
      from card_draws s
     where s.member_id = v_draw.target_member_id and s.draw_date = p_card_day
       and s.card_code = 'shield' and s.picked_at is not null and s.shield_consumed_at is null
     order by s.picked_at asc, s.slot asc
     limit 1
     for update;

    if v_shield_id is not null then
      update card_draws s set shield_consumed_at = now() where s.id = v_shield_id;
      update card_draws d set blocked_by_shield = true where d.id = v_draw.id;
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      values (v_l.id, v_draw.id, 'blocked', v_draw.member_id, v_draw.target_member_id,
              jsonb_build_object('card_code', v_draw.card_code, 'card_day', p_card_day,
                                 'shield_draw_id', v_shield_id));
      v_blocked := v_blocked + 1;
      continue;
    end if;

    -- 같은 효과는 먼저 쓴 사람만 유효(정산 시각순 첫 장)
    if exists (
      select 1 from card_events e
       where e.league_id = v_l.id and e.kind = 'applied'
         and e.payload->>'card_day' = p_card_day::text
         and e.target_member_id = v_draw.target_member_id
         and e.payload->>'card_code' = v_draw.card_code
         and (
           v_draw.card_code <> 'stock_lock'
           or e.payload->>'target_stock_id' = v_draw.target_stock_id::text
         )
    ) then
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      values (v_l.id, v_draw.id, 'expired', v_draw.member_id, v_draw.target_member_id,
              jsonb_build_object('card_code', v_draw.card_code, 'card_day', p_card_day,
                                 'reason', 'duplicate'));
      v_void := v_void + 1;
      continue;
    end if;

    insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
    values (v_l.id, v_draw.id, 'applied', v_draw.member_id, v_draw.target_member_id,
            jsonb_strip_nulls(jsonb_build_object('card_code', v_draw.card_code,
                                                 'card_day', p_card_day,
                                                 'target_stock_id', v_draw.target_stock_id)));
    v_applied := v_applied + 1;
  end loop;

  insert into card_settlements (league_id, card_day, used_count, applied_count, blocked_count, void_count, message)
  values (v_l.id, p_card_day, v_used, v_applied, v_blocked, v_void,
          format('used %s · applied %s · blocked %s · void %s', v_used, v_applied, v_blocked, v_void))
  on conflict (league_id, card_day) do nothing;

  return jsonb_build_object('league_id', v_l.id, 'card_day', p_card_day,
                            'used', v_used, 'applied', v_applied,
                            'blocked', v_blocked, 'void', v_void);
end $$;

-- 7) 타임머신 Ready: 봇을 뺀 사람 참가자가 모두 (카드 사용·매매를 마치고) Ready면 다음 가상일
create or replace function tm_ready(p_league_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_l leagues;
  v_member league_members;
  v_seq integer;
  v_bas_dt date;
  v_need integer := 0;
  v_ready integer := 0;
  v_all_done boolean := false;
  v_advanced boolean := false;
  v_next_base timestamptz;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_member from league_members lm
   where lm.league_id = p_league_id and lm.user_id = v_uid;
  if v_member.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;

  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.league_type <> 'time_machine' then
    raise exception using errcode = 'P0001', message = 'err.db.bad_league_type';
  end if;
  if v_l.started_at is null or v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;

  v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;
  if v_seq < 1 or v_seq > v_l.tm_trading_days then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  select d.bas_dt into v_bas_dt from tm_days d where d.league_id = v_l.id and d.seq = v_seq::smallint;

  insert into tm_ready (league_id, seq, member_id, member_ready_at)
  values (v_l.id, v_seq::smallint, v_member.id, now())
  on conflict (league_id, seq, member_id) do update set member_ready_at = now();

  select count(*) into v_need
    from league_members lm
    join users u on u.id = lm.user_id
   where lm.league_id = v_l.id and not u.is_bot;

  select count(*) into v_ready
    from league_members lm
    join users u on u.id = lm.user_id
    join tm_ready tr on tr.league_id = v_l.id and tr.seq = v_seq::smallint
                     and tr.member_id = lm.id and tr.member_ready_at is not null
   where lm.league_id = v_l.id and not u.is_bot
     and not exists (
       select 1 from card_draws d
        where d.member_id = lm.id and d.draw_date = v_bas_dt
          and d.picked_at is not null and d.used_at is null
          and d.card_code not in ('shield', 'peek')
     )
     and (
       exists (select 1 from orders o where o.member_id = lm.id and o.card_day = v_bas_dt)
       or not exists (
         select 1 from stocks s
          where s.theme_id = v_l.theme_id and not s.is_suspended
            and not exists (select 1 from league_excluded_stocks e
                             where e.league_id = v_l.id and e.stock_id = s.id)
            and exists (select 1 from stock_prices sp
                         where sp.stock_id = s.id and sp.bas_dt = v_bas_dt)
       )
     );

  v_all_done := (v_need > 0 and v_ready >= v_need);

  if v_all_done then
    -- 남은 봇 카드·매매와 이 가상일 카드 정산을 마감한다
    begin
      perform bot_cards(v_l.id);
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;
    begin
      perform bot_trades(v_l.id, v_bas_dt, 'visit');
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;
    begin
      perform settle_cards(v_l.id, v_bas_dt);
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;

    if v_seq + 1 > v_l.tm_trading_days then
      update leagues l set closed_at = now(), closed_reason = 'auto' where l.id = v_l.id;
      v_advanced := true;
    else
      -- 다음 가상일이 '지금' 시작하도록 시작 시각을 옮긴다(새 하루는 전체 길이를 그대로 쓴다)
      v_next_base := now() - make_interval(secs => v_seq * v_l.tm_day_minutes * 60);
      update leagues l set started_at = v_next_base where l.id = v_l.id;
      perform advance_tm(v_l.id);
      v_advanced := true;
    end if;
  end if;

  return jsonb_build_object('seq', v_seq, 'need', v_need, 'ready', v_ready,
                            'all_done', v_all_done, 'advanced', v_advanced);
end $$;


-- 7-1) 타임머신 진행 상태 읽기(부수효과 없음) — FO가 몇 초 간격으로 가볍게 확인한다
create or replace function tm_ready_status(p_league_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_l leagues;
  v_seq integer;
  v_bas_dt date;
  v_need integer := 0;
  v_ready integer := 0;
begin
  select * into v_l from leagues l where l.id = p_league_id;
  if v_l.id is null or v_l.league_type <> 'time_machine' or v_l.started_at is null then
    return jsonb_build_object('active', false);
  end if;
  v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;
  select d.bas_dt into v_bas_dt from tm_days d where d.league_id = v_l.id and d.seq = v_seq::smallint;

  select count(*) into v_need
    from league_members lm join users u on u.id = lm.user_id
   where lm.league_id = v_l.id and not u.is_bot;

  select count(*) into v_ready
    from league_members lm
    join users u on u.id = lm.user_id
    join tm_ready tr on tr.league_id = v_l.id and tr.seq = v_seq::smallint and tr.member_id = lm.id
   where lm.league_id = v_l.id and not u.is_bot and tr.member_ready_at is not null
     and not exists (
       select 1 from card_draws d
        where d.member_id = lm.id and d.draw_date = v_bas_dt
          and d.picked_at is not null and d.used_at is null
          and d.card_code not in ('shield', 'peek')
     )
     and (
       exists (select 1 from orders o where o.member_id = lm.id and o.card_day = v_bas_dt)
       or not exists (
         select 1 from stocks s
          where s.theme_id = v_l.theme_id and not s.is_suspended
            and not exists (select 1 from league_excluded_stocks e
                             where e.league_id = v_l.id and e.stock_id = s.id)
            and exists (select 1 from stock_prices sp
                         where sp.stock_id = s.id and sp.bas_dt = v_bas_dt)
       )
     );

  return jsonb_build_object(
    'active', (v_l.closed_at is null and v_seq between 1 and v_l.tm_trading_days),
    'seq', v_seq,
    'baseDate', v_bas_dt,
    'need', v_need,
    'ready', v_ready,
    'allDone', (v_need > 0 and v_ready >= v_need),
    'startedAt', v_l.started_at
  );
end $$;

revoke all on function tm_ready_status(uuid) from public, anon;
grant execute on function tm_ready_status(uuid) to authenticated;


-- 7-2) 카드 하루의 정산 시각(그 시각이 지나면 일괄 정산 대상)
create or replace function card_day_deadline(p_league_id uuid, p_card_day date)
returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare
  v_l leagues;
  v_seq integer;
begin
  select * into v_l from leagues where id = p_league_id;
  if v_l.id is null or p_card_day is null then
    return null;
  end if;
  if v_l.league_type = 'time_machine' then
    if v_l.started_at is null then
      return null;
    end if;
    select d.seq into v_seq from tm_days d where d.league_id = v_l.id and d.bas_dt = p_card_day;
    if v_seq is null then
      return null;
    end if;
    return v_l.started_at
         + make_interval(mins => (v_seq - 1) * v_l.tm_day_minutes)
         + make_interval(secs => (v_l.tm_day_minutes * 60) / 3);
  end if;
  return ((p_card_day + 1)::timestamp + interval '15 hours') at time zone 'Asia/Seoul';
end $$;

-- 7-3) 정산 시각이 지난 카드 하루를 한 번에 정산한다(배치·16:00 정산 라우트 공용)
create or replace function settle_due_cards(p_limit integer default 200)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_settled integer := 0;
  v_applied integer := 0;
  v_blocked integer := 0;
  v_void integer := 0;
  v_failed integer := 0;
  v_res jsonb;
  v_ids uuid[] := array[]::uuid[];
begin
  for r in
    select distinct d.member_id, lm.league_id, d.draw_date
      from card_draws d
      join league_members lm on lm.id = d.member_id
     where d.used_at is not null
       and d.card_code not in ('shield', 'peek')
       and not exists (
         select 1 from card_settlements s
          where s.league_id = lm.league_id and s.card_day = d.draw_date
       )
     order by d.draw_date asc, lm.league_id
     limit greatest(p_limit, 1)
  loop
    begin
      if now() >= coalesce(card_day_deadline(r.league_id, r.draw_date), now() + interval '1 day') then
        v_res := settle_cards(r.league_id, r.draw_date);
        if v_res ? 'applied' then
          v_settled := v_settled + 1;
          v_applied := v_applied + coalesce((v_res->>'applied')::int, 0);
          v_blocked := v_blocked + coalesce((v_res->>'blocked')::int, 0);
          v_void := v_void + coalesce((v_res->>'void')::int, 0);
          v_ids := array_append(v_ids, r.league_id);
        end if;
      end if;
    exception when others then
      v_failed := v_failed + 1;
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;
  end loop;

  return jsonb_build_object('settled', v_settled, 'applied', v_applied,
                            'blocked', v_blocked, 'void', v_void,
                            'failed', v_failed, 'leagues', to_jsonb(v_ids));
end $$;

revoke all on function card_day_deadline(uuid, date) from public, anon, authenticated;
grant execute on function card_day_deadline(uuid, date) to service_role;
revoke all on function settle_due_cards(integer) from public, anon, authenticated;
grant execute on function settle_due_cards(integer) to service_role;

-- 8) 기간 끝난 리그 자동 마감: 마지막 카드 하루를 먼저 정산한 뒤 수익률을 고정한다
create or replace function close_expired_leagues(p_today date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Seoul')::date);
  v_ids uuid[] := array[]::uuid[];
  v_id uuid;
  v_end date;
  v_count integer := 0;
  v_day date;
begin
  for v_id, v_end in
    select l.id, l.end_date
      from leagues l
     where l.closed_at is null
       and (
         (l.league_type = 'live'
           and l.end_date is not null
           and l.end_date < v_today)
         or (l.league_type = 'time_machine'
           and l.started_at is not null
           and l.started_at + make_interval(mins => l.tm_trading_days::int * l.tm_day_minutes::int) <= now())
       )
     order by l.id
  loop
    -- 마지막 카드 하루의 예약 카드를 정산(이미 정산된 날짜는 건너뜀)
    if v_end is not null then
      foreach v_day in array array[v_end - 1, v_end] loop
        begin
          perform settle_cards(v_id, v_day);
        exception when others then
          if sqlerrm not like 'err.db.%' then raise; end if;
        end;
      end loop;
    end if;

    update league_members lm
       set final_return = r.return_pct
      from league_member_returns(v_id) r
     where lm.id = r.member_id and lm.league_id = v_id;

    update leagues l
       set closed_at = now(), closed_reason = 'auto'
     where l.id = v_id and l.closed_at is null;

    if found then
      v_count := v_count + 1;
      v_ids := array_append(v_ids, v_id);
    end if;
  end loop;

  return jsonb_build_object('closed', v_count, 'ids', to_jsonb(v_ids), 'today', v_today);
end $$;

revoke all on function card_use_deadline(uuid) from public, anon, authenticated;
grant execute on function card_use_deadline(uuid) to authenticated, service_role;
revoke all on function use_card_pending(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function use_card_pending(uuid, uuid, uuid, uuid) to service_role;
revoke all on function use_card(uuid, uuid, uuid) from public, anon;
grant execute on function use_card(uuid, uuid, uuid) to authenticated;
revoke all on function settle_cards(uuid, date) from public, anon, authenticated;
grant execute on function settle_cards(uuid, date) to service_role;
revoke all on function tm_ready(uuid) from public, anon;
grant execute on function tm_ready(uuid) to authenticated;
revoke all on function close_expired_leagues(date) from public, anon, authenticated;
grant execute on function close_expired_leagues(date) to service_role;

-- 9) 선택 마감을 강제하는 pick_cards (아래 본문은 schema.sql과 같은 함수에 마감 검사만 추가)
create or replace function pick_cards(p_league_id uuid, p_slots smallint[])
returns setof my_card_draws
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_member league_members;
  v_l leagues;
  v_day date;
  v_cnt integer;
  v_distinct integer;
  v_done integer;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_member from league_members lm where lm.league_id = p_league_id and lm.user_id = v_uid;
  if v_member.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  -- advance_tm(리그 행 FOR UPDATE)과 같은 순서로 리그 행 FOR SHARE를 먼저 잡아 직렬화한다.
  select * into v_l from leagues l where l.id = p_league_id for share;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if not is_league_active(v_l.id) then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;

  if p_slots is null or array_length(p_slots, 1) is null then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;
  v_cnt := array_length(p_slots, 1);
  select count(distinct s.v) into v_distinct from unnest(p_slots) as s(v);
  if v_distinct <> v_cnt or v_cnt < 1 or v_cnt > v_l.cards_per_day then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;
  if exists (select 1 from unnest(p_slots) as s(v) where s.v is null or s.v < 1 or s.v > 5) then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;

  -- D-108: 선택·사용 마감(일반 15:00 KST, 타임머신 하루의 1/3)이 지나면 고를 수 없다
  if now() > coalesce(card_use_deadline(v_l.id), now()) then
    raise exception using errcode = 'P0001', message = 'err.db.card_closed';
  end if;

  if not exists (select 1 from card_draws d where d.member_id = v_member.id and d.draw_date = v_day) then
    raise exception using errcode = 'P0001', message = 'err.db.no_cards';
  end if;
  if exists (
    select 1 from card_draws d
     where d.member_id = v_member.id and d.draw_date = v_day and d.picked_at is not null
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.already_picked';
  end if;

  update card_draws d
     set picked_at = now()
   where d.member_id = v_member.id
     and d.draw_date = v_day
     and d.slot = any(p_slots)
     and d.picked_at is null;
  get diagnostics v_done = row_count;
  if v_done <> v_cnt then
    raise exception using errcode = 'P0001', message = 'err.db.bad_slots';
  end if;

  insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
  select v_l.id, d.id, 'picked', v_member.id, null,
         jsonb_build_object('slot', d.slot, 'card_code', d.card_code)
    from card_draws d
   where d.member_id = v_member.id and d.draw_date = v_day and d.slot = any(p_slots);

  return query
    select * from my_card_draws d
     where d.member_id = v_member.id and d.draw_date = v_day
     order by d.slot;
end $$;

-- 10) 봇 카드도 예약 경로를 쓴다(방패·엿보기는 즉시)
create or replace function bot_cards(p_league_id uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_l leagues;
  v_day date;
  v_count integer := 0;
  v_bot record;
  v_draw record;
  v_pick smallint[];
  v_seed text;
  v_pos integer;
  v_prefer_above boolean;
  v_targets uuid[];
  v_t uuid;
  v_stock uuid;
  v_peeked uuid;
  v_i integer;
begin
  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    return 0;
  end if;
  if not is_league_active(v_l.id) then
    return 0;
  end if;
  v_day := league_card_day(v_l.id);
  if v_day is null then
    return 0;
  end if;

  insert into bot_runs (league_id, card_day, phase, run_by)
  values (v_l.id, v_day, 'cards', 'visit')
  on conflict (league_id, card_day, phase) do nothing;
  if not found then
    return 0;
  end if;

  for v_bot in
    select lm.id as member_id
      from league_members lm
      join users u on u.id = lm.user_id
     where lm.league_id = v_l.id and u.is_bot
     order by lm.joined_at, lm.id
  loop
    v_seed := v_l.id::text || ':' || v_bot.member_id::text || ':' || v_day::text;

    -- 배분(5장)
    if not exists (select 1 from card_draws d where d.member_id = v_bot.member_id and d.draw_date = v_day) then
      perform deal_cards_core(v_bot.member_id, v_l.id, v_day, v_seed);
    end if;

    -- 고르기(시드 고정)
    if not exists (
      select 1 from card_draws d
       where d.member_id = v_bot.member_id and d.draw_date = v_day and d.picked_at is not null
    ) then
      select array_agg(x.slot) into v_pick from (
        select gs.slot
          from generate_series(1, 5) as gs(slot)
         order by hash_fraction(v_seed || ':pick:' || gs.slot::text)
         limit v_l.cards_per_day
      ) x;
      update card_draws d
         set picked_at = now()
       where d.member_id = v_bot.member_id
         and d.draw_date = v_day
         and d.slot = any(v_pick)
         and d.picked_at is null;
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      select v_l.id, d.id, 'picked', v_bot.member_id, v_bot.member_id,
             jsonb_build_object('slot', d.slot, 'card_code', d.card_code)
        from card_draws d
       where d.member_id = v_bot.member_id and d.draw_date = v_day and d.slot = any(v_pick)
         and not exists (select 1 from card_events e where e.draw_id = d.id and e.kind = 'picked');
    end if;

    -- 사용: 엿보기 → 기타 → 종목 잠금(엿본 상대 우선) 순서로 고른 즉시 사용
    v_peeked := null;
    for v_draw in
      select d.id, d.card_code, d.slot
        from card_draws d
       where d.member_id = v_bot.member_id
         and d.draw_date = v_day
         and d.picked_at is not null
         and d.used_at is null
         and d.card_code <> 'shield'
       order by case d.card_code when 'peek' then 1 when 'stock_lock' then 3 else 2 end, d.slot
    loop
      select r.pos into v_pos from league_ranking(v_l.id) r where r.member_id = v_bot.member_id;
      v_prefer_above := hash_fraction(v_seed || ':mode:' || v_draw.id::text) < 0.6;

      select array_agg(x.member_id order by x.grp, x.ord) into v_targets
        from (
          select n.member_id,
                 case when v_prefer_above and n.pos = v_pos - 1 then 0 else 1 end as grp,
                 hash_fraction(v_seed || ':cand:' || v_draw.id::text || ':' || n.member_id::text) as ord
            from (
              select r.member_id, r.pos
                from league_ranking(v_l.id) r
               where r.member_id <> v_bot.member_id
               order by abs(r.pos - v_pos), r.pos
               limit greatest(v_l.nearby_count, 1)
            ) n
        ) x;

      if v_targets is not null then
        for v_i in 1 .. array_length(v_targets, 1) loop
          v_t := v_targets[v_i];
          v_stock := null;
          if v_draw.card_code = 'stock_lock' and v_peeked is not null and v_t = v_peeked then
            select o.stock_id into v_stock
              from orders o
             where o.member_id = v_t
             group by o.stock_id
            having sum(case when o.side = 'buy' then o.quantity else -o.quantity end) > 0
             order by sum(case when o.side = 'buy' then o.quantity else -o.quantity end) desc, o.stock_id
             limit 1;
          end if;
          begin
            perform use_card_pending(v_bot.member_id, v_draw.id, v_t, v_stock);
            if v_draw.card_code = 'peek' then
              v_peeked := v_t;
            end if;
            v_count := v_count + 1;
            exit;
          exception when others then
            if sqlerrm like 'err.db.%' then
              -- 이 후보가 제한에 걸리면 다음 후보로 넘어간다
              null;
            else
              raise;
            end if;
          end;
        end loop;
      end if;
    end loop;
  end loop;

  update bot_runs r
     set card_count = v_count
   where r.league_id = v_l.id and r.card_day = v_day and r.phase = 'cards';
  return v_count;
end $$;

-- 11) 주문 시 적용되는 카드 효과 기준일을 '정산된 카드 하루'로 맞춘다
create or replace function place_order_core(
  p_member_id uuid,
  p_stock_id uuid,
  p_side text,
  p_qty integer,
  p_tm_seq integer default null
) returns orders
language plpgsql security definer set search_path = public as $$
declare
  v_m league_members;
  v_l leagues;
  v_s stocks;
  v_o orders;
  v_price bigint;
  v_held integer;
  v_card_day date := ((now() at time zone 'Asia/Seoul') - interval '16 hours')::date;
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_seq integer;
  v_bas_dt date;
  v_blocked boolean;
  v_freeze numeric;
  v_fee boolean;
  v_fee_mult numeric;
  v_need numeric;
  v_max_qty integer;
  v_draw_id uuid;
  v_actor uuid;
  v_eff_day date;
begin
  -- S4: 참가자 행을 잠가 동시 주문을 직렬화
  select * into v_m from league_members lm where lm.id = p_member_id for update;
  if v_m.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_l from leagues l where l.id = v_m.league_id;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;

  -- 기간·마감 확인 및 카드 하루 계산
  if v_l.league_type = 'time_machine' then
    if v_l.started_at is null or v_l.closed_at is not null then
      raise exception using errcode = 'P0001', message = 'err.db.order_closed';
    end if;
    select tm.seq, tm.bas_dt into v_seq, v_bas_dt from current_tm_day_raw(v_l.id) tm;
    if v_seq is null then
      raise exception using errcode = 'P0001', message = 'err.db.order_closed';
    end if;
    if p_tm_seq is null then
      -- 사람 주문: 지금 가상 날짜
      if v_seq < 1 or v_seq > v_l.tm_trading_days then
        raise exception using errcode = 'P0001', message = 'err.db.order_closed';
      end if;
      v_card_day := v_bas_dt;
    else
      -- 봇 따라잡기: 지금보다 같거나 이전의 유효한 가상 날짜만 허용(미래 날짜 거절)
      if p_tm_seq < 1 or p_tm_seq > v_l.tm_trading_days or p_tm_seq > v_seq then
        raise exception using errcode = 'P0001', message = 'err.db.order_closed';
      end if;
      select d.bas_dt into v_card_day from tm_days d where d.league_id = v_l.id and d.seq = p_tm_seq::smallint;
      if v_card_day is null then
        raise exception using errcode = 'P0001', message = 'err.db.order_closed';
      end if;
    end if;
  else
    if v_l.closed_at is not null or v_today < v_l.start_date or v_today > v_l.end_date then
      raise exception using errcode = 'P0001', message = 'err.db.order_closed';
    end if;
    v_card_day := ((now() at time zone 'Asia/Seoul') - interval '16 hours')::date;
  end if;

  -- 종목·테마·수량·구분 검사
  select * into v_s from stocks s where s.id = p_stock_id;
  if v_s.id is null or v_s.is_suspended then
    raise exception using errcode = 'P0001', message = 'err.db.stock_suspended';
  end if;
  if v_s.theme_id <> v_l.theme_id then
    raise exception using errcode = 'P0001', message = 'err.db.not_theme_stock';
  end if;
  if v_l.league_type = 'time_machine' and exists (
    select 1 from league_excluded_stocks e where e.league_id = v_l.id and e.stock_id = v_s.id
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.not_theme_stock';
  end if;
  if p_qty is null or p_qty < 1 then
    raise exception using errcode = 'P0001', message = 'err.db.bad_quantity';
  end if;
  if p_side is null or p_side not in ('buy', 'sell') then
    raise exception using errcode = 'P0001', message = 'err.db.bad_side';
  end if;

  -- 체결가(일반: stocks.price, 타임머신: 해당 가상 날짜 종가)
  if v_l.league_type = 'time_machine' then
    select sp.close_price into v_price from stock_prices sp
     where sp.stock_id = v_s.id and sp.bas_dt = v_card_day;
  else
    v_price := v_s.price;
  end if;
  if v_price is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_price';
  end if;

  -- D-108: 공격 카드는 카드 하루 마감 뒤 일괄 정산된다.
  -- 일반 리그는 정산이 다음 카드 하루 16:00에 이뤄지므로 '전날 카드 하루'의 효과가 오늘 적용되고,
  -- 타임머신은 같은 가상 날짜의 1/3 시점 정산 효과가 그날 매매 구간(2/3)에 적용된다.
  v_eff_day := case when v_l.league_type = 'time_machine' then v_card_day else v_card_day - 1 end;

  -- 카드 효과(정산된 카드 기준, 방패에 막힌 카드 제외)
  select exists (select 1 from orders o where o.member_id = v_m.id and o.card_day = v_card_day)
    into v_blocked;
  if v_blocked and exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_eff_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'order_block'
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.order_blocked';
  end if;
  if exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_eff_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'stock_lock'
      and d.target_stock_id = v_s.id
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.stock_locked';
  end if;
  select case when exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_eff_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'cash_freeze'
  ) then 0.3 else 0 end into v_freeze;
  select exists (
    select 1 from card_draws d where d.target_member_id = v_m.id and d.draw_date = v_eff_day
      and d.used_at is not null and not d.blocked_by_shield and d.card_code = 'fee_bomb'
      and d.fee_consumed_at is null
  ) into v_fee;
  v_fee_mult := case when v_fee then 1.01 else 1 end;

  if p_side = 'buy' then
    v_need := v_price::numeric * p_qty * v_fee_mult;
    if v_need > v_m.cash::numeric * (1 - v_freeze) then
      v_max_qty := floor((v_m.cash::numeric * (1 - v_freeze)) / (v_price::numeric * v_fee_mult))::int;
      raise exception using errcode = 'P0001', message = 'err.db.insufficient_cash',
        detail = jsonb_build_object('max_qty', v_max_qty)::text;
    end if;
    update league_members lm
       set cash = lm.cash - round(v_price::numeric * p_qty * v_fee_mult)::bigint
     where lm.id = v_m.id;
  else
    select coalesce(sum(case when o.side = 'buy' then o.quantity else -o.quantity end), 0)
      into v_held
      from orders o where o.member_id = v_m.id and o.stock_id = v_s.id;
    if v_held < p_qty then
      raise exception using errcode = 'P0001', message = 'err.db.insufficient_shares',
        detail = jsonb_build_object('held', v_held)::text;
    end if;
    update league_members lm
       set cash = lm.cash + round(v_price::numeric * p_qty * (case when v_fee then 0.99 else 1 end))::bigint
     where lm.id = v_m.id;
  end if;

  -- 수수료 폭탄 사용 처리 + 적중 기록
  if v_fee then
    select d.id, d.member_id into v_draw_id, v_actor
      from card_draws d
     where d.target_member_id = v_m.id and d.draw_date = v_eff_day and d.card_code = 'fee_bomb'
       and d.used_at is not null and not d.blocked_by_shield and d.fee_consumed_at is null
     order by d.used_at asc, d.id
     limit 1;
    if v_draw_id is not null then
      update card_draws d
         set fee_consumed_at = now(), triggered_at = coalesce(d.triggered_at, now())
       where d.id = v_draw_id;
      insert into card_events (league_id, draw_id, kind, actor_member_id, target_member_id, payload)
      values (v_l.id, v_draw_id, 'hit', v_actor, v_m.id,
              jsonb_build_object('card_code', 'fee_bomb', 'stock_id', v_s.id, 'side', p_side, 'qty', p_qty));
    end if;
  end if;

  insert into orders (member_id, stock_id, side, quantity, price, card_day)
  values (v_m.id, v_s.id, p_side, p_qty, v_price, v_card_day)
  returning * into v_o;
  return v_o;
end $$;

-- 12) 타임머신 마지막 날 종료 시 정산·수익률 고정 후 마감
create or replace function advance_tm(p_league_id uuid)
returns leagues
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_l leagues;
  v_seq integer;
  v_s integer;
  v_day date;
begin
  if v_uid is not null and not exists (
    select 1 from league_members lm where lm.league_id = p_league_id and lm.user_id = v_uid
  ) then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;

  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.league_type <> 'time_machine' then
    return v_l;
  end if;
  if v_l.started_at is null or v_l.closed_at is not null then
    return v_l;
  end if;

  v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;

  -- 끝난 날의 봇 매매를 차례로 따라잡는다(최대 60일 = tm_trading_days 상한)
  if v_seq > 1 then
    for v_s in 1 .. least(v_seq - 1, v_l.tm_trading_days::int) loop
      select d.bas_dt into v_day from tm_days d where d.league_id = v_l.id and d.seq = v_s::smallint;
      if v_day is not null then
        if not exists (
          select 1 from bot_runs r where r.league_id = v_l.id and r.card_day = v_day and r.phase = 'trades'
        ) then
          perform bot_trades(v_l.id, v_day, 'visit');
        end if;
      end if;
    end loop;
  end if;

  -- 오늘 가상 날짜의 봇 카드
  if v_seq between 1 and v_l.tm_trading_days then
    perform bot_cards(v_l.id);
  end if;

  -- 마지막 가상 날짜를 지났으면 마지막 카드 하루를 정산하고 자동 마감한다(D-108·D-110)
  if v_seq > v_l.tm_trading_days then
    begin
      perform settle_cards(v_l.id, v_day);
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;
    update league_members lm
       set final_return = r.return_pct
      from league_member_returns(v_l.id) r
     where lm.id = r.member_id and lm.league_id = v_l.id;
    update leagues l
       set closed_at = now(), closed_reason = 'auto'
     where l.id = v_l.id
     returning * into v_l;
  end if;

  return v_l;
end $$;

revoke all on function advance_tm(uuid) from public, anon;
grant execute on function advance_tm(uuid) to authenticated;

