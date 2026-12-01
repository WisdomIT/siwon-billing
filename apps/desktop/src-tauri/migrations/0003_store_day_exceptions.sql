-- 0003: 가게 일정의 고객별 예외 (BILLING_LOGIC §5 "집마다 다르게")
-- 가게가 쉬거나 옮기는 날, 기본과 다르게 받는 집만 저장한다.
CREATE TABLE store_day_exceptions (
  date        TEXT NOT NULL REFERENCES store_days(date),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  action      TEXT NOT NULL CHECK (action IN ('skip','move')),
  move_to     TEXT,
  PRIMARY KEY (date, customer_id),
  CHECK ((action = 'move') = (move_to IS NOT NULL))
);
