-- 0004: 수량을 정하는 방식 (BILLING_LOGIC §3 "매일 주문받는 곳")
-- fixed = 요일별 수량 그대로, daily = 그날그날 주문을 받아 적는다(요일별 수량은 보통 인분, 참고용).
ALTER TABLE pattern_versions
  ADD COLUMN quantity_mode TEXT NOT NULL DEFAULT 'fixed' CHECK (quantity_mode IN ('fixed','daily'));
