-- ============================================================================
-- D-113 (2026-12-30): 리그 생성 봇 자동 채움(bot_fill) 제거 + 대기 방 봇 추가·제외
-- - create_league: p_bot_fill 값과 관계없이 항상 bot_fill = false로 저장(시그니처 유지)
-- - join_league: 정원 6명을 사람+봇 합산(league_members 전체)으로 검사
-- - remove_my_bot(p_league_id uuid, p_bot_user_id uuid) returns integer 신설
--   (방장 본인·시작 전·봇 참가자일 때만 league_members 행 삭제)
-- - 기존 대기 방(시작 전·bot_fill=true·bots_added_at is null)의 bot_fill을 false로 정리
--   (이미 넣은 봇·참가자 행은 유지)
-- - add_bots·start_tm_league·add_my_bots 본문 변경 없음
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
    v_code, p_theme_id, v_cards, v_same, v_nearby, false, v_bots,  -- D-113: p_bot_fill 무시, 항상 bot_fill=false
    case when p_league_type = 'time_machine' then p_tm_start_date else null end,
    v_tm_days, v_tm_minutes
  ) returning * into v_l;

  insert into league_members (league_id, user_id, cash)
  values (v_l.id, v_uid, v_l.initial_cash);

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

revoke all on function remove_my_bot(uuid, uuid) from public, anon;
grant execute on function remove_my_bot(uuid, uuid) to authenticated, service_role;

-- 기존 대기 방 정리: 시작 전이고 아직 자동 봇을 넣지 않은 bot_fill=true 방만 false로
update leagues l
   set bot_fill = false
 where l.bot_fill
   and l.bots_added_at is null
   and l.closed_at is null
   and (
     case when l.league_type = 'live'
       then (now() at time zone 'Asia/Seoul')::date < l.start_date
       else l.started_at is null
     end
   );
