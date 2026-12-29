-- ============================================================================
-- D-103 (2026-12-30): 일반 리그 시작일 = 오늘 허용
-- - create_league: p_start_date <= v_today → p_start_date < v_today
-- - update_league: v_start <= v_today → v_start < v_today
-- - 마감일 검사(종료일 >= 시작일)와 나머지 검사는 그대로 유지한다.
-- ============================================================================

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
    v_code, p_theme_id, v_cards, v_same, v_nearby, coalesce(p_bot_fill, false), v_bots,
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

-- 기존 권한 유지
revoke all on function create_league(text, uuid, bigint, date, date, text, smallint, smallint, smallint, boolean, smallint, date, smallint, smallint) from public, anon;
grant execute on function create_league(text, uuid, bigint, date, date, text, smallint, smallint, smallint, boolean, smallint, date, smallint, smallint) to authenticated, service_role;

revoke all on function update_league(uuid, text, bigint, date, date, date, smallint) from public, anon;
grant execute on function update_league(uuid, text, bigint, date, date, date, smallint) to authenticated, service_role;
