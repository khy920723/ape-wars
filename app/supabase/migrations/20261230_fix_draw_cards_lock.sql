-- 타임머신 리그 시작/가상 날짜 전환 직후 draw_cards(FO 카드 배분)와 advance_tm(봇 카드 사용)이
-- 동시에 불리면 Postgres 교착(deadlock detected)이 나 draw_cards가 500을 반환하던 문제 수정.
-- 원인: advance_tm이 leagues 행 FOR UPDATE + 대상 참가(league_members) 행 FOR UPDATE를 잡고,
--       draw_cards는 card_draws INSERT의 FK 검사로 league_members KEY SHARE를 잡은 뒤
--       card_events INSERT의 FK 검사로 leagues KEY SHARE를 잡으려다 서로 기다림.
-- 수정: draw_cards가 시작할 때 advance_tm과 같은 순서로 leagues 행 FOR SHARE를 먼저 잡는다
--       (FOR SHARE는 advance_tm의 FOR UPDATE와 직렬화되지만 use_card의 KEY SHARE와는 충돌하지 않는다).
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

-- 같은 이유로 pick_cards도 리그 행 FOR SHARE를 먼저 잡는다(advance_tm과 직렬화).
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
