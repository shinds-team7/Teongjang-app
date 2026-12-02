# 정책 공통 테스트 케이스

[`docs/policies.md`](../../docs/policies.md)의 입력→기대값 예시 표를 그대로 옮긴 JSON이다. 백엔드 테스트가 이 파일을 읽어 코드와 맞는지 확인한다.

| 파일 | 정책 | 읽는 테스트 |
|---|---|---|
| `budget.json` | §1 수입일·정산 주기(`payday`), §2 오늘 쓸 수 있는 돈(`today`, `dayWeights`가 있으면 §5 요일 비중) | `backend/src/test/.../budget/BudgetPolicyTest` |
| `seed-money.json` | §3 시드머니 반영(API로 검사, 시계 고정) | `backend/src/test/.../budget/SeedMoneyPolicyTest` |
| `character.json` | §4 캐릭터 점수 | `backend/src/test/.../budget/CharacterPolicyTest` |
| `day-weights.json` | §5 요일별 비중 — 내 기록 기준(`record`) | `backend/src/test/.../budget/DayWeightsPolicyTest` |
| `statement-import.json` | §9 거래내역서 PDF 가져오기(PDF 글자 줄 → 저장·건너뜀, API로 검사) | `backend/src/test/.../statement/StatementImportPolicyTest` |
| `income.json` | §11 수입일 자동 기록(API로 검사, 시계 고정) | `backend/src/test/.../budget/IncomePolicyTest` |
| `category-guess.json` | §10 이름으로 카테고리 추정(키워드 표 + 사례). 앱 단위 테스트도 같은 파일로 키워드 표를 검사한다 | `backend/src/test/.../category/CategoryGuessPolicyTest`, `frontend/test/receipt-review.test.cjs` |

- 정책을 바꾸면 `policies.md` 표와 이 JSON을 같은 PR에서 고치고 `spec-change` 라벨과 CHANGELOG 한 줄을 붙인다(CODEOWNERS 리뷰).
- 실행: `cd backend && ./gradlew test --tests "*PolicyTest"`(CI의 `./gradlew test`에 포함). 테스트는 `backend/` 기준 `../tests/policy/`를 읽는다. 시각(`at`, `balanceAt`)은 `Asia/Seoul` 현지 시각이다.
