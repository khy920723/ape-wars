---
name: 개미대전 (Ape Wars)
status: 구현·배포 완료 (FO·BO·API·Supabase·실서버 QA 2026-12-30, D-108~D-118 반영)
updated: 2026-12-30
---

# 개미대전 (Ape Wars)

친구·지인(최대 6명)이 실제 상장사 일별 종가로 겨루는 **16비트 도트 그래픽 모의투자 + 카드 대결 게임**이다. (`docs/` 최신 기준)

## 폴더 구조 (`이벤트` 패턴 준용)

- `PROJECT.md` — 프로젝트 개요, 현재 상태, 확정 기준 요약 (이 파일)
- `AGENTS.md` — 모든 AI 도구 공통 작업 규칙과 문서 지도(먼저 읽을 것)
- `docs/` — 기획·설계·의사결정·점검 문서 (`D-001~D-120`, 문서별 기준은 `AGENTS.md` 0절)
  - `planning/` — 기획 원본(2027-01-01 `D-119`): `ssot/` 원본 문서 11개(리서치~정책 정의서), `output/` 기획 시트, `progress.md` 진행 기록, `challenge-report.md` 점검 결과
  - `handoff/handoff-to-dev.md` — 기획→개발 인계 문서
  - `01_PRD.md` — (참조용 옛 기획 문서, 새 변경은 `planning/ssot/`) 요구사항(FO·BO·배치·카드·타임머신·봇·뉴스·초대 링크·디자인·다국어)
  - `02_유저플로우.md` — (참조용) 참가자·리그장·BO·배치·카드·타임머신·공유·복구 코드·수명 주기·봇 흐름
  - `03_기술설계.md` — Next.js·Supabase·Vercel·API·DB·RLS·SQL·보안·디자인·다국어·§18 최종 확정 요약
  - `04_카드대결명세.md` — 카드 규칙, 30명(구 가정)/6명 2,000판 모의 플레이 점검
  - `05_봇참가자명세.md` — 봇 성향·매매·카드·데이터 모델 (모든 결정 확정)
  - `06_의사결정기록.md` — `D-001 ~ D-120` 의사결정 로그(확정 110·대체됨 10)
  - `07_테이블정의서.md` — `03_기술설계.md` 기준 테이블 24개·뷰 2개·DB 함수(RPC) 56개의 컬럼·타입·키/제약·RLS 정의
  - `08_데이터정의서.md` — 용어·코드/상태값·단위·계산식·외부 데이터 매핑·개인정보/보관 주기·5개 국어(i18n) 범위
  - `09_공통코드정의서.md` — 공통코드 14그룹·69코드
  - `10_QA체크리스트.md` — QA 체크리스트 231건
  - `proposals/` — 미확정 고도화 제안 초안
  - `전체정독-교차점검-2026-12-29.md` — 7개 문서 전수 정독·교차 점검 결과(완료, 지적 사항 6개 문서에 반영 완료)
- `assets/` — 시안·데이터·다국어 리소스
  - `mockups/` — 시안 12장(`05`·`06` D-081 확정, `08`~`12` 봇 참가 UI 시안)
  - `data/` — KOSPI 마스터·KRICS 24테마·종목 시드 CSV
  - `i18n/` — 5개 국어(`ko/en/zh/ja/es.json`) 사전 사본(480키, 앱 사전과 바이트 동일 — 2026-12-30)
- `app/` — Next.js(App Router·TypeScript) 구현 코드: `src/`(FO·BO·API·컴포넌트·i18n), `supabase/schema.sql`·`migrations/`(D-101~D-110·D-113·D-118 + 교착 수정 등 13개). 2026-12-30 마무리 배치로 크론을 연결하고(현재 8단계: 봇 합류·봇 매매·시세·뉴스·카드 정산·자동 마감·일별 지표·만료 정리) 결과 공유 카드 API(`/api/share/[leagueId]`)·타임머신 `history` 라우트를 붙였다(`03` §31). D-113에서 대기 방 봇 추가·제외(`add_my_bots`·`remove_my_bot`)와 `join_league` 정원 보정을 넣었다(`03` §34)

## 확정 기술 · 핵심 기준 (`2026-12-30`, `D-054 ~ D-115`)

