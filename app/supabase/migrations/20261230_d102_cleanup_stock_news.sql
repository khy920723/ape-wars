-- ============================================================================
-- D-102 (2026-12-30): 구글 뉴스 RSS pubDate 당일(KST) 필터 도입에 따른 기존 데이터 정리
-- - pub_date가 없거나(파싱 실패) Asia/Seoul 날짜가 수집 기준일(bas_dt)과 다른 뉴스 삭제
-- - stock_news만 정리한다(다른 테이블 영향 없음).
-- ============================================================================

delete from stock_news
where pub_date is null
   or (pub_date at time zone 'Asia/Seoul')::date <> bas_dt;
