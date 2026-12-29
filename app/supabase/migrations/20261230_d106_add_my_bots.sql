-- ============================================================================
-- D-106 (2026-12-30): 방 만든 뒤 시작 전 방장 전용 봇 수동 추가 RPC
-- - add_my_bots(p_league_id uuid, p_count smallint default 1) returns integer
-- - 방장 본인이고 시작 전(closed_at·started_at 비어 있고 일반 리그는 시작일 전)일 때
--   남은 자리(정원 6명) 안에서 p_count명의 봇을 추가한다.
-- - 기존 add_bots(시작 시 자동 합류, service_role 전용)와 같은 봇 선택 순서를 쓴다.
-- ============================================================================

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

revoke all on function add_my_bots(uuid, smallint) from public, anon;
grant execute on function add_my_bots(uuid, smallint) to authenticated, service_role;
