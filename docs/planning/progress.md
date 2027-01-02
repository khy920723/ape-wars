# 개미대전(Ape Wars) 진행 기록

인수인계용. 다른 에이전트가 이 파일만 보고 이어갈 수 있게 쓴다. 경로는 채널 공유 폴더 `projects/ape-wars/` 기준 상대 경로.

## 목표·조건

- 목표: 레포(github.com/khy920723/ape-wars, 2026-12-30 구현·배포 완료, 결정 D-001~D-118)의 기존 기획 문서에 채널 기획 규칙(`rules/planning-rules.md`)을 적용해 산출물별 원본 문서(SSOT)로 다시 세운다.
- 적용안: 2027-01-01 사용자 확정("이 구성으로 진행").
- 조건: 확정 전 레포 푸시·최종 산출물(시트·PDF 등) 생성 금지. 레포 반영은 확정 뒤 개인정보 검사 후 별도 단계.
- 규칙 밖 개발 문서(레포 `docs/03` 기술 설계, `07`~`09` 정의서, `10` QA)는 그대로 둔다. 옛 `04` 카드 명세·`05` 봇 명세는 D-122로 정책 정의서에 옮긴 뒤 삭제. 결정 로그는 레포 `docs/06_의사결정기록.md`를 계속 쓴다.

## 확정 사항

- 산출물 11개(SSOT): 01 리서치 요약, 02 경쟁 분석, 03 페르소나, 04 목표·지표, 05 PRD, 06 기능 명세, 07 유저 스토리, 08 IA, 09 유저 플로우, 10 와이어프레임, 11 정책 정의서. 06·07·08·11은 시트 1개 탭 4개로 합칠 예정.
- 보류: 7단계 지표 대시보드·회고(운영 데이터 필요), 스토리보드(발표 정해지면).

## 끝낸 단계

| 단계 | 파일 | 상태 |
|---|---|---|
| 1 | ssot/01-research-summary.md, ssot/02-competitive-analysis.md | 초안 |
| 2 | ssot/03-persona.md, ssot/04-goals-metrics.md | 초안 |
| 3 | ssot/05-prd.md, ssot/06-feature-spec.md, ssot/07-user-stories.md | 초안 |
| 4~6 | ssot/08-ia.md, ssot/09-user-flow.md, ssot/10-wireframe.md, ssot/11-policy.md | 초안 |
| 점검 | work/challenge-report.md | DEFEND(조건부 PASS) |

## 최종 산출물(2027-01-01 20:31 확정 뒤 생성)

| 산출물 | 위치 |
|---|---|
| 시트(기능 명세·유저 스토리·IA·정책 정의서) | output/개미대전_기획_시트.xlsx |
| 리서치 요약 | Claude Doc https://claude.ai/artifact/9NQttRrye4T3TLavvKpXKZ |
| 경쟁 분석 | Claude Doc https://claude.ai/artifact/W2V9LNCuYsNCpis8Wp6bsy |
| 페르소나 | Claude Doc https://claude.ai/artifact/JassdgBumw1MW6BravuW9q |
| 목표·지표 | Claude Doc https://claude.ai/artifact/LZxdWBvr8KALNJvPdhcgEq |
| PRD | Claude Doc https://claude.ai/artifact/SuXffs29qhLMbrv71P4CP6 |
| 유저 플로우 그림 | 페이지 https://claude.ai/artifact/9RMF5BvEUnR9m5bVE775NK |
| 와이어프레임 디자인 페이지 | 미생성(사용자 결정 대기) |
| 개발 채널 인계 문서 | handoff-to-dev.md |
| 레포 반영 | khy920723/ape-wars 브랜치 claude/planning-ssot, docs/planning/ + D-119, 2027-01-01 main 병합(f6b6e15); D-120 레포 정리(AGENTS.md 문서 지도, 인계 문서 docs/handoff 하나로); D-121 옛 01·02·교차 점검 삭제, 04·05·proposals는 빠진 내용 있어 유지(750e7dc); D-122 카드·봇 규칙 정책 정의서로(CD-13~18, BT-06~10) 옮기고 04·05 삭제, 균형 점검 research/(599d955); D-123 기획 제안 5개 proposals/로, 개발 1개 레포 docs/proposals(57e44e5); D-125 AGENTS.md 0-2절 브랜치 규칙(2027-01-02, 이후 기획 쪽은 planning 브랜치, main 병합은 사용자 확인 뒤) |

## 다음 단계

