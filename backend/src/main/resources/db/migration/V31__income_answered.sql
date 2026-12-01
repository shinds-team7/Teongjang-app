-- 수입일 확인(policies §11): 이번 수입일 예정 수입에 답한 수입일. 답하기 전이면 NULL.
ALTER TABLE budget_settings ADD COLUMN income_answered_on DATE NULL;