- **스택:** Next.js(App Router·TypeScript) + Supabase(PostgreSQL·익명 로그인·RLS, 서울 `ap-northeast-2`) + Vercel Hobby(`icn1`, 크론 2개: `14:00 KST` 시세·뉴스·카드 정산·자동 마감 배치(`/api/cron/sync-prices`) + `16:00 KST` 카드 일괄 정산(`/api/cron/settle-cards`))
- **외부 데이터:** 금융위원회_주식시세정보 `V3` (실호출 검증 완료, 일 1회 호출) · 구글 뉴스 RSS(종목명 상위 3개, 일반 리그 표시 전용, 봇 미사용, 시세 배치와 장애 분리, D-076·D-080)
- **BO 최종 5기능(`D-061·D-077·D-083·D-084`):** ① 운영 대시보드(현재 남은 방 기준) ② 방 강제 중지 및 삭제(강제 중지된 방만 삭제 가능 + 사유 필수) ③ 방 생성 금지 토글(`app_settings.allow_league_creation`) ④ 거래정지 토글(`stocks.is_suspended`) ⑤ 카드 확률 설정 `B12`(카드별 ON/OFF, 켜진 카드 확률 총합 100%일 때만 저장). `'지금 수집'`·`B10`·외부 알림 제외. 관리자 로그인은 세션 쿠키 30분 자동 만료(D-062·D-115, `Max-Age=1800` + 서버 `loggedInAt` 30분 검증, 만료 시 401·`Max-Age=0` 쿠키 정리·`/admin/login` 이동), 어드민 세션은 게임 참여 불가(D-065·D-087). 실연동 BO 대시보드는 `GET /api/admin/dashboard`(세션 쿠키 검증·service role)로 `admin_dashboard(p_range)`·최근 `admin_actions`·전체 리그 목록·수집 기록을 표시한다(`03` §32)
- **데이터 보관(`D-070~D-073·D-076·D-086`):** `stock_prices`·`stock_news` 영구 보관, `league_archive`(익명 집계) 미보관·전부 삭제, 빈 계정 7일 뒤 삭제, 미시작 방은 참가자·봇 여부 관계없이 생성일로부터 7일 뒤 삭제
- **초대 링크(`D-093`):** `/join/[code]` 원클릭 입장 라우트(기존 8자리 초대 코드 입력 유지) · 리그 상세 `초대 코드 복사`·`초대 링크 복사`(`/join/<코드>`) · 닉네임이 없으면 `/join/[code]` 화면에서 닉네임 입력 뒤 바로 리그 참여·`/leagues/[id]` 이동, 있으면 리그 확인 후 이동 · 만료·무효·정원 초과·방 개수 한도(2개) 초과·시작·마감 리그는 안내와 홈 이동 버튼 · DB 변경 없음(`leagues.invite_code` 그대로)
- **방 개수 한도(`D-094`):** 유저 1명당 진행 중(`active`)·대기 중(`scheduled`) 방을 방장·참가 합산 최대 2개(마감 `closed` 제외) · 초과 시 `create_league`·`join_league`에서 `err.db.max_active_leagues` 반환(안내: "참여 가능한 방은 최대 2개예요. 마감된 뒤 다시 만들어 주세요.") · `users` 행 `for update` 잠금(또는 같은 트랜잭션 카운트 검증)으로 동시 우회 차단 · DB 스키마 변경 없음(`league_members` + `leagues` 파생 상태)
- **타임머신 과거 종가 초기 적재(`D-095`):** 금융위원회_주식시세정보 V3 실호출 확인 결과 `2000-01-04`~`2019-01-02`는 0건, `2020-01-02`부터 제공(1건) · 타임머신용 과거 종가(`stock_prices`) 초기 적재 기간 `2020-01-02 ~ 2026-12-28`(약 7년치, V3 최장 제공 범위) · `stock_prices` 영구 보관(`D-073`) · DB 변경 없음(기존 `stock_prices`, 시드/백필 스크립트로 적재)
- **미연결 폴백 자동 전환(`D-096`):** 배포 페이지는 별도 목업 앱이 아니라 실제 연동 코드 안의 폴백 분기(`isSupabaseConfigured()`)로 동작 · `NEXT_PUBLIC_SUPABASE_URL`·`NEXT_PUBLIC_SUPABASE_ANON_KEY`가 설정돼 있으면 실제 Supabase DB·인증·API, 비어 있거나 미연결이면 에러 없이 하드코딩 폴백 데이터로 자동 전환(`예시 데이터` 배지) · DB 변경 없음
- **랜딩 사용법 모달(`D-097`):** 홈(`/`) 진입 시 5단계 도트 그래픽 사용법 모달(`HowToPlayModal`) 자동 오픈(`localStorage` 영구 숨김 없음) · `뒤로`(1단계 비활성)·`다음`(마지막 `시작하기`)·`X`/`Esc` 닫기·`1 / 5` 표시·도트 인디케이터 · 닫은 뒤 헤더 `?` 다시 보기 · `max-w-lg w-[92vw]` 반응형 · 5개 국어(`howto.*`, 480키) · 2026-12-30 문구 최신화(2단계 오늘 시작·대기 방 `＋ 봇 추가`/`× 봇 제거`·방 삭제, 3단계 24테마·전광판 215종목·시세 기준일 뉴스·타임머신 2020-01-02~, 4단계 방패·엿보기 즉시·공격 4종 예약→15:00 마감·16:00 일괄 정산·타임머신 1/3+2/3+`🤝 준비 완료`·받는 카드 무제한, 5단계 복구 코드·캐릭터 6종·결과 공유 카드 PNG) · DB 변경 없음
- **사계절 테마·픽셀 커서·도트 손맛(`D-098`):** FO 화면 전체 Canvas 2D 사계절 자동 테마(`SeasonLayer.tsx`, `new Date().getMonth()` — 봄 벚꽃잎·여름 물방울/반딧불이·가을 단풍잎·겨울 눈송이와 하단 더미, 마우스 이동·포인터 물리 반응) · 헤더 계절 배지 `자동/봄/여름/가을/겨울` 전환(`localStorage` `apewars.season_mode`, 기본 `auto`) · `pointer-events: none`·`z-index: 35`·`prefers-reduced-motion` 최소화·터치 반발 비활성 · 고시인성 16비트 픽셀 커서(`pointer: fine`, 네이비 외곽선·화이트·골드 포인트) · `Juice.tsx` 도트 손맛 1~5(로비 개미 마스코트·하단 개미 행군, 상단 시세 티커·카운트업, 카드 부유/도트 플립·버튼 3D 눌림, 1위 왕관·봇 눈 깜빡임·주문 체결 팝 버스트, 모눈 배경 흐름·모달/페이지 진입 전환) · DB 변경 없음
- **푸터 비상구 EXIT 버튼(`D-099`):** FO 공통 하단 푸터(`FooterNotice.tsx`) **왼쪽**의 20×16 도트 비상구(`EXIT`, 초록 판·달리는 흰 사람·열린 문·금색 문고리) 버튼 → 클릭 시 `/admin/login` 이동 · 호버 시 3px 들림·반짝이 · `aria-label`/툴팁은 5개 국어 `footer.adminExit` · `/admin*`에서는 숨김 · 오른쪽에 `로딩`·`에러` 미리보기 버튼 2개 · DB 변경 없음
- **BO 동적 연출(`D-100`):** `/admin/*`(로그인 화면 포함)에 `SeasonLayer` 사계절 자동 테마·마우스 물리·헤더 계절 배지(`자동/봄/여름/가을/겨울` 순환, FO와 설정 공유) · 경로별 `px-pop` 전환 · 대시보드 등 수치 `CountUp` 카운트업 · 상태 배지 `px-badge-glint` 미세 반짝임 · `px-btn` 3D 눌림·픽셀 커서 · **`/admin*`는 D-092대로 계속 무음(BGM·효과음 없음)** · DB 변경 없음
- **받는 카드 하루 상한 폐지(`D-101`):** 한 참가자가 하루에 받는 카드 수 상한(기존 `D-053`의 3장)을 폐지해 무제한으로 한다 · 같은 효과 중복 차단·같은 상대 하루 1장 제한(엿보기 제외)·방패 판정은 그대로 유지 · 같은 상대 제한 기본(1장)이면 정원 6명에서 하루 5장까지 받을 수 있고, 상대 제한을 늘리면 그만큼 더 받음 · 집중 공격(다굴) 완화 검토는 `docs/proposals/카드-집중공격-밸런스.md`(초안, 미확정) · **DB 변경 있음:** `20261230_d101_remove_receive_cap.sql`이 `use_card_core`에서 수신 상한 검사만 제거
- **뉴스 당일 필터(`D-102`)·기준일 동기화(`D-112`):** 구글 뉴스 RSS `pubDate` KST 날짜 = 수집 기준일(`bas_dt`) 뉴스만 채택(3건 미만이면 있는 만큼, 없거나 파싱 불가 제외) · 수집 기준일 `bas_dt` = 그 배치에서 수집한 시세 기준일(지정 날짜 배치는 지정 날짜), 검색어 `after:(D-1) before:D` · FO 화면도 표시 중인 시세 기준일과 같은 날 뉴스만 표시 · 기존 불일치 뉴스 삭제 SQL(`20261230_d102_cleanup_stock_news.sql`) · DB 구조 변경 없음
- **일반 리그 시작일 = 오늘 허용(`D-103`):** `create_league`·`update_league`를 `v_start < v_today`로 완화 · 단 `join_league`·`update_league`·`delete_my_league`·`add_my_bots`의 `v_today >= start_date` 제약은 유지(시작일 당일은 참여·수정·삭제·봇 추가 불가) · 화면 시작일 min=오늘·기본 내일·오류 문구 분리 · 마이그레이션 `20261230_d103_allow_today_start.sql`
- **방장 시작 전 방 삭제(`D-104`):** 방장 본인·`scheduled` 리그만 `delete_my_league`로 삭제(수정 화면 확인 모달, cascade) · `20261230_d104_owner_delete_league.sql`
- **6칸 참가 슬롯 그리드(`D-105`, `D-113`·`D-114` 보완):** 시작 전 리그 상세 좌측 6칸(실제 참가자 사람·봇 + 빈 자리) · 봇 `BOT`, 빈 자리 `＋ 봇 추가`, 방장 봇 칸 `× 봇 제거` · `대기중` 예정 봇 슬롯·안내 제거(D-113) · 별도 `봇 추가`·`남은 자리 채우기` 버튼 제거(빈 자리 슬롯 클릭으로 통일, D-114)
- **방 만든 뒤 방장 봇 추가(`D-106`, `D-113`·`D-114` 보완):** 방 생성 화면 봇 설정·자동 채움 없음 · 상세 대기 방에서 `add_my_bots(p_league_id, p_count)`로 추가(화면은 빈 자리 슬롯 `＋ 봇 추가` 클릭으로 `p_count=1`씩, 다중 추가 인자 유지)·`remove_my_bot(p_league_id, p_bot_user_id)`로 개별 제거(방장·시작 전·정원 6명 사람+봇 합산) · `20261230_d106_add_my_bots.sql`·`20261230_d113_pending_room_bots.sql`
- **프로필 캐릭터 6종(`D-107`):** `users.avatar_key`(기본 `bull`, `bull/bear/cat/dog/rabbit/frog`) + `set_my_avatar` RPC · `/me`에서 선택 · `20261230_d107_profile_avatars.sql` · 프로필 테이블은 `profiles`가 아니라 `users`
- **리그·카드·주문:** 자동 마감 최종 수익률은 종료일 이하 최신 기준일 종가(D-054)·조회 시 R1 계산(D-055), 주문 확인 모달(D-057), 즉시 체결 유지(D-066), 마감 취소 불가(D-067), 시작 전 이름·기간·초기 자금 수정(타임머신 기간 포함, 초기 자금 변경 시 참가자 `cash` 동기화 + '수정됨' 안내, D-059·D-079·D-085), **카드 교체 매일 `16:00 KST`(D-088)**, **FO 카드별 출현 확률(%) 공개(D-089)**, **카드 6종 사용·수신 시 16비트 도트 전체 화면 연출·8비트 효과음(`.wav` 6종)·즉시 닫기·음소거 토글(`localStorage`, D-091)** · **8비트 칩튠 BGM 5종 루프(화면별)·BO 무음·BGM·효과음 통합 음소거 토글(`localStorage`, 첫 클릭/탭 후 재생, D-092)**
- **복구 코드(`D-068·D-069·D-078`):** 1대만 유지(새 기기 연결 시 이전 기기 자동 로그아웃), 첫 발급 저장 확인 필수, `F25` 삭제, CAPTCHA 제외(D-074)
- **디자인·다국어(`D-081·D-082`):** 16비트 도트 그래픽 게임 스타일(크림·네이비·골드 팔레트) · 5개 국어(`ko/en/zh/ja/es`) 언어 변경 버튼, 고정 UI JSON 번역(DB 오류는 i18n 키로 반환)

