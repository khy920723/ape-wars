-- ============================================================================
-- D-101 (2026-12-30): 받는 카드 하루 상한 3장 폐지 → 무제한
-- 기존 DB의 use_card_core 함수에서 수신 상한 검사(8단계)만 제거한 create or replace.
-- - 실제 검사는 use_card_core에 있고, use_card는 이 함수에 위임만 하므로 그대로 둔다.
-- - 같은 효과 중복 차단·같은 상대 하루 제한(엿보기 제외)·방패 판정은 그대로 유지한다.
-- - schema.sql의 use_card_core 본문에서 수신 상한 부분만 떼어낸 것과 같다.
-- ============================================================================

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

-- 기존 권한 유지(create or replace는 ACL을 보존하지만 명시적으로 재확인)
revoke all on function use_card_core(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function use_card_core(uuid, uuid, uuid, uuid) to service_role;
