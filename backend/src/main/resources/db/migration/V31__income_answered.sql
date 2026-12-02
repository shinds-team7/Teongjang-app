-- 수입일 자동 기록(policies §11): 예정 수입을 기록했거나 기록할 필요가 없다고 정한 마지막 수입일. 처음에는 NULL.
ALTER TABLE budget_settings ADD COLUMN income_posted_on DATE NULL;
