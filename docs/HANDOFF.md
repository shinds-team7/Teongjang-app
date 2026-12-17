# 인수인계 — 텅장관리 앱 (Play 프로덕션 2.1.0)

마지막 갱신 2026-11-27(맨 위 표만, 서버 이전 결과는 미기록). 이 문서는 **지금 상태와 남은 일**만 적는다. 끝난 작업의 상세 기록(게시 그룹 ID, 날짜별 로그, 실기기 확인 내역)은 `git log`·PR·[`CHANGELOG.md`](CHANGELOG.md)에 있다(11-07 원격 업데이트 기록이 다 있는 판은 커밋 `ffa6903`). 기능별 현재 동작은 [`FEATURES.md`](FEATURES.md).

**코드 병합과 운영 반영은 다르다.** 배포(서버 `deploy.sh`, EAS 게시·빌드 제출, Play 업로드)는 사람이 직접 한다.
**저장소는 공개(PUBLIC)다.** 비밀값(키 파일, 비밀번호), 개인 계정 경위, 사용자 이메일은 여기에 적지 않는다.

## 1. 지금 상태

| 영역 | 상태 |
|---|---|
| 코드 | `main`에 iPhone 첫 버전 준비(#395)와 낡은 코드·문서 정리(#397)까지 병합. 앱 버전 2.1.0. 서버 배포본과 EC2 복귀(아래 "최우선") 결과는 이 표에 아직 반영하지 않았다 |
| iPhone | App Store 첫 제출 준비 코드 병합 단계. Apple Developer 등록, EAS iOS 빌드, TestFlight 확인, 심사 입력은 사람이 한다([`ios-release.md`](ios-release.md)) |
| 최신 원격 업데이트 | production **runtime 2.1.0 그룹 `d5d481d1-9fb5-44bc-b94b-803033e41d8f`**(11-27 승격, preview `074bd8e3`·소스 `bb03ad8`에서 republish, #395·#397 포함. 그 전 11-22 `24a0c6df`). 실기기 적용은 별도 |
| 현재 운영 앱 | **Play 프로덕션 2.1.0(versionCode 26)**, EAS `44e9bc0a`(소스 `910367a`). 11-14 사용자 출시 확인, `minVersion` 2.1.0(PR #375) |
| 마이크 권한 경고 | 1.8.0부터 `RECORD_AUDIO` 때문에 Play가 마이크 없는 기기 약 20종을 지원하지 않는다고 경고한다. 영향이 작아 그대로 둔다(11-07 사용자 결정). 고치려면 `android.hardware.microphone`을 `required="false"`로 선언하는 config plugin과 새 빌드 |
| 서버 | **11-10 13:20 KST 아카데미 VM 배포 완료**, 소스 `d1fce4b`(#344 병합본 `3db9737`과 backend 동일). V28 누적 7일 이상 출석자의 outfit-06 누락 복구·V29 시드머니 총액 정정 적용. 기존 보상·기록 유지, EC2 중계·비밀값 변경 없음 |
| 서버 배포 검증 | 11-10 13:15 KST DB 백업·gzip 무결성 확인, 기존 JAR 보관. 로컬 백엔드 **192개 통과(정책·계약·마이그레이션·동시 정정 포함, 실패·오류·건너뜀 0)**, 프론트 타입·린트·API 타입 일치·단위 113개·고유 브라우저 시나리오 26개 통과. #344 PR 전체 CI 통과 후 배포, 병합본 `3db9737` main CI도 통과. V28→V29 적용 성공·기동 로그, API/DB healthy·내부/외부 health 전부 UP, 로컬/서버 JAR SHA-256 `7cb28fd407d85f51ee88c7a8846fadafe4dc3072ae7eb11ec925e2629a1d954f` 일치. 새 총액 API 무인증 401 확인. 운영 사용자별 소유권 직접 조회·실제 총액 수정·실기기는 미확인 |
| 웹 | 앱 웹 `project2-flex-sh.vercel.app`은 #344 자동 배포 완료(총액 API·잠금 이미지 연결 확인). 별도 데스크톱 웹 `flexable-web-delta.vercel.app`은 #384(`9653d32`) 자동 배포 완료, 실제 운영 JS에서 ADJUSTMENT·총액 정정 표시 확인. 웹 서버는 기존 구현이 음수 차액·10자 종류를 수용하여 별도 배포 없음 |
| 감시·CI | 서버 감시 15분 간격(`server-health.yml`), PR마다 백엔드·프론트·E2E. 오류 기록(`error_events`)은 서버 배포 뒤부터 쌓이고, 보는 법은 [`error-logs.md`](error-logs.md) |
| Play | **2.0.1(versionCode 24) 업데이트 완료(11-11, 사용자 확인)**. 지원 중단 API·R8 최적화 항목은 권장 조치로 표시됨. 데이터 보안 양식 반영 완료(11-08, 사용자): AI 메이트 메시지(기타 사용자 제작 콘텐츠), 마이크 권한, 앱 정보 및 성능 → 진단 |

## 2. 다음 할 일 (순서대로, 모두 사람)

**최우선 — 아카데미 VM → EC2 복귀**([`server-migration.md`](server-migration.md) §8-2 A~E, 그다음 §8-3)

- **기한: 아카데미 VM이 꺼지기 전.** owner 추정으로 VM은 **11-24(화)까지** 살아 있다. VM이 꺼지면 운영 DB를 옮길 수 없고 되돌릴 곳도 없다
- **아카데미 네트워크 안의 PC에서만 할 수 있다**(VM SSH가 내부망 전용). 그 PC에 이 저장소 최신 `main`(PR #380 포함), JDK 21, `~/.ssh/sh-flex.pem`, `academy`·`flex-ec2` SSH 별칭이 있어야 한다
- **우선순위: 앱이 메인이다.** A(t3.small·탄력적 IP·DuckDNS) → B(덤프·복원·행 수 비교·기동) → C(확인)를 먼저 끝낸다. 웹(E)은 앱 확인 뒤, **11-24 면접까지만 살아 있으면 된다**(메모리가 모자라면 웹을 먼저 끈다, §8-1). 문제가 크면 D(되돌리기)
- 앱·웹 이전이 끝나고 문제가 없으면 VM 종료 전에 §8-3 정리(백업 cron 제거·DB 볼륨·`/opt/flexable` 삭제). 끝나면 이 항목과 §3 "서버·인프라"의 복귀 줄을 지우고 전환 시각·실측 메모리를 적는다

**11-16(월) 할 일 — 2.1.0 출시(11-14 세션에서 정함)**

1. ~~**서버 배포**~~ 완료(11-16 11:29 KST, #376 V30 포함, 9·11MB 업로드가 프록시를 지나 앱 서버까지 가는 것 확인): #362 거래내역서 PDF API(업로드 한도 10MB), #364 음성 일정 시간 초과 수정, #368 거래내역서 KB국민은행 형식, 결제 취소 쌍 빼기. 운영 앞단 프록시가 10MB 업로드를 막지 않는지 확인. EC2 복귀(§3 서버·인프라) 일정과 겹치면 복귀한 서버에 배포한다
2. **Play 2.1.0 업로드**: 11-14 15시에 다시 받은 AAB `flexable-2.1.0-vc26.aab`(EAS `44e9bc0a`, versionCode 26, 소스 `910367a`, SHA-256 `abfc76a4…8916f1`)를 올린다. #366 예정 지출 상세·#367 개발자용 알림 원문 확인(운영 앱에서는 숨김) 포함. 먼저 받은 vc25(`2a398509`)는 쓰지 않는다. 출시 노트는 Play Console에서 작성(저장소에 남기지 않기로 함). 서버 배포 뒤에 출시 — **11-14 사용자가 Play에 업로드함**(출시는 서버 배포 뒤)
3. ~~**최소 지원 버전 2.1.0으로 상향**~~ 완료(PR #375, 11-14 사용자 2.1.0 Play 출시 확인, 공개 `/app-version.json` `minVersion: 2.1.0` 확인): 2.1.0 게시·업데이트를 확인한 뒤 `frontend/public/app-version.json`의 `android.minVersion`(#353 때와 같은 방식, PR)
4. ~~runtime 2.1.0 원격 업데이트~~ **필요 없음**: vc26 빌드(소스 `910367a`)에 #364 앱 쪽·#366·#367이 모두 들어 있고, 그 뒤 앱 코드 변경은 타입 파일뿐이다. preview 그룹 `d37dc991`은 승격하지 않는다
5. **실기기 확인**: 온보딩 PDF 선택(#378 원격 업데이트 받은 뒤)·비밀번호 모달·저장 건수, 펼친 상시 알림의 이번 주 금액, 음성 "다음주 금요일 데이트 3만원"이 30초 안에 제안 카드로 오는지

1.9.0 실기기 확인 17항목은 11-08에 모두 끝났고 관련 이슈(#256·#212·#211·#209·#203·#191·#181)도 닫았다. Play 데이터 보안 양식도 11-08 반영.

| 순서 | 할 일 | 완료 기준·주의 |
|---|---|---|
| 1 | **2.0.0 설치·원격 업데이트 실기기 확인** | Play Console 게시 완료 확인(11-09). 기기 설치 버전을 확인하고 앱을 켜 둔 뒤 완전히 종료·재실행한다. Lv.2~6 영상 재생·최고 단계별 상점 해금 확인. 원격 파일 다운로드 검증과 실기기 재생 확인은 별개다 **11-10 미해결: Play 설치 2.0.0 Android 기기에서 앱을 두 번 재실행해도 #336·#340·#342 변경(마이 상시 알림 스위치 등)이 안 보임.** EAS 통계(`npx eas-cli@latest update:insights <그룹>`)상 최신 production 그룹 실행 0~1명, 크래시·실패 0. 서버는 production/2.0.0/android 요청에 새 업데이트를 내려줌. 빌드 `819bfa79`는 production 채널·런타임 2.0.0이고 네이티브 파일 변경 없음. 다음: 캐시 삭제·네트워크 변경 후 재확인, 안 되면 새 production 빌드(versionCode 올려 Play 제출). 13:22 KST 새 그룹 `1d90e9b1` 게시·72개 파일 검증 완료, 이 그룹의 실기기 적용은 재확인 필요 |
| 2 | **배포된 서버 기능 실기기 확인** | 광고 30초 초과 시 +20코인, AI 메이트 일정 금액 예측 확인. 오류 보고 API 검증 경로와 Flyway V23 생성은 확인했으나 실제 앱 오류 수집·저장·30일 정리는 아직 미확인 |
| 3 | **2.0.0 상시 알림·아이콘 실기기 확인**(#311, Issue #312) | 알림 모양, 거래 저장·예산 변경 때 금액 갱신, 자정 갱신, 앱을 닫은 채 신한 SOL페이 승인 알림이 오면 임시 차감, Android 13 권한·14 밀어서 지우기, 새 아이콘·스플래시 선명도 확인 |
| 4 | **웹 연동 시드머니 운영 응답 확인**(서비스 키 필요) | 웹은 `EXTRA` 처리를 끝냈다(11-08 웹 회신). 가짜 테스트 계정 연동 후 운영 응답의 `entries`·`startedOn`, 키 없이 401인지 확인. 운영 전체 흐름은 아직 미확인([`web-seed-entries-handoff.md`](web-seed-entries-handoff.md)) |
| 5 | **이번 원격 업데이트·서버 변경 실기기 확인**(#318·#320·#322·#324·#328·#329·#331·#336·#340·#342) | 출석 보상표·굴비 고양이 코스튬·상점 해금 정렬, 홈 카드·가이드, 분석·카테고리 드래그, 온보딩, 마이 상시 알림 스위치, 스크린샷 날짜 선택·저장 후 복귀, 키보드 재열기, Gemini 수입 등록/수정·월 수입 설정 부분 변경 확인. 실제 저장은 사용자의 [반영] 뒤에만 이루어지는지 확인. RECORD는 배포 주 기존 비중 유지·다음 월요일 갱신 확인 |

## 3. 그 다음 할 일

### 출시·Play Console
- [ ] **스토어 자세한 설명의 AI 메이트 전송처를 "OpenAI" → "Google(Gemini API)"로 고치기**(Play Console, 문구는 `play-store/README.md` §2). 금융 기능 선언(§3.7)·문의 줄·알림 권한(§3.8)은 11-08 확인 완료

### iPhone 첫 출시(#395, 절차 [`ios-release.md`](ios-release.md))
- [ ] **iPhone Release CI 결과 확인**: #395는 시뮬레이터 실행 검사가 끝나기 전에 병합했다(사용자 결정, 11-27). 기기용 Release 빌드는 통과, 시뮬레이터 빌드가 약 40분 걸려 제한을 120분으로 늘렸다. Actions "iPhone Release"를 main에서 `workflow_dispatch`로 돌려 통과를 확인하고, 실패하면 고친다
- [ ] Apple Developer 팀에서 Bundle ID `com.flexable.app` 확인 → App Store Connect에 앱 등록(한국어, 이름 텅장관리)
- [ ] EAS production 환경 `EXPO_PUBLIC_API_URL`이 운영 HTTPS 주소인지 확인 → `npx eas-cli@latest build --platform ios --profile production`(첫 빌드에서 팀·인증서 선택) → `eas submit`으로 TestFlight
- [ ] TestFlight 실기기 확인(ios-release.md "TestFlight 확인" 목록: 가입·예산·기록·분석·PDF·알림·AI 메이트 동의·계정 삭제, Android 전용 기능이 안 보이는지)
- [ ] 심사 전용 이메일 계정에 가상 데이터 준비, 스크린샷 캡처, 스토어 문구·App Privacy·연령 등급 입력(ios-release.md 표) → 심사 제출
- [ ] 출시 뒤 이 묶음을 지우고 §1 표 "iPhone" 줄을 버전·출시일로 바꾼다

### 서버·인프라
- [ ] **서버 이전 결과 기록**: 11-27 기준 저장소에 EC2 복귀 완료 여부·전환 시각이 없다. 끝났으면 §1 표 "코드"·"서버" 줄, §2 "최우선", README 구성도(지금 "MySQL (RDS)")를 함께 고친다
- [ ] **EC2 로컬 DB로 복귀 → 아카데미 VM 정리**: 위 §2 "최우선" 항목으로 옮김(기한 VM 종료 전, 11-24 추정). 복귀 뒤에는 이 PC에서 `backend/deploy/deploy.sh`로 배포할 수 있다. 개인정보처리방침 백업 문구 손보기(§9). 복귀 때 `error_events`(V23)도 함께 옮긴다(30일 보관이라 비워도 된다)
- [ ] 작업 PC 홈의 `ec2.env`·`academy.env`(비밀값)는 비밀번호 관리자로 옮기고 지운다. 되돌림용 `dump-final.sql.gz`(EC2 `~`, 작업 PC `~`)도 지운다
- [ ] 도메인 구매 → 서버 `API_DOMAIN`, `frontend/.env.production`, EAS 환경변수 `EXPO_PUBLIC_API_URL`(preview·production) 변경 → 재빌드 또는 원격 업데이트. EC2 탄력적 IP 할당(지금은 인스턴스를 멈추면 IP가 바뀜)

### 제품·기능
- [ ] 결정 대기: 홈 "Lv.1 새싹" 배지·말풍선을 넣을지(#123에서 뺌, 게이지는 기존 유지)
- [ ] Gemini API 유료 등급 전환(Google AI Studio에서 결제 연결, 나중에). 새 키를 만들면 서버 `.env`의 `GEMINI_API_KEY`를 바꾸고 `docker compose up -d`
- [ ] 2028 공휴일은 천문연구원 자료로 넣었다(#299). 2027년 6월쯤 2028 월력요항이 나오면 대조하고 임시공휴일을 더한다
- [ ] 앱 안 코인 결제는 붙이지 않는다. 붙이기로 하면 약관 제2조 4항, 통신판매업 신고, 사업자 정보 표시, 환불 규정을 함께 손본다

### 법률·문서
- [ ] Expo 항목별 보관 기간 문의(expo.dev/contact), 개인정보처리시스템 접근 기록 1년 보관 방식
- [ ] `docs/contracts/app-api.yaml`의 `GET /budget/day-weights` 요약에 남은 "부를 때마다 어제까지 기록으로 다시 낸다"를 정책 §5·11-10 결정의 월요일 적용 비중과 구분해 정정 필요. 응답 형식은 기존 계약 유지; 이번에는 배포 현황만 갱신

## 4. 코드에는 있지만 운영에 아직 없는 것

기능·수정 PR은 같은 PR에서 이 목록 끝에 한 줄을 더한다(무엇이 바뀌었는지, PR 번호, 반영 방법, 배포 순서 제약). 서버 배포가 끝나면 해당 줄을 지운다(이 파일만 고치는 변경은 PR 없이 `main`에 바로, [AGENTS.md](../AGENTS.md) "작업 완료 시").

**서버**: 11-10 13:20 KST #344 배포·V29 적용 완료. 내부·외부 health 전부 UP. 현재 main에서 확인된 서버 미배포 항목 없음.

**앱**: 11-10 13:22 KST #344까지 2.0.0 production 그룹 `1d90e9b1-2b27-42e0-9614-f01be557914b`(소스 `3db9737`) 게시 완료. 출석 보상·잠금 고양이·시드머니 두 항목/총액 수정/도움말·AI 배분 버튼·OCR 잔액 비교 개선 포함. 실제 manifest와 72개 파일 해시 검증 완료. 웹 #384 호환 반영 → 앱 서버 V28·V29 → 앱 게시 순서로 진행. 실제 기기 적용·기능 확인은 2번 목록에 남김.

온보딩 [거래내역서 PDF 등록]은 #327 전까지 **준비 중 안내**이며, 이번 사용자 요청 범위인 최신 코드 전체 게시에 포함했다. PDF 등록 기능이 배포된 것은 아니다.

- [x] 스플래시 자동 숨김 방지 진입점 보강(#346): 11-10 14:17 KST 앱 2.0.0 production 게시 완료(`37af50b3`), 72개 파일 무결성 확인. 타입·린트·단위 114개·Android/웹 export 및 PR 전체 CI(E2E 61개, 정책·계약 포함) 통과. 이후에도 사용자가 0.1초 노출을 확인해 이 변경만으로는 부족했으며, 아래 #347에서 앱 시작 화면을 직접 표시하도록 보완.
- 11-10 사용자 확인: #344 시드머니의 '반영한 돈' 문구 변경이 앱에도 적용됨. 최신 OTA가 전혀 적용되지 않는다는 이전 추정은 철회. 스플래시는 약 0.1초만 보인다는 별도 보고(#345)이며 #346 적용 뒤 재확인 필요.

- [x] 스플래시 앱 시작 화면 1초 보장·신규 가입 500코인(#347, PR #348): 11-10 17:49 KST production OTA 게시(`79ff9686`, update `01a1c4a5`, runtime 2.0.0); manifest의 앱 번들·자산 74개 모두 SHA-256 확인. OTA 뒤 academy 서버에 main `5ab28ed` 배포, DB 마이그레이션 없음, JAR SHA-256 `667803566c34b5a6095735999aeb24861e9bfc92d07b10ccf55d129b37806b62`, 컨테이너·공개 health 모두 UP. Android release 에뮬레이터 오프라인 cold start 녹화(30fps)에서 파란 시작 화면 38프레임 연속, 약 1.27초 확인. 사용자 개인 실기기 재확인은 남음.
- [ ] 스플래시·게이지, 내역·분석 전환, AI 메이트·음성 입력, 상시 알림 개선(PR #350): 11-10 Android 2.0.0 production 원격 업데이트 `e0385c2e`(소스 `5028570`) 게시·조회 확인. JS 화면·권한 요청 반영, 서버 배포 순서 제약 없음. 알림 네이티브 화면은 아래 2.0.1 빌드의 Play 등록·설치 후 적용되며, 실기기 확인은 남음
- [ ] Android 2.0.1 네이티브 상시 알림 빌드(PR #352): EAS production AAB `ee86358b`(versionCode 24, 소스 `fbf7a1e`) 빌드 성공·로컬 다운로드 SHA-256 `4AB20CB64639970822A5D108410ADAFC54AD27AE5EB296182DF930812673E1C7` 확인. 11-11 사용자 업데이트 완료 확인. PR #350의 중복 그림 제거·흰색 금액·펼친 이번 주 예산 포함. Android 실기기 동작 확인은 남음. 서버 배포 순서 제약 없음
- 11-11 서버 반영 점검: 최신 main `634268f`의 backend는 배포 소스 `5ab28ed`와 동일. academy 운영 JAR SHA-256 `667803566c34b5a6095735999aeb24861e9bfc92d07b10ccf55d129b37806b62`가 기존 배포 기록과 일치하고 API·DB 컨테이너 healthy, 공개 `/actuator/health`의 모든 항목 UP 확인. 추가 서버 배포 없음.
- [x] 최소 지원 버전 2.0.1 상향(PR #353): 11-11 사용자 출시 확인·상향 요청에 따라 병합(`72c85d3`), Vercel 운영 배포 성공·공개 `/app-version.json`의 `android.minVersion: 2.0.1` 확인. 로컬 타입·린트·단위 118개 및 PR CI 전체(백엔드 정책·계약, Android 모듈, 웹 빌드·E2E 63개) 통과. 서버 배포·DB 변경·새 앱 빌드 불필요. Android 실기기 업데이트 창은 별도 미확인.

- [ ] 2.0.1 상시 알림 복구·기본 꺼짐·가이드 2단계 추가(PR #354): 펼친 알림의 지원하지 않는 View 구분선을 수정하고 실제 RemoteViews 읽기 회귀 검증 추가. 기존 2.0.1은 JS 원격 업데이트로 접힌 알림만 사용해 복구하며, 펼친 주간 금액은 수정된 네이티브 앱의 새 버전 빌드·Play 배포 뒤 사용. 저장된 선택이 없으면 상시 알림 기본 꺼짐, 직접 켤 때 권한 요청, 기존 직접 선택은 보존. 홈 가이드 끝에 신한카드 자동 기록·상시 알림 추가. 서버 배포·DB 변경 없음. 11-11 09:38 KST runtime 2.0.1 production 원격 게시 완료(그룹 `857a966a`, 소스 `1898351`), 실제 manifest·번들/자산 74개 SHA-256·운영 API 주소 검증 완료. 로컬 타입·린트·단위 126개, Android 테스트 11개, PR 전체 CI·E2E 63개 통과. 새 네이티브 버전 빌드·Play 배포와 사용자 실기기 적용 확인은 남음.
- [ ] 음성·AI 메이트 수입 제안 도구 호출 강화(#357, PR #358): "오늘 용돈 3만원 받았어"에 AI가 도구 없이 "아래 버튼을 눌러"라고만 답해 [반영] 카드가 안 뜨던 문제. 수입 규칙을 일정과 같은 강도(반드시 propose_income 호출, 버튼 언급 금지)로 시스템 지시에 넣고 수입 카테고리 이름 제공. 반영: 서버 배포(`deploy.sh`), DB 변경·앱 업데이트 없음, 배포 순서 제약 없음. 11-13 14:08 KST 서버 배포 완료(health UP). 실기기 음성 확인 필요.
- [ ] 음성·AI 메이트 지출 기록 제안("식비로 14000원 빼줘"가 앱 화면 안내만 나오던 문제): propose_expense 도구와 `EXPENSE_TRANSACTION` 액션 추가(계약 `accepts`에 EXPENSE). 반영: 서버 배포(`deploy.sh`) **먼저**, 그다음 Android production 원격 업데이트(JS만, 새 빌드 없음). DB 변경 없음. 옛 앱은 EXPENSE를 알리지 않아 영향 없음. (PR #361) 11-13 15:25 KST 서버 배포 완료(백업 `flexable-20261113-1524`, JAR SHA-256 `287fa4ea…a2bb` 서버·로컬 일치, health UP), 같은 날 Android production 원격 업데이트 그룹 `bcc72f62`(소스 `06b48fc`) 게시. 실기기 음성 확인 필요.
- [ ] 내역 달력·목록에 예정 지출 "예정" 표시(#359, PR #360): 음성·AI 메이트·달력에서 등록한 예정 지출이 달력 칸(주황 "예정 금액")과 전체·지출 목록("예정" 줄)에 보임. 지출 합계에는 넣지 않음. 반영: 앱 원격 업데이트(JS만), 서버 변경 없음, 배포 순서 제약 없음. 11-12 runtime 2.0.1 preview 게시(그룹 `799fc96e-3723-47af-a907-7e851622b2b9`, 소스 `b13bbc7`). 11-13 production 승격(그룹 `1b44fba3-2861-488c-a056-56e0339498e2`, runtime 2.0.1). 실기기 확인 남음.
- [ ] 거래내역서 PDF 등록(#327, PR #362): 온보딩 [거래내역서 PDF 등록] → PDF 선택 → 비밀번호 모달 → 서버가 신한은행 거래내역조회를 읽어 모두 저장. 반영: 서버 배포(`deploy.sh`, DB 변경 없음, 업로드 한도 10MB) **먼저**, 그다음 앱 **2.1.0 새 빌드**(`expo-document-picker` 네이티브 추가, 버전을 2.1.0으로 올림 — 이후 2.0.1 운영 앱용 원격 업데이트는 이 PR 이전 커밋에서 따로 게시). 운영 앞단(academy) 프록시에 업로드 크기 제한이 있으면 10MB 이상으로 맞춰야 한다. 개인정보처리방침 추가 개정(5)은 11-14 공고·시행(사용자 결정, 병합 시 웹 Vercel로 공개). Android 실기기 PDF 선택·업로드 확인 필요. 11-14 EAS production AAB `2a398509`(2.1.0, versionCode 25, 소스 `f78960f`) 빌드 성공 — #352·#354 상시 알림 네이티브 수정 포함, #364(음성 일정 시간 초과)의 앱 쪽 수정은 미포함(2.1.0 출시 뒤 원격 업데이트). Play 제출·서버 배포는 아직. 11-16 11:29 KST 서버 배포 완료(백업 `flexable-20261116-1128`, 이전 JAR `app.jar.before-v30-20261116`, JAR SHA-256 `4738a430…944c` 서버·로컬 일치, 내부·공개 health UP). 앱 업로드는 #378 원격 업데이트 전까지 연결 오류로 실패했다.
- [ ] 음성 일정 등록이 한참 걸리다 실패하는 문제(#363, PR #364): 일정 제안은 Gemini를 두 번(일정 추출 + 안내 문장) 부르는데 합계 상한이 없어 앱 40초 제한을 넘을 수 있었다. 안내 문장은 남은 시간(요청 전체 30초, 문장 최대 6초) 안에서만 쓰고 늦으면 서버 기본 문장, Gemini 읽기 제한 30→20초, 과부하(429·500·503)를 5초 안에 받으면 한 번 재시도. 앱은 시간 초과를 "응답이 늦어지고 있어요"로 안내하고 오류 기록(`TIMEOUT`, status 0)에 남긴다. 반영: 서버 배포(`deploy.sh`, DB 변경 없음)만으로 핵심 수정 적용, 앱 문구·시간 초과 기록은 runtime 2.1.0 원격 업데이트(2.1.0 출시 뒤). 실제 지연 원인은 운영 서버 로그 `AI 메이트 응답 실패`·`일정 안내 문장` 경고로 확인 필요. 11-16 11:29 KST 서버 배포 완료(백업 `flexable-20261116-1128`, 이전 JAR `app.jar.before-v30-20261116`, JAR SHA-256 `4738a430…944c` 서버·로컬 일치, 내부·공개 health UP)
- [ ] 예정 지출 상세 화면 분리(PR #366): 내역의 "예정" 줄·등록 화면 [수정]이 새 등록 화면 대신 `/scheduled-expenses/[id]` 상세로 가서 저장된 금액·내용을 채워 보여 주고 수정·삭제. 반영: 앱 원격 업데이트(JS만), 서버 변경 없음. main은 2.1.0이라 runtime 2.1.0 원격 업데이트(2.1.0 출시 뒤 §2-4)에 함께 나간다. 11-14 runtime 2.1.0 preview 게시(그룹 `d37dc991-5898-4f73-b6de-9d2d65179609`, 소스 `c0a726d`). 실기기 확인 필요
- [ ] 개발자용 알림 원문 확인·카드 앱 수집 대상 지정(PR #367, Issue #334): preview·development 빌드에서만 마이 "앱 버전" 7번 → 알림 원문 확인. 네이티브 변경이라 **2.1.0 새 빌드에 포함**: 11-14 production AAB `44e9bc0a`(vc26)·preview APK `1e19ef8b`(소스 `910367a`) 빌드 완료. 운영 앱에서는 메뉴가 열리지 않고 수집 대상은 신한 그대로. 원문은 preview APK를 개발자 기기에 설치해 모은다. 서버 변경 없음
- [ ] 거래내역서 PDF KB국민은행 형식 추가(PR #368): 서버만 바뀜(`deploy.sh`, DB 변경 없음). 앱 2.1.0의 PDF 등록 화면 그대로 KB 파일도 받는다. 11-16 11:29 KST 서버 배포 완료(백업 `flexable-20261116-1128`, 이전 JAR `app.jar.before-v30-20261116`, JAR SHA-256 `4738a430…944c` 서버·로컬 일치, 내부·공개 health UP). 실제 KB 6개월치 PDF로 로컬 확인(791건, 잔액 전 구간 연결). 실기기 업로드 확인 필요
- [x] 거래내역서 결제 취소 쌍 빼기(PR #369): 출금 뒤 31일 안 같은 적요·내용·금액 입금은 둘 다 저장 안 함(KB 실제 파일 15쌍). 서버만 바뀜(`deploy.sh`, DB 변경 없음), 11-16 11:29 KST 서버 배포 완료(백업 `flexable-20261116-1128`, 이전 JAR `app.jar.before-v30-20261116`, JAR SHA-256 `4738a430…944c` 서버·로컬 일치, 내부·공개 health UP). 이미 가져온 거래는 그대로
- [ ] 삼성·현대·KB국민·롯데 카드 알림 파서(PR #370, Issue #334): 조사 자료 SMS 형식 기준. 개발자 원문 확인 화면에서 결과만 보여 주고 자동 기록에는 아직 안 씀. 반영: 원격 업데이트(JS만, preview로 개발자 APK에), 서버 변경 없음. 11-14 runtime 2.1.0 preview 게시(그룹 `39804058-982f-4838-a531-a6663c7bff92`, 소스 `7f108ee`). 운영 앱은 동작 변화 없어 production 승격 불필요. 자동 기록에 켜려면 카드 앱 패키지명 확인 + 개인정보처리방침·동의 문구 수정 PR
- [ ] 삼성·현대·KB국민·롯데 카드 알림 자동 기록 켜기(PR #371): 패키지명은 Play 앱 기준(실기기 확인 전), 방침 추가 개정(5)에 대상 카드 앱 추가, 기능 이름 "카드 자동 기록". 반영: 원격 업데이트(2.1.0 runtime, 방침 웹 페이지는 웹 배포와 같이), 서버 변경 없음. 롯데 "승인" 없는 한 줄 형식은 다음 새 빌드(네이티브 1차 거름 수정)부터. 실제 알림이 오면 개발자 원문 확인에서 패키지명·파서 결과 확인. 11-14 runtime 2.1.0 preview 게시(그룹 `b7234ec1-877d-419f-9f79-868037e84ca8`). 11-14 사용자가 production 승격(그룹 `2630d968-6048-4fa9-b7ee-fc83cb3706a7`, runtime 2.1.0). 2.1.0 Play 출시 뒤 팀원 실기기 확인 남음
- [ ] 카드 자동 기록 확인 목록의 [가려서 공유](PR #372): 읽지 못한 카드 알림을 이름·카드번호 가린 원문으로 보여 주고 공유 시트로 보냄(실제 알림 형식 수집용). 반영: 원격 업데이트(runtime 2.1.0), 서버 변경 없음. 11-14 preview 게시(그룹 `a4344637-b7ea-4ee8-872c-6116cde5d2a0`), production 승격은 사용자가 실행
- [ ] 내역 달력 금액 전체 표시·수입 위·월 선택 창(PR #374): "1000만" 대신 "+10,000,000원"처럼 표시, 길면 글자 축소, 수입(+)이 지출(-) 위, 위 "2026년 11월"을 누르면 [월 선택하기] 창. 반영: 원격 업데이트(runtime 2.1.0), 서버 변경 없음. 11-14 preview 게시(그룹 `5a4b4005-516b-4b7c-b179-212d8af7c067`, 소스 `31c94b4`, #371·#372 포함), production 승격은 사용자가 실행
- [ ] 최소 지원 버전 2.1.0 상향·내역 월 제목 ▼ 제거(PR #375): 11-14 사용자 2.1.0 Play 출시 확인 후. `app-version.json`은 병합 시 Vercel 배포로 바로 적용(2.0.x에 업데이트 창), 화면은 원격 업데이트(runtime 2.1.0). 11-14 preview 게시(그룹 `9d4fd785-6e22-433e-884e-b0dd16d85eb0`, 소스 `b3bac04`, #371·#372·#374 포함). 11-14 사용자가 production 승격(그룹 `0f2256b7-5eb8-41ca-abb2-1bf85411139d`, runtime 2.1.0). 실기기 확인 남음
- [ ] 기본 카테고리 개편·이름으로 카테고리 추정(PR #376): 지출 12·수입 6, 기존 사용자는 V30이 이름 변경·추가(고정지출은 남김), 스크린샷·거래내역서·카드 자동 기록이 같은 키워드 표로 분류. 반영: **서버 배포 먼저**(V30, 실제 MySQL에서는 미검증이니 배포 뒤 카테고리 목록 확인), 그다음 앱 원격 업데이트(runtime 2.1.0) 11-14 preview 게시(그룹 `db8b41fe-f6b2-436e-922a-6dedd22ada84`, 소스 `748dd82`, #376·#377 포함). 11-14 production 게시(그룹 `8ff75b7d-7327-4745-8853-3e91e2de7ae2`, 소스 `748dd82`) — 서버보다 앱이 먼저 나갔다. 11-16 11:29 KST 서버 배포 완료(백업 `flexable-20261116-1128`, 이전 JAR `app.jar.before-v30-20261116`, JAR SHA-256 `4738a430…944c` 서버·로컬 일치, 내부·공개 health UP), Flyway V30 적용(0.17초) 확인. 로그인한 앱에서 카테고리 목록 확인 필요.
- [ ] NH pay(NH농협카드) 결제 알림 자동 기록(PR #377): `nh.smart.nhallonepay`를 수집 대상에 더하고 농협 승인 형식(줄 끝 마침표·누적금액)을 읽는다. 카카오뱅크는 은행 앱이라 넣지 않고 개발자용 원문 확인으로만 모은다. 앱 원격 업데이트로 반영(2.1.0 네이티브가 `setSources`를 지원), 서버 배포 순서 제약 없음. "승인" 없이 "일시불"만 있는 알림은 다음 새 빌드부터 받는다. 개인정보처리방침 추가 개정(6) 웹 반영은 Vercel 배포로. 실제 NH pay 푸시 원문·패키지명은 미확인. 11-14 preview 게시(그룹 `db8b41fe-f6b2-436e-922a-6dedd22ada84`, 소스 `748dd82`, #376·#377 포함), 11-14 production 게시(그룹 `8ff75b7d-7327-4745-8853-3e91e2de7ae2`).
- [ ] 거래내역서 PDF 업로드가 앱에서 "연결이 불안정해요"로 실패하던 문제: Expo 57 전역 fetch(`expo/fetch`)가 RN식 `{ uri, name, type }` 파트를 "Unsupported FormDataPart implementation"으로 거부해 요청이 서버에 가지도 않았다. `expo-file-system` `File`로 실어 보낸다(`statementForm.ts`, 실제 expo 변환기로 단위 테스트). 반영: 앱 원격 업데이트(runtime 2.1.0, JS만), 서버 변경·배포 순서 제약 없음. 실기기 업로드 확인 필요. (PR #378) 11-16 preview 게시(그룹 `e3b0ab74-8860-4b31-bf8f-0f3bb9625c51`, 소스 `f42036f`) 뒤 production 승격(그룹 `61fd0702-7cc0-4af0-b77e-00b92258365c`, update `01a1e27c-39b8…`, runtime 2.1.0), 공개 manifest가 새 update를 주는 것 확인. 직전 production 그룹은 `8ff75b7d`.
- [ ] Play vitals 메모리 권장 조치(#381, PR #382): 거래내역 스크린샷 OCR이 사진을 `inSampleSize`로 줄여 디코딩(짧은 변 1080px 이상 유지, 좌표는 원본 크기로 환산)하고, release R8을 `proguard-android-optimize.txt`로 바꿔 최적화를 켬(`plugins/withR8Optimize.js`). 반영: **새 빌드**(네이티브 변경, 원격 업데이트로는 안 나감). 서버 변경 없음, 배포 순서 제약 없음. R8 최적화는 리플렉션 쓰는 라이브러리에서 문제가 날 수 있으니 새 빌드 뒤 실기기에서 OCR·광고·알림·음성 인식 확인 필요. 11-20 EAS preview APK `947fb8fc`(소스 `8aefa8d`) 빌드 성공 — R8 최적화 release 빌드 통과. 11-20 EAS production AAB `308c8e5b`(2.1.0, versionCode 27, 소스 `363176e`) 빌드 완료, Play 업로드는 사용자가 직접
- [ ] EC2 복귀(로컬 MySQL)·같은 EC2에 웹(PR #380): `backend/deploy/` compose에 MySQL 8.4·Caddy 호스트 네트워크(앱 + `WEB_DOMAIN` → 127.0.0.1:8081 웹 nginx), `deploy.sh --upload-only`, 백업 cron 7일. 반영: 서버 배포(사람, [server-migration §8-2](server-migration.md) A→B→C 순서, 아카데미 PC에서). **순서 제약**: A(t3.small·탄력적 IP·DuckDNS)를 먼저, DB 복원(B-4) 전에는 api를 띄우지 않는다, 웹은 앱 확인 뒤(웹 compose가 `127.0.0.1:8081`·`mem_limit`을 지킨 뒤). 앱 새 빌드·원격 업데이트 없음
- [ ] 음성·AI 메이트 지출 기록 카테고리 추정(#383, PR #385): "스타벅스 5천원 썼어"처럼 카테고리를 말하지 않거나 목록에 없는 이름이면 되묻지 않고 제목으로 추정(`CategoryGuess`, 없으면 기타), 금액이 없을 때만 되묻는다. 지시문에 말투·상대 날짜·한글 금액 예시 추가. 앱은 음성 인식 힌트 단어와 + 시트 안내 문구만 바뀜. 반영: 서버 배포(`deploy.sh`, DB 변경 없음)로 핵심 수정, 앱은 원격 업데이트(JS만). 배포 순서 제약 없음. 실기기 음성 확인 필요 11-20 runtime 2.1.0 preview 게시(그룹 `ac26604d-aeb5-4b03-9c1d-3790ccadfec0`, 소스 `20921d7`, #385·#386 포함). 11-22 production 승격(그룹 `24a0c6df-6c95-44db-bdf4-42bb001e2661`, preview `e4ddccaa`에서 republish).
- [ ] 스크린샷 가져오기 다른 은행·카드 앱 지원(#384, PR #386): 토스·카카오 전용 규칙으로 거래를 못 찾으면 일반 규칙("원" 붙은 금액 행 + 내용 + 날짜)으로 읽고, 연도 있는 날짜·"11/14 12:30" 날짜를 읽는다. 합계·잔액 카드는 제외, 방향을 모르면 확인을 받는다. 반영: 앱 원격 업데이트(JS만), 서버 변경 없음. 실기기에서 신한·KB·카드 앱 스크린샷 확인 필요 11-20 runtime 2.1.0 preview 게시(그룹 `ac26604d-aeb5-4b03-9c1d-3790ccadfec0`, 소스 `20921d7`, #385·#386 포함). 11-22 production 승격(그룹 `24a0c6df-6c95-44db-bdf4-42bb001e2661`, preview `e4ddccaa`에서 republish).
- [ ] 내역 필터 전환 성능(#388, PR #389): [전체·지출·수입]을 넘길 때 달력·다른 쪽 목록을 다시 그리지 않게 memo. 화면 변화 없음. 반영: 앱 원격 업데이트(JS만), 서버 변경 없음. 11-20 runtime 2.1.0 preview 게시(그룹 `46e8e1e8-11b2-49e1-8d2d-75187f77568b`, 소스 `76d814d`, #385·#386 포함) 11-22 production 승격(그룹 `24a0c6df-6c95-44db-bdf4-42bb001e2661`, preview `e4ddccaa`에서 republish).
- [ ] AI 메이트 서버 정리(#390, PR #391): ChatService에서 모델 호출 스레드·일정 제안을 분리하고 카테고리를 요청당 한 번만 조회. API·문구 변화 없음. 반영: 다음 서버 배포(`deploy.sh`, DB 변경 없음)에 함께, 앱 변경 없음.
- [ ] 스크린샷 가져오기 금액 칸 방향 낱말(#392, PR #393): 일반 규칙에서 "출금 5,000원"·"입금30,000원"·"승인취소 7,000원"을 금액과 방향으로 읽는다. 반영: 앱 원격 업데이트(JS만), 서버 변경 없음. 실기기에서 신한·농협 거래내역 스크린샷 확인 필요 11-22 runtime 2.1.0 preview 게시(그룹 `e4ddccaa-7d62-4bf6-b7ad-c8ab558e8e2d`, 소스 `301eae4`, #385·#386·#389·#393 포함) 11-22 production 승격(그룹 `24a0c6df-6c95-44db-bdf4-42bb001e2661`, preview `e4ddccaa`에서 republish).
- [ ] iPhone 첫 출시(#394, PR #395). 공개 개인정보처리방침·이용약관을 먼저 반영한 뒤 iOS 새 빌드 → TestFlight 실기기 확인 → App Store 심사. 서버 배포 순서 제약 없음. [제출 절차](ios-release.md) 11-27 Android runtime 2.1.0 preview 게시(그룹 `074bd8e3-5677-4278-a6e8-edcd55a1e704`, 소스 `bb03ad8`, #397 포함). Android는 약관 문구만 바뀜. 11-27 production 승격(그룹 `d5d481d1-9fb5-44bc-b94b-803033e41d8f`, preview `074bd8e3`에서 republish)
- [ ] 수입일 자동 기록(#399, PR #400 → #403에서 자동 기록으로 바꿈): 수입일이 되면 예정 수입액을 그 수입일의 수입 거래("월 수입")로 자동 기록(policies §11). 반영: **서버 배포만**(`deploy.sh`, DB V31·V32). 앱 코드는 #400 전과 같다. 12-02 preview 그룹 `1819b981`에는 #400의 질문 카드가 들어 있으니 **승격하지 말고**, #403 병합 뒤 main에서 preview를 다시 게시했다(12-02 그룹 `42e11fb4-8526-4973-bb97-e04fa5af219e`, 소스 `35534b7`, #400 전 앱과 같은 코드라 production 승격은 필요 없음). 반영: DB V31·V32. 배포 뒤 첫 조회 때 가장 최근 수입일(12-01 등) 하나가 생긴다. 단 예정 수입액이 0이거나, 잔액을 그 수입일 당일·이후에 입력했거나, 그 주기에 같은 금액 수입을 이미 기록한 사용자는 생기지 않는다
- [ ] 거래내역서 PDF 거절 이유 로그(#401, PR #402): 형식 미인식·거절 때 이유와 줄 모양(한글→가, 영문→a, 숫자→9)만 서버 로그에 남김. 반영: 다음 서버 배포(`deploy.sh`, DB 변경 없음), 앱 변경 없음. 배포 뒤 신한 PDF를 다시 올려 `docker logs`에서 `Statement rejected`·`Statement format not recognized`를 찾는다

- [ ] AI 메이트 일정 확인 문구와 반영 카드 동기화(#409, PR #410). 일정 제안 없이 확인을 요청하면 서버가 제안을 다시 요청한다. 반영은 서버 배포, 앱 업데이트나 DB 마이그레이션 순서 제약 없음.

- [ ] #450 앱 단독 EC2 배포 구성. 서버 이전 시 앱 도메인만 사용. 중계 해제 및 DB 복원·대조 후 API 기동. 웹 이전 제외.

- 3.0 초안 PR(#406·#408·#431~#449·#451~#454)은 모두 #456에 합쳐 병합하거나 닫았다(12-16). 그 기능의 출시 확인은 아래 #456 한 줄로 한다.
- [ ] #456 3.0 서버 없는 앱(기기 원장·암호화 백업·가입 제거·AI 메이트/PDF 업데이트 중 안내). **새 Android 빌드 필요**(3.0.0, `useSQLCipher`·runtimeVersion 변경이라 2.x 설치본에 원격 업데이트로 가지 않음). 순서: 내부/비공개 테스트 트랙 빌드 → 실기기에서 첫 시작·기록·재시작·백업 저장·다른 기기 복원·모든 기록 지우기·카드 알림 자동 기록·광고 보상 확인 → 프로덕션. 그다음 2.x 서버 종료 30일 전 공지(약관 제6조) → 종료일에 서버 DB 삭제. AdMob 콘솔 SSV 콜백 URL은 서버 종료 때 비운다. iOS는 이 출시와 분리해 보류한다(아직 App Store 미출시, 12-16 사용자 결정). 위 #445~#454 시제품 항목은 이 PR이 대체한다.

- [ ] #457 2.x 기록 자동 이전·웹 공개 페이지만·배포 규칙 변경. 3.0 첫 실행 때 남은 2.x 토큰으로 기존 서버에서 계정을 옮긴다. **새 Android 빌드(#456과 같은 3.0.0 빌드에 포함)**. 기존 서버는 2026-12-30까지 유지 후 DB·백업 삭제, 그 전에 3.0 프로덕션 출시가 끝나야 사용자가 옮길 수 있다. 실기기: 2.x 설치·로그인 상태에서 테스트 트랙 3.0으로 업데이트 → 첫 실행에 기록이 그대로 보이는지, 비행기 모드 첫 실행에 [다시 시도] 안내. 웹은 병합 즉시 공개 페이지만 남는다.

- [ ] #458 Android `READ_MEDIA_IMAGES` 권한 제거(`expo-screen-capture`가 넣던 것, Play "사진 및 동영상 권한" 신고 대상). **새 Android 빌드 3.0.0(29)**: 내부 테스트에 28 대신 이 빌드를 올린다. 실기기: 앱 잠금 켠 상태에서 화면 캡처가 막히는지, 스크린샷 가져오기가 시스템 사진 선택 도구로 열리는지.
- [ ] #459 3.0 최종 검토 이전·백업 보호, 예산 건너뛰기, 간편 설정, 홈 오늘 지출·하루 예산 통합, + 버튼이 바로 여는 거래 기록 화면(빠른 입력 칩·입력 중 이탈 확인), 달력 금액 잘림·빈 내역 기록 버튼, 리포트 비교 하나로 정리, 예산 없는 마이 메뉴·기록 알림, 한 줄 수입, 리포트, CSV 열 연결, 자동 백업, 문자함 가져오기·금융 앱 확인함, 공개 웹 수정. #457 이후 공개 방침 웹 배포, #458(병합됨) 포함 새 Android 빌드 필요. Play READ_SMS 권한 선언·검토 및 2.x 업그레이드·백업 복원·알림 실기기 검증 후 운영 반영.
- [ ] #460 3.0 거래 기록 화면 단순화(한 줄 입력·문자 붙여넣기·스크린샷·음성 진입 제거, [+ 추가] 점선 칸), 자동 백업 실패 시 6시간마다 재시도·첫 실패 알림·폴더 다시 선택, 달력 금액 글자 0.5px 확대. **새 Android 빌드**(#459 빌드 29 다음). 실기기: 백업 폴더를 지운 뒤 앱을 열어 알림·[폴더 다시 선택], 승인 문자 공유 시 금액·가맹점 채움.
- [ ] #461 3.0 안내 문구 정리(문자 붙여넣기 안내 3곳을 "문자 앱에서 공유"로, 공유 실패 토스트는 Kotlin), Android `RECORD_AUDIO` 권한 제거(`app.json` `blockedPermissions`, 음성 코드는 유지). **새 Android 빌드**(빌드 30 다음, JS 문구 2곳은 원격 업데이트로도 가능하지만 다음 빌드에 함께). 음성 입력을 다시 열면 `blockedPermissions`에서 `RECORD_AUDIO`를 지우고 새 빌드·Play 권한 선언을 함께 한다. 확인: 새 AAB 매니페스트에 `RECORD_AUDIO`·`READ_MEDIA_IMAGES` 없음, `READ_SMS` 있음.
- [ ] #462 내역 달력 칸 금액에서 "원"을 빼고 100만 원 이상은 만 원 단위로 줄임("-123.4만", "+250만"). 날짜 내역·월 합계는 정확한 금액. **원격 업데이트 또는 다음 Android 빌드**(JS만).
- [ ] #463 Android 미사용 권한 제거: 제조사 런처 배지 권한 16개와 FCM 수신 권한(`c2dm.permission.RECEIVE`)을 `blockedPermissions`로 막음(배지 숫자·원격 푸시 안 씀). **새 Android 빌드**. 확인: 새 AAB 매니페스트에 위 권한 없음, 기록 알림·수입일 알림·상시 예산 알림이 그대로 뜨는지(실기기).
- [ ] #464 백업 복원 확인 창에 지금 기기·백업 파일 비교(거래 수·마지막 거래·분류)와 최근 기록이 사라질 때 경고·[지금 기록 먼저 백업하기]. **원격 업데이트 또는 다음 Android 빌드**(JS만). 실기기: 더 오래된 백업을 고르면 경고가 뜨고 먼저 백업한 파일이 폴더에 생기는지.
- [ ] #465 승인 문자를 공유했을 때 비슷한 기존 지출(같은 금액 3분 안, 또는 같은 날 같은 가맹점)을 거래 기록 화면 위에 알려 줌. 저장은 막지 않음. **원격 업데이트 또는 다음 Android 빌드**(JS만). 실기기: 카드 앱 알림으로 자동 기록된 결제의 문자를 공유하면 카드가 뜨는지.
- [ ] #466 2.x 이전이 내년 말 날짜까지 거래를 읽음(2.x에 앞날짜로 적어 둔 거래 누락 방지), 예외 테스트(재시도 1회만 복사·중간 401·1만 2천 건·예산 미설정 사용자). **원격 업데이트 또는 다음 Android 빌드**(JS만). 2.x 서버 종료(12-30) 전에 반영해야 의미가 있음.
- [ ] #467 결제 문자·카드 알림 파서: 외화 표시(미화·외화·위안·CNY·GBP)는 기록하지 않고 결제예정금액 줄은 가맹점에서 뺌, 가상 문구 안전 테스트. **원격 업데이트 또는 다음 Android 빌드**(JS만). 권한·수집 범위 변경 없음.
- [ ] #468 CSV 가져오기: 문제 줄만 빼고 가져오며 실제 줄 번호·이유 안내, `₩` 금액·`2026년 12월 1일` 날짜 읽기. **원격 업데이트 또는 다음 Android 빌드**(JS만).
- [ ] #469 기기 원장 읽기 최적화(`Store.where`·`scan`·`count`): 거래 3만 건에서 홈 예산 247→3ms, 월 목록 163→4ms, 분석 166→3ms, 저장 82→0ms(PC node 측정). 계산 결과 변화 없음. **원격 업데이트 또는 다음 Android 빌드**(JS만). 실기기: 거래 많은 기기에서 홈·내역 반응.

## 5. 참고(자주 바뀌지 않는 정보)

### 5-1. 따로 챙길 것(저장소에 없음)

| 항목 | 어디에 있나 | 새 PC에서 |
|---|---|---|
| EC2 SSH 키 `sh-flex.pem` | 담당자 PC | 메신저·메일·git으로 보내지 말고 USB나 비밀번호 관리자로 옮긴다. `~/.ssh/sh-flex.pem`, 권한 600 |
| 아카데미 VM 주소·계정, SSH 설정(`academy`) | 팀 비공개 공간 | `~/.ssh/config`에 `academy` 별칭을 등록. 아카데미 네트워크 안에서만 접속된다 |
| 서버 비밀값(DB 비밀번호, JWT 비밀키, 각종 API 키) | VM `/opt/flexable/.env`에만 있음 | 옮길 필요 없음. **JWT_SECRET을 바꾸면 모든 사용자가 로그아웃된다** |
| 심사용 계정 비밀번호 | 팀 비밀번호 보관함 | Play Console 앱 액세스에 입력 |
| Expo 계정 | 조직 `ucmnuniverse-developer`(Owner 계정 `ucmnuniverse`), 프로젝트 `fb9b50f5-3e92-4eb3-8cea-1c1a149b23ef` | `npx eas-cli@latest login` |
| Play Console 개발자 계정 | — | 개인/조직 여부에 따라 14일 테스트 조건이 다름(`play-store/README.md` §1) |
| DuckDNS 계정 | 담당자 계정(`flex-able-sh`) | IP가 바뀌면 여기서 갱신 |

### 5-2. 새 PC 준비

```bash
git clone https://github.com/shinds-team7/flexable-app.git && cd flexable-app
# JDK 21, Node 22+, Git Bash, GitHub CLI(gh) 설치
cd backend && ./gradlew test
./gradlew bootRun --args='--spring.profiles.active=local'   # MySQL 없이 H2로 실행
cd ../frontend && npm ci
echo "EXPO_PUBLIC_API_URL=http://localhost:8080" > .env.local   # 로컬 백엔드에 붙일 때
npm run web
npx tsc --noEmit && npx expo lint && npm run test:unit
npx playwright test     # 로컬 백엔드(8080)와 웹(8081)을 먼저 띄운 뒤 실행
```

- **3.0부터 E2E는 API 서버가 필요 없다**: `npx expo export -p web --clear` → `npx serve -s dist -l 8081` → `npx playwright test`. 아래는 2.x 기록이다. **로컬 E2E용 웹 빌드는 로컬 API로, 캐시를 지우고 만든다**: `EXPO_PUBLIC_API_URL=http://localhost:8080 EXPO_NO_DOTENV=1 npx expo export -p web -c`. 운영 주소가 박힌 번들로 E2E를 돌리면 운영에 테스트 계정이 생긴다(10-21·10-29에 발생). E2E는 시작 전에 앱 요청 주소가 로컬이 아니면 중단한다.
- 로컬 `backend/build/localdb`의 H2 파일은 마이그레이션 번호가 바뀌면 체크섬이 어긋난다. 이때는 `--spring.datasource.url=jdbc:h2:mem:e2e;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1`로 메모리 DB를 쓴다.
- 운영 웹 빌드는 `frontend/.env.production`, 앱 빌드·원격 업데이트는 EAS 환경변수(`preview`·`production`의 `EXPO_PUBLIC_API_URL`)를 쓴다. 확인은 `npx eas-cli@latest env:list --environment production`.
- API CORS는 서버 `.env`의 `CORS_ORIGINS`로 정한다. 웹 주소를 더할 때는 `OAUTH_ALLOWED_REDIRECT_URIS`에도 `…/oauth/callback`을 더하고 `/opt/flexable`에서 `docker compose up -d`로 컨테이너를 다시 만든다(`restart`는 `.env`를 다시 읽지 않는다).
- Windows Git Bash에서 `curl -d '한글'`은 깨진다. 한글 요청은 UTF-8 파일(`--data-binary @file.json`)로 보낸다.
- Windows에서 `npx expo install`로 패키지를 추가하면 `package-lock.json`에서 `node_modules/@emnapi/core`·`runtime` 항목이 빠질 수 있다. 그대로 커밋하면 EAS(리눅스)의 `npm ci`가 실패한다. EAS는 npm 10.9.8(Node 22)로 `npm ci`를 하므로, 패키지를 바꾼 뒤에는 `package.json`·`package-lock.json`만 빈 폴더에 복사해 `npx -y npm@10.9.8 ci --dry-run --ignore-scripts`로 먼저 확인한다.

### 5-3. 빌드와 원격 업데이트 (EAS)

```bash
cd frontend
npx eas-cli@latest build -p android --profile preview      # 실기기 확인용 APK
npx eas-cli@latest build -p android --profile production   # Play 업로드용 AAB (versionCode 원격 자동 증가)
```

- 빌드 전에 `backend`에서 `./gradlew --stop`을 하고 로컬 H2 백엔드(`bootRun`)도 끈다. 로컬 DB 파일 잠금 때문에 EAS 업로드가 `EBUSY`로 실패한다.
- 빌드 목록·다운로드: https://expo.dev/accounts/ucmnuniverse-developer/projects/flexable/builds
- 새 production 빌드는 AAB를 Play에 올리고 사용자가 업데이트해야 반영된다. 아이콘·권한·네이티브 모듈 변경은 원격 업데이트로 못 보낸다.
- `runtimeVersion`은 `appVersion` 정책이다. **앱 버전이 다르면 서로 원격 업데이트를 받지 못한다**(1.5.0 앱은 1.6.0 번들을 못 받는다). 네이티브가 바뀌면 `app.json`의 `version`을 올리고 새로 빌드한다.
- **원격 업데이트**(JS·이미지·영상만): `npm run update:preview -- --message "…" --non-interactive`로 preview 게시 → 실기기 확인 → `npm run update:promote -- <preview 그룹 ID> --message "…"`로 production 승격(preview·production 환경변수가 같을 때만). 직접 게시는 `npx eas-cli@latest update --channel production --environment production --platform android --message "…" --non-interactive`. 되돌리기는 이전 그룹을 `update:republish --group <이전 그룹 ID>`로 다시 게시한다(그룹은 `update:list --branch production`).
- **`main`의 앱 버전이 운영 앱보다 높을 때**(새 빌드 준비 중) 운영 앱에 보낼 원격 업데이트는 운영 버전 시절 커밋에서 브랜치를 따서 낸다. main에서 내면 새 runtime으로 나가 운영 앱에 가지 않는다(예: 11-07 1.9.0 버전 올림 #288 뒤 1.8.0용은 `27c7220`에서 게시한 preview를 승격). 현재 main과 Play 프로덕션은 **2.0.0**이다(11-09, 사용자 검토 제출 후 게시 완료 확인). 1.9.0용은 1.9.0 호환 소스에서 따로 게시한다.
- 앱은 실행할 때 새 업데이트를 받는다. 스플래시 3초 안에 받으면 바로, 늦으면 다음 실행에 적용한다. preview APK는 `preview` 채널, Play AAB는 `production` 채널을 본다.
- **필수 업데이트**: 앱은 시작할 때와 다시 열 때(10분 간격) `frontend/public/app-version.json`의 `android.minVersion`을 읽고, 설치된 버전이 더 낮으면 닫을 수 없는 업데이트 창(Play 스토어로 이동)을 띄운다. 새 버전이 테스터 Play 스토어에 보이고 설치까지 확인한 **뒤에** minVersion을 올리는 PR을 머지한다(Vercel 자동 배포). 되돌리려면 minVersion을 내린다.
- Claude Code auto mode는 production 게시를 운영 배포로 보고 막는다. 그 메시지에서 사람이 "production 승격해"처럼 직접 시키면 실행되고, 아니면 사람이 `! <명령>`으로 직접 실행한다.
- Play 'Android 15 지원 중단 API' 경고는 React Native·Material 라이브러리 안의 코드라 설정으로 없앨 수 없다. SDK 업그레이드 때 다시 본다.

### 5-4. 서버 운영

- 운영 API: `https://flex-able-sh.duckdns.org/api/v1`. 코드 `backend/`, 계약 `docs/API.md`·`docs/contracts/`. 구성은 `backend/deploy/`(Docker Compose: api + Caddy 자동 HTTPS), 절차는 `backend/README.md`.
- **지금 배포는 `backend/deploy/academy/deploy.sh`다**(jar 빌드 → VM 업로드 → api 재기동). EC2의 `backend/deploy/deploy.sh`는 `RELAY_MODE` 때문에 멈춘다. EC2 복귀 뒤에는 다시 `backend/deploy/deploy.sh`를 쓴다.
- 배포 뒤 `/actuator/health`(앱·DB·디스크 `UP`)와 Flyway 로그의 "now at version vN"을 확인한다. 스키마 변경은 `backend/src/main/resources/db/migration/V{n}__*.sql`을 **추가**한다(배포된 파일 수정 금지, 운영 DB의 체크섬을 임의로 고치지 않는다). 코드·운영 모두 **V29**(11-10 13:20 KST 배포, V28·V29 적용 성공 로그 확인).
- **외부 감시**(`.github/workflows/server-health.yml`): 15분마다 API 상태·웹 `/privacy`·HTTPS 인증서(만료 10일 미만이면 실패)를 확인하고, 실패하면 `server-health` 라벨 이슈를 연다(정상이 되면 자동으로 닫음). 팀 알림은 이 이슈로 받는다. 공개 저장소는 60일 동안 활동이 없으면 예약 실행이 꺼지므로 Actions 탭에서 다시 켠다.
- 디스크가 부족하면(남은 300MB 미만이면 `DOWN: diskSpace`) `docker system df`로 확인하고 `sudo apt-get clean`부터 한다. `deploy.sh`는 배포마다 빌드 캐시·이전 이미지를 지운다.
- EC2: `ssh -i ~/.ssh/sh-flex.pem ubuntu@3.36.103.99`, 보안 그룹 `flex-api-web`의 22번은 관리자 IP만 허용한다. **새 PC나 사무실에서는 공인 IP가 달라 SSH가 막히므로** 22번 소스를 새 IP로 바꾸고, 끝나면 지운다.
- 사용자 삭제는 `AccountDeletionService.deleteAll` 순서를 따른다. 직접 지우기보다 앱·웹의 계정 삭제를 쓴다.
- 운영 DB의 테스트 계정은 그대로 둔다(정리 안 함).

### 서버 이전

비용 때문에 **RDS는 삭제됐고(10-27)** 운영 API·MySQL은 신한 아카데미 앱 전용 VM(1코어·8GB, Ubuntu 22.04, Docker)에 있다. EC2는 Caddy 중계(`relay/Caddyfile`)로 `flex-able-sh.duckdns.org` 요청을 아카데미로 넘기고, **주소가 그대로라 앱·OAuth·웹 설정은 바꾸지 않았다.** 이전 기간에는 EC2에 `RELAY_MODE` 파일이 있다. VM 자동 백업은 매일 04:00(cron, `backup-db.sh`)이고 10-30에 확인했다. 단계별 명령은 [`server-migration.md`](server-migration.md).

- EC2 로컬 DB로 복귀(웹도 같은 EC2) → VM 정리는 위 §2 "최우선" 항목(VM 종료 전, 11-24 추정). 복귀 전에는 RDS로 되돌릴 수 없다.
- 개인정보처리방침에 아카데미를 수탁자로 넣지 않는다(10-26 결정, 11-18 전 EC2 복귀).
- VM에서 `sudo`는 `ssh -t academy '...'`. 터미널로 복사한 명령 끝에 `│`가 붙으면 지우고 한 줄씩 붙인다. 배포 스크립트는 jar 권한을 직접 고친다.
- [ ] 홈 카드 높이 축소·굴비 고양이 출석 코스튬·거래 삭제 버튼 배경(Issue #339): 앱 2.0.0 원격 업데이트로 반영, 서버 배포 순서 제약 없음. Android 실기기에서 카드 높이·outfit-06 해금 영상·삭제 버튼 하단 여백 확인 필요
- [ ] 상시 알림 스위치 위치 이동·삭제 버튼 색/여백(Issue #341): 앱 2.0.0 원격 업데이트로 반영, 서버 배포 순서 제약 없음. Android 실기기에서 마이 스위치 위치·알림창 표시 확인 필요
- 11-10 원격 업데이트(production, runtime 2.0.0): #336 `53aca834-86d0-41d9-bb2e-2446718da33b`, #340 `ab602d04-dd24-4840-a017-4fdc8738a430`(홈 카드 높이·굴비 고양이 outfit-06), #342 `b4a77c19-d860-41d5-9862-cb5f04ab581b`(소스 `3208b7c`, 상시 알림 스위치 이동·삭제 버튼). 다음 날 할 일: **VM에서 `backend/deploy/academy/deploy.sh`로 서버 V27 배포**(DB 백업 확인 → `/actuator/health` UP, Flyway "now at version v27" 확인 → 이 문서의 운영 서버 V26 표기를 V27로 수정). 신한 외 카드 알림 자동 기록은 Issue #334, PDF 거래내역은 #327.
