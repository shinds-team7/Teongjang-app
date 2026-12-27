# 결정 기록

개발 중 내린 결정 가운데 **다른 파트(앱 화면·앱 서버·웹)에 영향을 주는 것**을 한 파일에 하나씩 남긴다. 작은 결정은 PR 템플릿의 "정책에 없어서 새로 내린 결정" 칸에 적는다.

- 파일 이름: `YYYY-MM-DD-짧은-제목.md`
- 기록을 더하는 PR에는 `spec-change` 라벨과 [CHANGELOG](../CHANGELOG.md) 한 줄이 필요하다. 정책·계약을 함께 바꿔야 하면 같은 PR에서 고친다.
- 2026-10-24까지의 결정은 각 문서에 흩어져 있다. 그 기록은 그대로 두고 새 결정은 여기에 쓴다.
  - 앱·웹 서비스 분리(10-20): [ARCHITECTURE "앱과 웹사이트"](../ARCHITECTURE.md#앱과-웹사이트), 웹 [decisions.md](https://github.com/shinds-team7/flexable-web/blob/main/docs/product/decisions.md)
  - 옛 시연 주소 redirect 유지: [FEATURES "호환 경로 결정 기록"](../FEATURES.md#호환-경로-결정-기록)
  - 배포·출시·운영 결정: [HANDOFF](../HANDOFF.md)

양식:

```markdown
# 제목

- 날짜: YYYY-MM-DD · 결정한 사람: · 관련: Issue #, PR #
- 영향: 앱 화면 / 앱 서버 / 웹

## 결정
## 이유
## 바뀌는 것(문서·코드·설정)
```

| 날짜 | 결정 |
|---|---|
| 2026-12-20 | [3.1 AI 메이트: 기기 안 Gemini Nano로 다시 연다](2026-12-20-on-device-ai-mate.md) |
| 2026-12-27 | [등급 점수 계산 전환](2026-12-27-rank-score.md) |
| 2026-12-26 | [기기 기능 직접 호출](2026-12-26-local-services.md) |
| 2026-12-26 | [기기 저장 방식은 지금 바꾸지 않는다](2026-12-26-storage-evaluation.md) |
| 2026-12-16 | [3.0 서버 없는 앱: 계산·저장을 기기로 옮김](2026-12-16-serverless-v3.md) |
| 2026-11-20 | [EC2 복귀와 웹 동거(t3.small 한 대, 앱 우선)](2026-11-20-ec2-return-web-cohost.md) |
| 2026-11-14 | [기본 카테고리 개편(지출 12·수입 6)과 이름으로 카테고리 추정](2026-11-14-category-refresh.md) |
| 2026-11-10 | [시드머니 총액 수정과 두 항목 표시](2026-11-10-seed-money-total.md) |
| 2026-11-10 | [기존 7일 출석 보상 복구와 잠금 이미지 복원](2026-11-10-attendance-outfit-recovery.md) |
| 2026-11-10 | [내 기록 기준 요일 비중의 월요일 갱신](2026-11-10-weekly-record-weights.md) |
| 2026-11-09 | [AI 수입 제안과 수입 설정 부분 변경](2026-11-09-ai-income.md) |
| 2026-11-09 | [출석 보상표와 도전과제 코스튬 자리](2026-11-09-attendance-rewards.md) |
| 2026-10-25 | [작업 방식: 저장소 기준본·Issue 단위·spec-change 절차](2026-10-25-dev-process.md) |
| 2026-10-27 | [웹에서 고친 시드머니를 앱에 반영(모아둔 돈을 맞춤)](2026-10-27-web-seed-money-write.md) |
| 2026-10-27 | [요일별 생활비 배분: 요일 비중으로 하루 예산을 나눈다](2026-10-27-day-weights.md) |
| 2026-10-28 | [AI 메이트: Gemini 답변과 확인 뒤 배분 변경](2026-10-28-ai-mate.md) |
| 2026-10-29 | [신한카드 결제 알림 자동 기록](2026-10-29-shinhan-notification-import.md) |
| 2026-10-30 | [UI/UX 전체 반영: 예정 지출·카테고리·AI 연결](2026-10-30-ui-ux-extension.md) |
| 2026-11-05 | [캐릭터 6단계(광부~왕족), 직장냥이·잭팟은 200코인 상품으로](2026-11-05-six-level-costumes.md) |
| 2026-11-07 | [음성 일정 개편: 한 줄 예정 지출 카드·AI 음성 답변·+ 음성 입력](2026-11-07-voice-schedule.md) |
| 2026-11-07 | [광고 보상: 시청 시간별 10·15·20코인](2026-11-07-ad-reward-time.md) |
| 2026-11-07 | [오류 기록: 운영 DB 테이블 error_events](2026-11-07-error-events.md) |
| 2026-11-14 | [거래내역서 PDF를 서버에서 읽어 검토 없이 모두 저장](2026-11-14-statement-pdf-import.md) |
| 2026-11-14 | [다른 카드사 결제 알림: 개발자용 원문 확인과 카드사별 단계 추가](2026-11-14-dev-notification-capture.md) |
| 2026-12-02 | [수입일에 예정 수입 자동 기록](2026-12-02-payday-income-check.md) |
| 2026-12-20 | [백업 파일 암호는 선택, 저장 화면 먼저, 무거운 계산은 네이티브](2026-12-20-backup-optional-password.md) |
