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

begin;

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
  v_elapsed numeric;
  v_day_start timestamptz;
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
      -- 지난 가상일에 실제로 쓴 시간만큼 다음 가상일을 앞당겨 시작한다(기다림 없이 이어서)
      v_day_start := v_l.started_at + make_interval(mins => (v_seq - 1) * v_l.tm_day_minutes);
      v_elapsed := extract(epoch from (now() - v_day_start));
      v_next_base := v_day_start + make_interval(secs => least(v_elapsed, v_l.tm_day_minutes * 60));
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

commit;
