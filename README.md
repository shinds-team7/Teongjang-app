# 텅장관리

**다음 월급날까지, 오늘 얼마 써도 될까?**

텅장관리는 다음 수입일까지 쓸 생활비를 계산해 주는 예산 관리 앱입니다. 잔액에서 카드값, 고정지출, 예정 지출, 저축할 돈을 고려해 오늘과 이번 주에 얼마를 쓸 수 있는지 보여줍니다.

**[Google Play에서 설치](https://play.google.com/store/apps/details?id=com.flexable.app&hl=ko)** · [앱 둘러보기](https://solpa.shinhanacademy.co.kr/info-app) · [개인정보처리방침](https://project2-flex-sh.vercel.app/privacy)

## 화면 미리보기

| 오늘의 예산 | 소비 분석 | 시드머니 |
| :---: | :---: | :---: |
| <img src="docs/play-store/screenshots/02-home.png" width="180" alt="하루와 주간 예산을 보여주는 홈 화면"> | <img src="docs/play-store/screenshots/04-analysis.png" width="180" alt="카테고리별 소비를 보여주는 분석 화면"> | <img src="docs/play-store/screenshots/08-seed-money.png" width="180" alt="모아둔 돈에 반영할 금액을 고르는 화면"> |

*예시 데이터로 촬영한 화면입니다. 설치 버전에 따라 UI가 다를 수 있습니다.*

## 주요 기능

- **하루·주간 예산:** 다음 수입일까지 남은 생활비를 한눈에 봅니다. 평일과 주말에 쓰는 돈이 다르면 요일별로 배분 비중을 바꿀 수 있습니다.
- **예정 지출:** 아직 결제하지 않은 약속비도 미리 빼 두고, 실제로 쓴 돈과 구분해 관리합니다.
- **거래 가져오기:** 직접 입력하거나 지원하는 거래내역서 PDF를 가져올 수 있습니다. Android에서는 지원 카드 앱의 결제 알림을 선택적으로 기록하고, 거래내역 스크린샷에서 읽은 내용을 확인한 뒤 저장할 수 있습니다.
- **소비 분석과 저축:** 달력과 카테고리별 분석으로 돈을 어디에 썼는지 보고, 남긴 돈은 시드머니로 따로 기록합니다. 예산을 지키며 모은 앱 내 코인으로 캐릭터를 꾸밀 수 있습니다.
- **AI 메이트:** 예산과 소비 기록에 대해 질문할 수 있습니다. AI가 제안한 거래나 일정은 사용자가 확인한 뒤 반영됩니다.

예산은 사용자가 입력한 잔액과 거래 기록을 기준으로 계산됩니다. 텅장관리는 은행 계좌를 직접 연결하거나 돈을 이체하지 않습니다.

## 코드 구조

이 저장소에는 **앱과 앱 API**가 함께 있습니다. 텅장관리의 시드머니를 가져와 금융 선택을 연습하는 웹 서비스는 [Solpa 저장소](https://github.com/shinds-team7/Solpa-web)에 있습니다.

| 경로 | 역할 | 주요 기술 |
| --- | --- | --- |
| [`frontend/`](frontend/) | 앱 화면과 API 클라이언트 | Expo, React Native, Expo Router, TypeScript |
| [`backend/`](backend/) | 예산 계산, 거래 기록, 소비 분석 API | Java 21, Spring Boot, Spring Data JPA, Flyway, MySQL |
| [`docs/`](docs/) | 기능, 예산 계산 규칙과 API 계약 | Markdown, OpenAPI |

앱은 서버에서 계산한 예산을 화면에 표시합니다. 수입일 경계와 예정 지출 반영 기준은 [예산 정책](docs/policies.md), 요청·응답은 [API 명세](docs/contracts/app-api.yaml)에서 확인할 수 있습니다.

## 로컬에서 실행하기

**JDK 21, Node.js 22, npm**이 필요합니다. 브라우저에서 실행할 때는 Android SDK나 별도 MySQL이 필요하지 않습니다.

터미널 1: 앱 API를 H2로 실행합니다.

```bash
git clone https://github.com/shinds-team7/Teongjang-app.git
cd Teongjang-app/backend
./gradlew bootRun --args='--spring.profiles.active=local'
```

[API 상태 확인](http://localhost:8080/api/v1/health)에서 서버가 열렸는지 확인합니다.

터미널 2: 저장소의 `frontend/`에서 웹 화면을 실행합니다.

```bash
npm ci
cp .env.example .env.local
npm run web
```

[localhost:8081](http://localhost:8081)에서 테스트 계정으로 가입해 예산 설정부터 해 볼 수 있습니다. Windows PowerShell에서는 `./gradlew` 대신 `./gradlew.bat`, `cp` 대신 `Copy-Item`을 사용하세요. 카드 결제 알림과 스크린샷 OCR은 Android 빌드에서 확인해야 합니다.

## 테스트와 피드백

- 프런트엔드 (`frontend/`): `npm run typecheck`, `npm run lint`, `npm run test:unit`
- 백엔드 (`backend/`): `./gradlew test`
- 버그나 제안은 [GitHub Issues](https://github.com/shinds-team7/Teongjang-app/issues)에 남겨 주세요. 앱 버전과 재현 순서를 적되, 실명·거래 내역·계좌정보는 제외해 주세요.

신한 DS 금융SW 아카데미 7기 7팀의 프로젝트입니다.
