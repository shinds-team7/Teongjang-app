# 3.0 서버 없는 앱: 계산·저장을 기기로 옮김

- 날짜: 2026-12-16 · 결정한 사람: 운영자(강선후) · 관련: 3.0 통합(#431~#454), 단독 운영 결정([2026-12-16-independent-app](2026-12-16-independent-app.md))
- 영향: 앱 화면 / 앱 서버 / (웹은 영향 없음, 이미 분리)

## 결정

1. 3.0 앱은 서버를 부르지 않는다. 가입·로그인·소셜 로그인·로그아웃·추천 코드·웹 연동·앱 오류 기록 전송을 없앤다.
2. 서버의 계산과 저장을 기기로 옮긴다(`frontend/src/local/`). 화면은 전처럼 `api("/budget/today")` 등을 부르고, `src/service/api/client.ts`가 같은 경로를 기기 원장(`local/router.ts`)으로 처리해 [app-api.yaml](../contracts/app-api.yaml)과 같은 모양으로 답한다.
   - 예산·요일 비중·캐릭터 점수: `local/budget.ts`가 `BudgetCalculator`·`DayWeights`·`CharacterScore`를 그대로 옮겼다. 원 단위 정수, 나눗셈 내림, 요일 비중은 Java `BigDecimal`(DECIMAL128)과 같은 반올림(`local/decimal.ts`).
   - 거래·카테고리·예정 지출·모은 돈·고정지출·수입 자동 기록·코인·코스튬: `local/ledger.ts`가 서버 서비스를 옮겼다.
   - 같음 확인: `tests/policy/*.json`의 모든 예시를 기기 계산으로도 돌린다(`frontend/test/local-policy.test.cjs`, `local-ledger.test.cjs`). 2026-12-16 로컬 서버(H2)와 26개 경로의 응답 모양을 대조해 같았다.
3. 저장: Android·iOS는 SQLCipher로 암호화한 SQLite(`ledger-v3.db`, 키는 SecureStore), 웹은 localStorage. 요청 하나는 한 번에 저장하고, 저장에 실패하면 메모리도 되돌린다(`local/store.ts`).
4. 기기를 옮기는 방법은 암호화 백업 파일 하나다(`local/backup.ts`: PBKDF2 60만 회 + AES-256-GCM, 형식 `TJL3`). 계정 삭제는 [마이 → 모든 기록 지우기](기기 전체 삭제)로 바꾼다. 공개 `/delete-account`는 안내 페이지가 된다.
5. 서버가 있어야 하는 AI 메이트(Gemini)·음성 입력(AI 일정 제안)·거래내역서 PDF 등록은 3.0에서 쉰다. 누르면 "업데이트 중이에요" 안내만 띄운다. 화면 코드는 남겨 두고, 서버 없이 쓸 방법이 정해지면 다시 연다.
6. 보상형 광고는 광고 SDK의 보상 이벤트를 받으면 기기에서 10코인을 적립한다(기기 전용 `POST /coins/ad-reward`, 하루 3번·같은 요청 id 한 번). 구글 SSV 콜백과 광고 요청의 회원 번호는 쓰지 않는다.
7. `backend/`와 계약 파일은 저장소에 그대로 둔다. 2.x 운영 서버가 남아 있는 동안의 기준이자 기기 계산의 원본이다. 백엔드 CI(`./gradlew test`, `ContractTest`)는 계속 돌린다.

## 이유

- 사용자가 "서버 없애는 최종버전으로 바로 진행"을 택했다(12-16). 서버 운영비·운영 부담을 없애고, 기록을 기기에만 두어 개인정보 처리를 줄인다.
- 서버 응답 모양을 그대로 흉내 내면 화면 코드를 거의 고치지 않고 옮길 수 있다. 정책 예시 JSON을 기기 계산에도 돌려 계산이 바뀌지 않았음을 보증한다.

## 2.x 회원 기록 이전(같은 날 추가 결정)

- 2.x를 쓰던 휴대폰에서 3.0을 처음 열면, 휴대폰에 남은 2.x 로그인 토큰으로 기존 서버에서 그 계정을 한 번 읽어 기기 원장에 넣고 토큰을 지운다(자동 이전만. 로그인 화면은 되살리지 않는다). 기기에 이미 3.0 기록이 있으면 하지 않는다. 토큰이 만료(30일)됐거나 앱을 다시 설치한 사람은 옮겨지지 않는다.
- 기존 서버는 2026-12-30까지 켜 두고 그날 DB와 백업을 삭제한다(운영자 결정, 30일 전 공지는 하지 않음).
- 웹 앱은 없앤다. 배포 웹은 스토어가 요구하는 공개 페이지만 연다. E2E는 `EXPO_PUBLIC_WEB_APP=1` 빌드로 웹에서 앱 화면을 돌린다.
- EAS 빌드와 Play 테스트 트랙 제출은 AI도 실행한다. 프로덕션 출시는 운영자가 요청할 때만 한다.

## 하지 않는 것(이번 결정 밖)

- 기기 원장 시제품(#445~#454)의 결제 수단·즐겨찾기·매월 반복·분류 한도·CSV 열 매핑. 계약에 없는 필드라 옮기지 않았다. 코드는 커밋 `db033b8`에 남아 있다.

## 바뀌는 것(문서·코드·설정)

- 코드: `frontend/src/local/*`(새로), `service/api/client.ts`, `service/Session.tsx`, `app/index.tsx`(가입 없는 시작 화면), `service/BackupScreen.tsx`, `service/UpdatingNotice.tsx`, 로그인·OAuth·웹 연동 화면 삭제, `app.json` `useSQLCipher`(iOS 포함).
- 테스트: 단위 테스트(local-policy·local-ledger·local-backup·api-session), E2E는 백엔드 없이 정적 웹 빌드만으로 돈다(CI e2e job에서 백엔드 제거). 웹 E2E의 고정 응답은 웹 전용 `globalThis.__flexableE2EApi`로 넣는다.
- 문서: AGENTS(예산 최종값 규칙·검증 명령), PRD, FEATURES, ARCHITECTURE, API, 개인정보처리방침·이용약관(`docs/play-store/*.md` = `service/legal.ts`), Play 제출 자료, HANDOFF, CHANGELOG.
