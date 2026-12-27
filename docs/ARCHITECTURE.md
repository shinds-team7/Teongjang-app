# 구조

앱 저장소의 폴더 구조, 요청이 지나가는 길, 배포 갈래다. 2026-10-25까지 루트 `AGENTS.md`에 있던 내용을 옮겼다. 기능별 구현 여부는 [FEATURES.md](FEATURES.md), API는 [API.md](API.md).

## 폴더

```text
backend/                  (2.x 서버와 계산 원본. 3.x에서는 기존 기록 이전 시 조회) Spring Boot 4 · Java 21 · MySQL(Flyway). 패키지별: auth, budget, category, transaction, analysis, user, coin, outfit, referral, weblink, 공통 common·config(오류 형식·보안·설정값). Flyway Java 마이그레이션은 src/main/java/db/migration (구성은 backend/README.md)
frontend/                 Expo(React Native) · Expo Router. 한 코드로 Android·iOS·웹
  src/app/                화면 경로(파일 하나 = 화면 하나). Expo Router 규칙상 경로 파일은 여기에만 둔다
  src/local/              기기 원장(3.0): 서버 계산·서비스를 옮긴 것. store(저장·되돌림)·persist(SQLCipher/localStorage)·ledger(서비스)·characterHistory(캐릭터 이력·일별 예산 집계)·budget(계산)·backup(암호화 백업)
  src/service/            화면·세션·기능별 조회와 저장 함수·웹 테스트 대역 및 오류 처리
  src/components/         공통 UI
  src/theme/, src/utils/  색·글꼴 토큰, 날짜·금액 포맷
  e2e/                    Playwright(실제 서비스 흐름, 웹 빌드의 기기 원장으로)
docs/                     API 계약, 기능 기준표, 운영 인수인계, Play 제출 자료, 결정 기록·문서 변경 이력
.github/                  Issue·PR 템플릿, CODEOWNERS
.github/workflows/        ci.yml(PR 검증), pr-rules.yml(Issue 연결·spec-change 검사), server-health.yml(운영 서버 15분 감시)
```

**의존 방향:** 공통 UI(`src/components`)는 값을 props로 받아 표시만 하고, 데이터는 서비스 쪽이 넘긴다.

**[기기 기능 직접 호출 전환](decisions/2026-12-26-local-services.md)**

오늘 예산은 화면의 `useTodayBudget()` 또는 알림 등의 `getTodayBudget()` → `local/index.ts`의 `loadTodayBudget()` → `Store.run` 안의 `Ledger.todayBudget()` 순서로 처리한다. 오류 변환과 웹 테스트 대역은 `service/api/client.ts`를 공유한다. 실제 기기에서는 경로 매칭을 하지 않는다.

**거래 수정**

`TransactionForm.tsx` → `service/recordCommands.ts`의 `updateTransaction` → `runOperation` → `runLedger` → `Store.run` 안의 `Ledger.updateTransaction`. 변경 사항을 함께 저장하고 실패하면 되돌린다. 기기는 SQLCipher DB `ledger-v3.db`, 웹은 localStorage를 사용한다.

조회 훅은 `useLoadedResource`에 조회 결과를 구분하는 키와 함수를 전달한다. 클라이언트의 경로 문자열은 오류 기록과 웹 E2E 대역에서만 사용한다. 2.x 서버 이관은 `legacyMigration.ts`에서 별도로 처리한다.

2.x까지는 `api/client.ts`가 `PATCH /api/v1/transactions/{id}`로 `backend/.../TransactionController.java` → MySQL에 저장했다. 결정: [3.0 서버 없는 앱](decisions/2026-12-16-serverless-v3.md).

## 앱과 웹사이트

3.0 앱은 서버 없이 기기에만 저장한다. 외부 웹 서버와 공유하는 서비스 키와 연동 경로는 없다.

## 배포 갈래

| 바뀐 것 | 반영 방법 |
|---|---|
| 웹(공개 페이지만: 개인정보처리방침·약관·고객지원·기록 삭제 안내·`app-version.json`) + 서버리스 함수 `/api/ai-report`(AI 답변 신고 → 운영자 Gmail, `frontend/api/`) | `main`에 머지하면 Vercel이 자동 배포 |
| 앱 JS·이미지 | EAS 원격 업데이트(새 설치 없이 반영) |
| 앱 네이티브(패키지, `app.json` 권한·아이콘·플러그인, SDK) | `app.json` `version`을 올리고 새 빌드 → Play 업로드 |
| 백엔드 | 3.0 앱은 쓰지 않는다. 2.x 운영 서버가 남아 있는 동안만 `backend/deploy/deploy.sh` |

절차와 주의점은 [HANDOFF.md](HANDOFF.md) §4·§5. EAS 빌드와 Play 테스트 트랙 제출은 AI도 실행하고, 프로덕션 출시는 운영자가 요청할 때만 한다.
