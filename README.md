# 🐜 개미대전 (Ape Wars)

친구·지인(최대 6명)이 실제 상장사 일별 종가로 겨루는 **16비트 도트 그래픽 모의투자 + 카드 대결 웹 게임**입니다.

> 가상 자금으로 진행하는 모의투자 게임이며, 실시간 시세가 아닌 전 영업일 종가 기준으로 운영됩니다.

---

## 주요 화면 시안 (16비트 도트 그래픽)

![리그 상세 · 수익률 랭킹 · 오늘의 카드](assets/mockups/05-pixel-web-league-ranking-cards.png)
![종목 · 주문 · 관련 뉴스 상위 3개](assets/mockups/06-pixel-web-stock-order-news.png)

---

## 핵심 기능 및 실행 영역

![개미대전 3대 실행 영역 연결 순서](assets/mockups/13-3-platforms-flow.png)

### 1. Vercel 고유 기능

- **정적/앱 호스팅 & CDN:** GitHub `main` 푸시 시 Next.js를 자동 빌드·배포하고, 전 세계 CDN으로 HTML/JS 번들을 빠르게 내려줍니다. HTTPS 인증서와 도메인(`ape-wars.vercel.app`) 연결도 자동으로 처리합니다.
- **Serverless API 라우트:** 상시 서버 없이 요청이 올 때만 `/api/admin/*`, `/api/share/*`, `/api/leagues/[id]/history`를 실행합니다. 브라우저에 노출하면 안 되는 비밀 키 작업만 여기서 맡습니다.
- **Cron Scheduler:** `vercel.json`(`0 5 * * *` UTC) 설정에 맞춰 매일 `14:00 KST`에 `/api/cron/sync-prices`를 자동 호출합니다. 별도 배치 서버나 리눅스 crontab 없이 스케줄을 유지합니다.
- **환경 변수 금고:** `ADMIN_PASSWORD`, `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, 공공데이터 키를 서버 전용으로 보관합니다. 클라이언트 JS 번들에는 섞이지 않게 분리합니다.

### 2. Supabase 고유 기능

- **Supabase Auth (익명 JWT):** 브라우저 요청을 받아 익명 유저용 `access_token`과 `refresh_token`을 발급하고 갱신합니다. 직접 로그인 서버나 토큰 서명 로직을 짤 필요 없이 인증을 위임합니다.
- **PostgreSQL 영속 DB:** `22개 테이블 · 160개 컬럼`과 `35만+ 행`의 과거 종가·당일 뉴스를 저장하는 핵심 데이터베이스입니다. `user_devices`, `orders`, `card_draws` 같은 게임 상태 전체가 여기 쌓입니다.
- **RPC 함수 (서버 내 SQL 로직):** `create_profile`, `link_device`, `draw_cards`, `use_card`처럼 여러 테이블을 동시에 고치는 처리를 DB 안에서 원자적으로 실행합니다. 중간 실패 시 자동 롤백되고 레이스 컨디션·치팅을 막습니다.
- **RLS (행 단위 보안):** JWT 안의 `auth.uid()`를 DB가 직접 확인해 "내 데이터·내 참가 방·내 카드만 접근"을 강제합니다. 프론트에서 남의 ID로 요청해도 DB 단에서 바로 차단합니다.

### 3. 브라우저 고유 기능 (코드로 호출)

- **`localStorage` / 쿠키 저장소:** FO의 익명 JWT·언어·음소거 설정은 `localStorage`에, BO의 `HttpOnly` 세션 쿠키는 브라우저 쿠키 저장소에 보관합니다. 새로고침·재방문 때도 같은 유저 상태가 유지됩니다.
- **`Fetch API` & 이벤트 (`visibilitychange`):** `live.ts`가 최초 진입·페이지 이동·탭 복귀·버튼 클릭마다 `loadFromDb()`와 API 호출을 비동기로 실행합니다. 전체 새로고침 없이 데이터만 받아 React 상태만 교체합니다.
- **DOM / React SPA 렌더링:** 받은 JSON 데이터를 화면 컴포넌트로 조립해 깜빡임 없이 라우트를 전환합니다. 대부분의 게임 화면이 이 방식으로 브라우저에서 그려집니다.
- **Web Audio & Canvas API:** 화면별 8비트 BGM·효과음 재생(페이드인/아웃·음소거)과 사계절 눈/빗물 물리 효과를 브라우저에서 직접 그립니다. 서버 부하 없이 부드러운 게임 손맛을 냅니다.

---

## 기술 스택

| 영역 | 기술 | 선택 이유 |
| --- | --- | --- |
| 프론트·서버 | Next.js (App Router · TypeScript) | FO · BO · 배치 API를 프로젝트 1개로 통합 관리 |
| DB · 인증 | Supabase (PostgreSQL · 익명 로그인 · RLS, 서울 `ap-northeast-2`) | 무료 플랜, 시세·뉴스 영구 저장, DB 함수·RLS로 잔고 조작 차단 |
| 배포 · 배치 | Vercel Hobby (서울 `icn1`) + Vercel Cron | Git 자동 배포, 하루 1회(`14:00 KST`, `05:00 UTC`) 배치 자동 실행 |
| 시세 데이터 | 금융위원회_주식시세정보 `V3` (공공데이터포털) | 무료·실호출 검증 완료, 일 1회 호출로 KOSPI 934종목 수집 |
| 뉴스 데이터 | 구글 뉴스 RSS | 인증키 불필요, 종목명 상위 제목 3개 수집 |

---

## 폴더 구조

```text
.
├── README.md                  # 프로젝트 요약 (현재 문서)
├── PROJECT.md                 # 프로젝트 개요 및 확정 기준 요약
├── docs/                      # 기획 · 설계 · 명세 · 의사결정 기록
│   ├── 01_PRD.md
│   ├── 02_유저플로우.md
│   ├── 03_기술설계.md
│   ├── 04_카드대결명세.md
│   ├── 05_봇참가자명세.md
│   ├── 06_의사결정기록.md      # D-001 ~ D-107 (확정 97·대체됨 10)
│   ├── 07_테이블정의서.md      # 테이블 22개·뷰 2개·RLS·RPC 46개 정의
│   ├── 08_데이터정의서.md      # 용어·코드/상태값·계산식·외부 매핑·보관·i18n 정의
│   ├── 09_공통코드정의서.md    # 공통코드 14그룹·69코드(AVATAR_KEY 포함)
│   ├── 10_QA체크리스트.md      # FO·BO·배치 QA 219+건 체크리스트
│   ├── proposals/             # 미확정 고도화 제안 초안(공개·비공개 방, 카드 집중공격 밸런스, 불편사항 신고 등)
│   └── 전체정독-교차점검-2026-12-29.md
├── assets/
│   ├── mockups/               # 모바일 · PC · 도트 그래픽 시안 (01~12)
│   ├── audio/                 # BGM 5종 + 효과음 6종
│   ├── data/                  # KOSPI 마스터·테마·종목 시드 CSV
│   └── i18n/                  # 5개 국어 사전 사본(456키 — 앱 사전과 동기화, 2026-12-30)
└── app/                       # Next.js 앱(FO·BO·API·Supabase schema/migrations)
```

---

## 현재 상태 및 진행 순서

- [x] 기획 · 유저 플로우 · 기술 설계 · 카드/봇 명세 정리
- [x] 금융위원회_주식시세정보 `V3` 및 구글 뉴스 RSS 실호출 검증
- [x] 7개 문서 전체 정독 · 교차 점검 및 `D-001 ~ D-107` 확정 (열린 질문 0건)
- [x] 16비트 도트 그래픽 시안 확정
- [x] **1단계:** Next.js 도트 그래픽 화면 구현 (하드코딩 폴백 데이터, D-096)
- [x] **2단계:** Supabase 스키마·RLS·RPC 연동 (schema.sql + migrations D-101~D-107 적용)
- [x] **3단계:** Vercel 배포(`https://ape-wars.vercel.app`, `icn1`)·하루 1회 크론(`/api/cron/sync-prices`, `0 5 * * *`)·BO API·실서버 QA 완료
- [x] **4단계(마무리 배치):** 크론 6단계 연결(봇 합류·봇 매매·시세·뉴스·일별 지표·만료 정리) · `/api/share/[leagueId]` 결과 공유 카드 API · `/api/leagues/[id]/history` · i18n 정리·사본 동기화 (`03` §31)
- [x] **5단계(통합테스트 QA 2회):** BO 대시보드 실연동(`GET /api/admin/dashboard` — `admin_dashboard` RPC·최근 `admin_actions`·전체 리그 목록·수집 기록 표시) · 타임머신 `draw_cards` 교착 수정(`leagues` `FOR SHARE`, `20261230_fix_draw_cards_lock.sql`) · 실데이터 공유 카드 PNG 확인 · QA 2회 루프 완주 (`03` §32, `10_QA체크리스트.md` 부록 C)
- [ ] 남은 것: 공유 카드 FO 화면 버튼·미리보기 연결, 최종 수동 배치 실데이터 1회 테스트(`14:00 KST` 크론 확인)

---

## 협업 도구

- 기획 정리 · 문서 동기화 · 시안/BGM 제작 · GitHub 업로드는 **Pickle Cloud AI Agent**와 함께 진행했습니다.
