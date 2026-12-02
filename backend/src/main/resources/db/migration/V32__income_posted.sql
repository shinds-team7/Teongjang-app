-- 수입일 자동 기록으로 바뀜(policies §11, #403): V31의 답한 수입일 칸을 마지막으로 자동 기록을 처리한 수입일로 쓴다.
ALTER TABLE budget_settings RENAME COLUMN income_answered_on TO income_posted_on;