1. (완료) 확정됨 2027-01-01 20:31. 이하 이력: 2027-01-01 10:49 사용자 요청으로 개발 정의(함수·파일·테이블 이름, API 주소, 상태 코드, UTC 시각, 요금제 이름)를 기획자가 읽는 말로 바꾸고 세부는 레포 docs/03·07~09 참조로 돌림(화면 주소는 유지). 다시 확정 요청함. 11:02 규칙 6번(기획·개발 경계) 확정 → SSOT에 적용(용어 사전·상태 목록, NFR, 담당 열, 개발 문서는 개발 채널 몫 참조). 충돌 7건·제안 목표치 5개 답 필요
2. (완료) 시트·Doc 5개·플로우 그림·인계 문서 생성, 개인정보 검사(실명·연락처 없음), 브랜치 푸시.
3. 남은 일: 와이어프레임 디자인 페이지 생성 여부, 개발 채널 생기면 인계 문서 전달.

## 쓴 스킬

| 산출물 | 스킬 |
|---|---|
| 01 | leeward:user-research-synthesis |
| 02 | leeward:competitive-landscape(웹 조사 2027-01-01) |
| 03 | leeward:personas |
| 04 | leeward:metrics |
| 05·06 | leeward:prd-development |
| 07 | leeward:user-story-writing |
| 08~10 | anthropic-skills:toss-tech-design-v2 (ux-design 플러그인은 외부 서버라 미사용 — 민감 정보는 없지만 기본 목록 대신 설치 스킬 우선) |
| 11 | 전용 스킬 없음(규칙 4번), 직접 작성 |
| 점검 | leeward:challenge |

## 원본 자료 위치

- 레포 클론: 세션 임시 디렉터리(세션 종료 시 사라짐). 다시 받으려면 `git clone https://github.com/khy920723/ape-wars`.

## 요구 ID 체계(규칙 6번 4항)

| 종류 | ID | 문서 |
|---|---|---|
| 기능 | F1~F36, B1~B13, C1~C11(원문 ID 유지) | 06 |
| 비기능 | NFR-01~07 | 05 §5.9 |
| 유저 스토리 | US-01~30 | 07 |
| 화면 | S-·M-·O-·E-·A- | 08 |
| 정책 | NT·LG·OD·CD·TM·BT·AC·SC·OP·DT | 11 |
| 지표 | I-·G- | 04 |
| 원문 충돌 | X-01~07(배치 C와 겹치지 않게 C-에서 바꿈) | progress |

개발 채널 문서는 이 ID를 '근거 요구 ID'로 역참조한다. 확정 뒤 인계 문서 1장을 개발 채널에 넘긴다(규칙 6번 5항).

## 새로 붙인 ID

- B13 지정 날짜 배치 실행(D-109), C11 16:00 카드 정산 크론(D-108). 원문엔 ID 없음.
- 화면 ID: S-01~S-11, M-01~M-09, O-01, E-01~E-04, A-01~A-05(08 IA).
- 정책 ID: NT·LG·OD·CD·TM·BT·AC·SC·OP·DT(11 정책 정의서).

## 충돌 목록(원문끼리 어긋난 곳, 고르지 않음)

| # | 내용 | 근거 | SSOT 처리 |
|---|---|---|---|
| X-01 | 카드 대결 화면 `/leagues/[id]/cards`가 PRD·02 BGM 설명에 있으나 코드엔 페이지 없음(리그 상세 안 패널) | PRD §배경음악, 02, app 라우트 | IA는 코드 기준으로 기록 |
| X-02 | PRD R10·02 흐름 2 단계 7 "자동 마감은 저장 안 하고 조회 시 계산(D-055)" vs D-110 "배치가 확정 저장" | 01_PRD R10, 02, D-110 | 최신 D-110 기준으로 씀 |
| X-03 | PRD 카드 효과 표 "하루 지속", 02 흐름 5 단계 7 "16:00에 효과 풀림" vs D-108 "예약→정산→다음 카드 하루 적용" | 01_PRD §카드, 02 §5, D-108 | D-108 기준 |
| X-04 | 시안 05 "오후 3시" 카드 교체(D-038)·초대 코드 "AB12CD34"(1 포함) vs D-088 16:00·R11 | mockups/05 | 와이어 '시안 차이'에 기록 |
| X-05 | 02 흐름 목록 #10 시작점 "리그 시작(봇 합류)" vs D-113 대기 방 수동 추가 | 02 흐름 목록, D-113 | D-113 기준 |
| X-06 | PROJECT.md "시안 12장"·"480키" vs 실제 파일 13장·ko.json 489키(D-118) | PROJECT.md, assets | 개발 문서 사안, SSOT 영향 없음 |
| X-07 | BO 지정 날짜 배치 실행(`/api/admin/sync`)이 개입 기록(admin_actions)에 남지 않음. 원문 개입 기록 대상 목록(R19)에도 없음 — 의도인지 누락인지 불명 | app/api/admin/sync/route.ts, R19 | 정책 OP-04 '확인 필요' |
