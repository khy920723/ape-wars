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
