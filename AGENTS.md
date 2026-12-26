# 공통 개발 지침(flexable-app)

텅장관리(Flex-able) 앱이다. 화면은 `frontend/`(Expo·React Native, 한 코드로 Android·iOS·웹)다. 3.0부터 앱은 서버 없이 계산·저장을 기기에서 한다(`frontend/src/local/`, [결정](docs/decisions/2026-12-16-serverless-v3.md)). `backend/`(Spring)는 2.x 운영 서버이자 기기 계산의 원본으로 남아 있다. 데스크톱 웹사이트와 시연(`/m`)은 별도 저장소 [`shinds-team7/flexable-web`](https://github.com/shinds-team7/flexable-web)이고 서버·DB·계정을 따로 쓴다. 파트별 지침은 [`frontend/AGENTS.md`](frontend/AGENTS.md)·[`backend/AGENTS.md`](backend/AGENTS.md)에 있다. 이 파일에는 무엇을 읽고 어떻게 작업할지만 적고, 제품 내용은 아래 문서에 둔다.

## 기준 문서(저장소가 유일한 기준본)

| 무엇 | 어디 |
|---|---|
| 서비스 목적·사용자·기능·범위 | [docs/PRD.md](docs/PRD.md) (기능별 화면·API·확인 방법은 [docs/FEATURES.md](docs/FEATURES.md)) |
| 계산·상태 규칙과 예시 표 | [docs/policies.md](docs/policies.md) = [tests/policy/](tests/policy/) 테스트 |
| 폴더 구조·요청 경로·배포 갈래 | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| API 계약(OpenAPI) | 앱 [docs/contracts/app-api.yaml](docs/contracts/app-api.yaml), 웹 연동 [docs/contracts/web-link-api.yaml](docs/contracts/web-link-api.yaml)(정본, 사용법 [README](docs/contracts/README.md)). 요약·동작 설명은 [docs/API.md](docs/API.md) |
| 코인·코스튬 규칙 | [docs/coin-plan.md](docs/coin-plan.md) |
| 결정 기록 | [docs/decisions/](docs/decisions/README.md) |
| 문서 변경 이력 | [docs/CHANGELOG.md](docs/CHANGELOG.md) |
| 배포·출시 현황·할 일 | [docs/HANDOFF.md](docs/HANDOFF.md) |
| 개인정보처리방침·이용약관 | [docs/play-store/](docs/play-store/README.md)(웹 공개 페이지와 같아야 한다, E2E가 검사) |
| 작업 방식 자체 | [docs/decisions/2026-10-25-dev-process.md](docs/decisions/2026-10-25-dev-process.md) |

회의·메신저에서 합의한 내용과 채팅에 붙여 넣은 기획은 PR로 저장소에 반영되기 전까지 개발 기준이 아니다. 저장소 문서와 다르면 저장소를 따르고 차이를 알린다. 시연(flexable-web `/m`)에만 있는 기능(계좌 연결, 정산, 고액 지출 자동 계획)을 서비스 기능으로 오인하지 않는다. AI 메이트·예정 지출·카드 결제 알림 자동 기록(Android, 지원 카드 앱만)은 서비스에 있고, 범위는 FEATURES "서비스"·"미구현"을 따른다.

## 작업 시작 전

- 이번 Issue의 목표·참고 자료·범위·완료 조건을 읽는다. Issue가 없으면 범위와 완료 조건부터 확인한다.
- `docs/PRD.md`에서 목적과 범위를, Issue와 관련된 `docs/policies.md` 항목과 API 계약(`docs/contracts/`)을 저장소에서 직접 읽는다.
- `docs/CHANGELOG.md` 최근 항목을 확인한다.
- 구현 전에 작업 범위, 참고한 문서, 완료 조건을 요약한다.

## 작업 중

- 문서끼리 충돌하거나 정책이 없으면 임의로 확정하지 않고 알린다.
- 작업 요청 없이 `docs/` 문서를 고치지 않는다. 기능을 추가하거나 바꾸면 `docs/FEATURES.md` 표는 같은 PR에서 고친다.
- 2.x 서버와 전환 중인 기존 경로는 `docs/contracts/*.yaml`을 따른다. 계약 변경은 먼저 알리고 타입은 `npm run gen:api`로 만든다. 기기 기능은 [직접 호출 전환 결정](docs/decisions/2026-12-26-local-services.md)에 따라 타입이 있는 함수로 연결한다. 2.x 이관 요청과 화면 이동 경로는 구분한다.
- 정책에 없는 결정은 PR의 "새로 내린 결정" 칸에 적는다. 다른 파트(앱 화면·앱 서버·웹)에 영향을 주면 `docs/decisions/`에 기록한다.
- 제품 공통 규칙:
  - **예산 금액은 기기 계산(`frontend/src/local/budget.ts`, 서버 `BudgetCalculator`를 옮긴 것)이 최종값이다.** 원 단위 정수, 나눗셈은 내림. 화면에서 따로 계산하지 않는다. 계산을 바꾸면 `docs/policies.md`·`tests/policy/*.json`과 함께 바꾸고, 기기 계산(`test/local-policy.test.cjs`)과 서버(`*PolicyTest`)가 둘 다 통과해야 한다.
  - 화면 문구는 "입력한 잔액·기록 기준 추정"으로 설명한다. "계좌 연결", "최근 6개월 거래", "소비 패턴 분석"처럼 없는 기능을 암시하는 말과 개발 용어는 쓰지 않는다.
  - 약관·개인정보처리방침을 바꾸면 `docs/play-store/*.md`와 웹 화면을 같은 PR에서 고친다(E2E가 검사).
  - 웹 서버가 부르는 `/internal/v1/web-links/*`를 바꾸면 웹 저장소(flexable-web)에도 알린다.
  - 버전은 `frontend/app.json`의 `version`이다. 새 Android 빌드의 버전 이름은 빌드 번호(versionCode)를 따른다: 37번이면 3.7.0, 38번이면 3.8.0. 빌드 전에 EAS의 다음 번호를 확인하고 맞춘다. 원격 업데이트만 할 때는 올리지 않는다. 시연 버전은 웹 저장소에서 관리한다.
  - **공개 저장소다.** 비밀번호·키·개인 계정 정보를 코드·문서·커밋에 넣지 않는다.

## 작업 완료 시

- `tests/policy/`를 포함해 바꾼 영역의 검증 명령을 돌리고 결과를 그대로 보고한다. 실기기·배포 확인은 코드 검증과 따로 적는다.
- PR 템플릿을 채운다: Issue(`Closes #번호`), 참고한 문서, 영향받는 파트, 새로 내린 결정, 검증 결과.
- 기능·수정 PR은 같은 PR에서 `docs/HANDOFF.md` "코드에는 있지만 운영에 아직 없는 것" 끝에 한 줄을 더한다: 무엇이 바뀌었는지, PR 번호, 반영 방법(원격 업데이트·새 빌드·서버 배포), 배포 순서 제약. 위쪽 "남은 일 한눈에" 요약은 고치지 않는다(PR끼리 충돌을 줄이려고).
- 끝난 항목 지우기, 배포·실기기 확인 결과 적기처럼 `docs/HANDOFF.md`만 고칠 때는 PR 없이 `main`에 바로 커밋·push한다(`main` 규칙을 우회할 권한이 있는 계정만 가능, push 때 나오는 "Bypassed rule violations" 경고는 정상). 커밋에 `HANDOFF.md` 말고 다른 파일이 하나라도 있으면 바로 올리지 않고 PR로 한다. 새 기능 줄 추가는 위처럼 그 기능 PR에서 한다.
- 기준 문서·지침(`AGENTS.md`)·결정 기록을 바꾼 PR에는 `spec-change` 라벨을 붙이고 `docs/CHANGELOG.md`에 한 줄을 더한다. CI(`pr-rules`)가 검사한다.
- 브랜치는 `<GitHub 아이디>/<종류>-<내용>`(예: `SXXNHU/fix-dow-ui`), 커밋은 `feat(frontend): 한국어 요약` 형식이다. `main`에서 따서 PR로 머지하고, CI가 실패한 PR은 머지하지 않는다.

## `spec-change` PR이 병합되면

작업 브랜치를 최신 `main`에 rebase하고 CI를 확인한다. 그다음 AI 세션을 새로 시작한다. 진행 중인 세션을 이어 가야 하면 "`docs/CHANGELOG.md`의 최신 항목을 읽고, 변경된 문서를 확인해서 현재 구현과 테스트에 필요한 변경을 먼저 정리해줘"라고 요청한다.

## 검증 명령

Node 22, Java 21. PR마다 GitHub Actions(`.github/workflows/ci.yml`)가 모두 다시 돌린다(E2E는 백엔드 없이 정적 웹 빌드만).

```bash
# 프론트엔드 (frontend/)
npm ci
npm run check:api                          # 프론트 타입이 docs/contracts/app-api.yaml과 같은지
npx tsc --noEmit
npx expo lint
npm run test:unit                          # 단위 테스트(test/*.test.cjs, 기기 계산의 정책 예시 포함)
EXPO_PUBLIC_WEB_APP=1 npx expo export -p web   # E2E용 웹 빌드(앱 화면 전체). 배포 웹은 공개 페이지만
npx playwright test                        # 웹 빌드(dist)를 8081에 띄운 뒤(npx serve -s dist -l 8081)

# 백엔드 (backend/)
./gradlew test                             # 계약(ContractTest)·정책(*PolicyTest) 테스트 포함
```

로컬 실행은 [README](README.md) "로컬에서 실행"을 본다.

## 하지 않는 것

- 운영 DB 접속·수정, 서버 `.env`·JWT 비밀키 변경
- 운영자 요청 없는 프로덕션 출시(Play 프로덕션 트랙 승격, production 채널 원격 업데이트 게시, 서버 `deploy.sh`). EAS 빌드와 Play 테스트 트랙(내부·비공개) 제출은 AI도 실행한다(2026-12-16 운영자 결정)
- `frontend/ios/`, `frontend/android/` 직접 편집(자동 생성 폴더)
