-- ============================================================================
-- D-104 (2026-12-30): 방장 본인 · 시작 전(scheduled) 방 삭제 RPC
-- - delete_my_league(p_league_id uuid) returns boolean
-- - 로그인 사용자가 방장(owner_id)이고, closed_at·started_at이 비어 있으며
--   일반 리그는 시작일 전(v_today < start_date)일 때만 삭제할 수 있다.
-- - delete from leagues → on delete cascade로 참가자·주문·카드·봇 기록이 함께 삭제된다.
-- ============================================================================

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

revoke all on function delete_my_league(uuid) from public, anon;
grant execute on function delete_my_league(uuid) to authenticated, service_role;
