-- ============================================================================
-- D-110 (2026-12-30): 기간이 끝난 리그 자동 마감 확정 저장
--
-- 매일 배치가 closed_at is null 인 리그 중 기간이 지난 리그를 찾아
--   closed_at = now(), closed_reason = 'auto', 참가자 final_return 고정
-- 으로 확정 저장한다. 이미 마감된 리그는 건드리지 않는다(멱등).
--  - 일반 리그: end_date < 오늘(KST)
--  - 타임머신 리그: 시작했고, 시작 시각 + (거래일 × 하루 길이)가 이미 지난 리그
--    (마지막 가상일까지 모두 지난 뒤 방문이 없어도 자동 마감된다)
-- 새 테이블·컬럼은 없다. 재실행 안전.
-- ============================================================================

create or replace function close_expired_leagues(p_today date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Seoul')::date);
  v_ids uuid[] := array[]::uuid[];
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select l.id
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
    -- 최종 수익률을 참가자별로 고정한다(D-054: 종료일 이하 최신 기준일 종가)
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

revoke all on function close_expired_leagues(date) from public, anon, authenticated;
grant execute on function close_expired_leagues(date) to service_role;
