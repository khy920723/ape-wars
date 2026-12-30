-- ============================================================================
-- D-109 (2026-12-30): 지정 기준일 수동 배치 + 중복 날짜 스킵
-- price_sync_logs.status 에 'skipped_duplicate'를 더한다(이미 적재된 기준일을 다시 돌릴 때 기록).
-- 기존 행·컬럼·RLS는 그대로다. 재실행 안전.
-- ============================================================================

alter table price_sync_logs drop constraint if exists price_sync_logs_status_check;
alter table price_sync_logs
  add constraint price_sync_logs_status_check
  check (status in ('success', 'no_new_data', 'error', 'skipped_duplicate'));