## D-108~D-115 반영 (2026-12-30 구현·배포·실서버 검증)

- **D-108 카드 턴제 마감·일괄 정산 + 타임머신 Ready:** 공격 카드는 사용 시 예약만 저장하고 카드 하루 마감 뒤 정산한다. 일반 리그 15:00 선택·사용 마감 → 16:00 정산(크론 `/api/cron/settle-cards`), 타임머신은 하루 1/3 선택·사용 + 2/3 효과·매매, `Ready`로 다음 가상일(D-118에서 봇 자동 준비·사람 버튼만으로 남은 시간 무관 전환으로 보완). DB `tm_ready`·`card_settlements` 추가, `use_card_pending`·`settle_cards`·`settle_due_cards`·`tm_ready(_status)`·`card_use_deadline`·`card_day_deadline` 신설, `pick_cards`·`bot_cards`·`place_order_core`·`advance_tm` 교체(`20261230_d108_turn_based_cards.sql`).
- **D-109 지정 날짜 배치·중복 스킵:** `/api/cron/sync-prices?date=YYYY-MM-DD` + BO `/admin/stocks` 기준일 실행 버튼. 이미 적재된 날짜는 `skipped_duplicate`, 없는 날짜는 `no_new_data`, 형식 오류 `400 bad_date`. `apply_daily_stock_prices(date)`로 현재가 동기화(기존 `stocks` upsert NOT NULL 오류 수정). 마이그레이션 2개.
- **D-110 자동 마감:** `close_expired_leagues()`가 기간 지난 리그를 마지막 카드 하루 정산 후 `closed_at`·`closed_reason='auto'`·`final_return` 고정 저장. 매일 배치 8단계 중 자동 마감 단계(§D-108~D-111).
- **D-111 결과 공유 카드 버튼:** 마감 리그 상세에서 도트 모달 미리보기·`navigator.share`·PNG 저장. 5개 국어 13키 추가.
- **D-112 뉴스 기준일=시세 기준일 동기화:** 뉴스 수집 기준일을 그 배치의 시세 기준일(`bas_dt`, 지정 날짜 배치는 `date`)로 통일하고 검색어 `종목명 after:(D-1) before:D` + KST `pubDate==D` 필터로 최대 3건 채택한다. 중복 날짜(`skipped_duplicate`)여도 그 날짜 뉴스가 0건이면 뉴스만 보완하고, 이미 있으면 `newsStep.skipped='already_loaded'`. FO 주문 화면은 최신 시세 기준일(`latestPriceDate`)의 `stock_news`만 읽고 `baseDate === stock.baseDate`로 거르며, 뉴스 머리표·시세 출처 문구에 표시 중인 시세 기준일을 보여 준다(없으면 "관련 뉴스가 없어요."). 운영 `stock_news`의 `bas_dt='2026-12-30'` 357건 삭제 → `?date=2026-12-29` 배치로 553건(199종목) 적재, DB `mismatch=0`, FO SK하이닉스 화면 시세·뉴스 모두 `2026-12-29` 확인.
- **D-113 리그 생성 봇 자동 채움 제거 + 대기 방 봇 추가·제외:** `create_league`가 항상 `bot_fill=false`로 저장하고, 기존 대기 방(시작 전·`bots_added_at is null`)의 `bot_fill`을 정리한다(수동 추가 봇은 유지). `add_bots` 자동 합류는 새 방에 작동하지 않는다. 대기 방 6칸 슬롯에서 방장만 봇 추가(`add_my_bots`)·개별 제거(`remove_my_bot`, 봇이 아니면 `err.db.not_bot`)가 가능하고, `join_league` 정원은 사람+봇 합산으로 센다. `대기중` 예정 슬롯·안내·i18n 2키 삭제, 3키 추가(5개 국어 481키). `20261230_d113_pending_room_bots.sql`.
- **D-114 대기 방 중복 봇 버튼 제거·슬롯 클릭 통일:** 시작 전 대기 방 슬롯 그리드 아래의 별도 `봇 추가`·`남은 자리 채우기` 버튼 2개를 제거하고 빈 자리 슬롯 `＋ 봇 추가` 클릭(1명씩)만 남겼다. `add_my_bots` RPC의 `p_count` 다중 추가 인자와 `addBots(leagueId, count)` 래퍼·MockProvider `count` 인자는 유지(DB 변경·마이그레이션 없음). i18n `league.botFillAll` 삭제(5개 국어 480키, `app/src/i18n`·`assets/i18n` 바이트 동일). `docs/05`·`06`·`07`·`08`·`10_QA체크리스트.md`·`README.md`·`PROJECT.md` 동기화.
- **검증:** 실서버 400/401/`skipped_duplicate`/실제 215행 적재·현재가 이동, 자동 마감 1리그(`final_return` 0.00) 후 임시 리그 삭제, 공유 카드 PNG 1080×1920(68,996 bytes) 저장, 예약→정산→효과 적용·Ready 다음 가상일 전환, 정산 API 멱등, D-112 뉴스 553건 적재·FO 날짜 일치, D-113 대기 방 슬롯·봇 추가 2명·1명 제거·남은 1명/빈자리 4칸 확인 후 임시 리그 삭제. 자세한 표는 `docs/10_QA체크리스트.md` 부록 D·E·F.
- **D-114 검증:** `npm run build` 오류 0건, `.next/static` 번들 시크릿 0건, 5개 국어 480키·`app/src/i18n`↔`assets/i18n` 바이트 동일. 실서버 대기 방에서 별도 `봇 추가`·`남은 자리 채우기` 버튼 미노출, 빈 자리 슬롯 `＋ 봇 추가`로 봇 추가·`× 봇 제거` 동작 확인 후 임시 리그 삭제(자세한 표는 `docs/10_QA체크리스트.md` 부록 G).
- **D-115 BO 어드민 세션 30분 자동 만료:** `lib/admin/session.ts`에 `ADMIN_SESSION_MAX_AGE_MS = 30 * 60 * 1000`·`ADMIN_SESSION_MAX_AGE_SEC = 1800`·`ADMIN_SESSION_CLOCK_SKEW_MS = 60 * 1000`을 두고 `verifyAdminSessionToken`이 `loggedInAt`을 파싱해 1분 넘게 미래이거나 30분을 넘긴 세션을 `null`로 거부한다. `POST /api/admin/login` 쿠키에 `Max-Age=1800`을 붙이고, `session`·`dashboard`·`actions`·`sync` 라우트는 401과 함께 `Max-Age=0`으로 만료 쿠키를 지운다. 실연동 `live.ts`는 관리자 API 401·30초 주기/탭 복귀 세션 재확인에서 만료를 감지하면 `adminSession`을 비워 `/admin/login`으로 이동하고 "세션이 만료되었어요. 다시 로그인해 주세요." 안내를 보여 준다(로그인 화면 도움말·목업 세션 복원 검사도 30분 기준, DB 변경 없음).
- **D-115 검증:** 로컬 단위 테스트(29분 유효·31분 만료·미래 2분 거부·위조 서명 거부)와 실서버 로그인 `Set-Cookie`(`Max-Age=1800`·`HttpOnly`·`Secure`·`SameSite=lax`)·만료 쿠키 401·`Max-Age=0` 확인. 자세한 표는 `docs/10_QA체크리스트.md` 부록 H.
- **D-116 타임머신 과거 뉴스 온디맨드 수집·영구 캐싱·FO 표시:** `GET /api/leagues/[id]/news[?date=]`(Bearer 참가자 토큰, 무토큰 401·비참가자 403·타임머신 아님 400·시작 전 400 `not_started`·`tm_days`에 없는 날짜 400 `bad_date`·현재 가상일보다 뒤 400 `future_date`)가 현재 가상일(`tm_days.bas_dt`, 마감 리그는 마지막 가상일 클램프)의 테마 종목(제외 종목 뺀 최대 10개) 뉴스를 `stock_news`에서 읽고 없는 종목만 구글 뉴스 RSS(`fetchStockNewsResult`, 동시 4·4.5초·20초 예산, D-112 `after/before`+KST 필터 재사용)로 수집해 service role upsert(영구 저장)한다. 기사 0건 성공 종목은 메모리 Map 캐시(과거 24시간·오늘 30분)로 재조회를 막고, 실패는 캐시하지 않는다. FO 주문 화면 타임머신 리그는 같은 뉴스 3건 UI·기준일 배지·도트 로딩(`trade.newsLoading`, `trade.tmNoNews` 삭제, 5개 국어 480키 유지)·0건 안내를 쓰고 가상일이 바뀌면 다시 불러온다. DB 변경 없음.
- **D-116 검증:** 임시 타임머신 리그(반도체 및 디스플레이·2020-02-03부터 20거래일·1분) 실서버에서 무토큰 401·비참가자 403·일반 리그 400·미래 날짜 400 `future_date` 확인, Day 1 `2020-02-03` 첫 조회 200(1,684ms·`collected=9`·3종목 9행, KST 날짜 불일치 0)→재조회 `cached=true` `tried=0`(398ms)→다음 가상일 `2020-02-04` 새 뉴스 수집·지난 날짜 `isCurrent=false` 확인. FO 데스크톱·모바일 390px에서 기준일 배지·뉴스 3건·0건 안내 표시, 가로 넘침 0px·콘솔 오류 0건, 임시 리그 삭제 완료. 자세한 표는 `docs/10_QA체크리스트.md` 부록 K.
- **D-117 타임머신 실시간 시간 경과 출력:** `components/TmDayTimer.tsx`가 `leagues.started_at`·`tm_day_minutes`·`tm_trading_days`에서 1초 틱으로 `Day N / M`·가상 날짜·단계 배지(`1/3 카드 선택·사용`/`2/3 효과 적용·매매`)·현재 단계 남은 시간(`m:ss`)·다음 가상일까지 남은 시간(`m:ss`)·30칸 도트 프로그레스 바(1/3 눈금)·마감 임박 펄스(`dayLeft ≤ max(10초, 하루 길이의 20%)`, `motion-safe:animate-pulse`, `prefers-reduced-motion` 존중)를 보여 주고, 하루 경계(00:00)에 `onDayEnd`로 `advance_tm`을 즉시 호출한다. 리그 상세(카드 패널 앞)·종목·주문(제목 아래)의 타임머신 활성 리그에 배치. 5개 국어 `tmTimer.*` 7키 추가(487키, `assets/i18n/` 사본 동기화), DB 변경 없음.
- **D-117 검증:** 임시 타임머신 1분판(에너지·2020-02-03부터 20거래일·코드 `ZCHYT2KS`) 실서버에서 리그 상세·주문 화면 모두 `Day N/M`·단계 배지·`MM:SS`가 1초마다 감소하고 00:00 경계에서 다음 가상일(`1/3 카드 선택·사용`)로 전환, 새로고침 뒤에도 서버 `started_at` 기준으로 이어짐, 마감 임박 펄스(`pulse`)가 `prefers-reduced-motion`에서 `none`, 모바일 390px 가로 넘침 0px·콘솔 오류 0건 확인. 자세한 표는 `docs/10_QA체크리스트.md` 부록 L.
- **D-118 타임머신 다음 가상일 카드 배분·Ready 기준·정산 배지 수정:** `live.ts`의 `ensureCards` 1회 캐시(`ensuredRef`)를 없애고 `advanceTm`·`readyTm`이 상태를 다시 읽은 뒤 현재 가상일 기준일과 내 `cardState.cardDay`가 다르면 `draw_cards`를 다시 불러 새 카드 5장을 배분한다(카드 하루가 바뀌면 `selectedSlots` 초기화). `20261230_d118_tm_ready_all.sql`로 `tm_ready`·`tm_ready_status`를 교체해 `need` = 사람+봇, `ready` = 봇(자동 준비)+버튼 누른 사람으로 세고 모든 사람이 누르면 남은 시간·매매 여부와 관계없이 즉시 다음 가상일로 넘어간다. `CardEvent.drawId`를 슬롯과 매핑해 `applied` → `✓ 적용됨`, `blocked` → 방패, `expired` → `무효`, 정산 전 → `⏳ 정산 대기` 배지로 보여 준다. i18n `league.cardApplied`·`league.cardVoid` 추가·`league.readyDesc` 수정(489키).
- **D-118 검증:** 운영 리그 `7e2eb219…` 읽기 전용 SQL로 원인(Day 10에 봇 5명 카드만·내 카드 0행) 확인. 임시 1분 타임머신 리그(에너지·사람 1+봇 5)에서 Day 1 `현금 동결` 사용→정산 뒤 배지 `✓ 적용됨`, 00:00 경계 자동 전환 뒤 Day 2(`2020-02-04`) 새 카드 5장에서 `수수료 폭탄` 선택 성공, 1/3 마감 전 `🤝 준비 완료` 클릭 → `tm_ready {need:6, ready:6, advanced:true}`로 즉시 Day 3(`2020-02-05`) 전환·새 카드 선택 성공. Day 3→4 경계에서도 새 카드 배분·선택 성공, 콘솔 오류 0건, 임시 리그 삭제 완료. 자세한 표는 `docs/10_QA체크리스트.md` 부록 M.
