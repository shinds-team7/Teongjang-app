# Flex-able 텅장관리 — Frontend

Expo(React Native) + Expo Router. 한 코드로 Android·iOS·웹을 빌드한다.

- **3.x 앱**은 가입 없이 기기에서 예산을 계산하고 거래를 저장한다. 2.x 기록을 가져올 때는 `src/service/legacyMigration.ts`가 이전 서버를 조회한다.
- **시연**: 이 저장소에서 뺐다(2026-10-19). 웹사이트 저장소 [`shinds-team7/flexable-web`](https://github.com/shinds-team7/flexable-web)의 `mobile-demo/`, 주소 `https://flexable-web-delta.vercel.app/m`

기능별 구현 여부는 [`../docs/FEATURES.md`](../docs/FEATURES.md), 작업 규칙은 [`../AGENTS.md`](../AGENTS.md)와 [`AGENTS.md`](AGENTS.md)(Expo).

## 실행

```bash
cd frontend
npm ci
EXPO_PUBLIC_WEB_APP=1 npm run web  # Bash에서 앱 화면 실행
npm start          # 개발 서버. 날짜 선택기 같은 네이티브 모듈은 Expo Go가 아니라 개발 빌드에서 확인
npm run build:web  # 정적 웹 빌드 → dist/
npm run typecheck
npm run lint
```

앱 화면은 백엔드 없이 실행한다. PowerShell에서는 `$env:EXPO_PUBLIC_WEB_APP="1"` 설정 후 `npm run web`을 실행한다. 공개 웹 빌드에서는 이 변수를 해제한다.

E2E는 개발 서버를 종료한 뒤 아래 순서로 실행한다. PowerShell에서는 위 환경 변수를 설정한 상태에서 첫 줄의 `npm run build:web`부터 실행한다.

```bash
EXPO_PUBLIC_WEB_APP=1 npm run build:web
npx -y serve@14.2.6 -s dist -l 8081
# 다른 터미널에서 frontend 폴더로 이동한 뒤 실행
npx playwright test
```

`EXPO_PUBLIC_` 값은 번들에 그대로 들어가므로 비밀값을 넣지 않는다.

> 패키지 추가는 `npx expo install <pkg>` 로 (SDK 호환 버전 자동 선택). 검증 명령은 [공통 지침](../AGENTS.md) 참고

## 폴더 구조

```
src/
  app/           # 화면 경로(파일 = 화면). (service)/ 탭·거래·카테고리, onboarding/, 공개 페이지
  service/       # 화면·세션·기능별 조회와 저장·오류 처리
  local/         # 기기 원장·예산 계산·저장·백업
  components/    # 공통 UI (ui.tsx, Toast, CharacterStage, TodayHeroView, Donut ...)
  theme/         # 색상·폰트 토큰
  utils/         # 날짜·금액 포맷
e2e/             # Playwright — 실제 서비스 흐름
```

## 시연

시연(예시 데이터, 계좌 연결·AI 분석 같은 미구현 기능 포함)은 2026-10-19에 웹사이트 저장소 [`shinds-team7/flexable-web`](https://github.com/shinds-team7/flexable-web)로 옮겼다.

## 배포 (Vercel)

Vercel 프로젝트의 **Root Directory = `frontend`**. `vercel.json` 설정대로 빌드한다(Build: `npx expo export -p web`, Output: `dist`, SPA rewrite). `main`에 머지하면 자동 배포된다.

`vercel.json`의 redirect는 옛 시연 주소(`/demo/*`와 그 전의 `/plan`, `/tx/:id` 등)를 새 웹사이트의 `/m/...`로 넘기는 임시(307) 호환이다. 남겨 둔 이유는 [`../docs/FEATURES.md`](../docs/FEATURES.md) "호환 경로 결정 기록".

앱 빌드·원격 업데이트는 [`../docs/HANDOFF.md`](../docs/HANDOFF.md) §4-2.
