-- 0002: 기준 가격 (BILLING_LOGIC §4 "기준 가격")
-- "가정 주3회", "가정 주2회", "회사 주3회" 같은 1회(1인분) 가격을 여러 개 두고 고객이 하나를 고른다.

CREATE TABLE price_plans (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE price_plan_versions (
  id             INTEGER PRIMARY KEY,
  plan_id        INTEGER NOT NULL REFERENCES price_plans(id),
  effective_from TEXT NOT NULL,
  unit_price     INTEGER NOT NULL CHECK (unit_price >= 0),
  created_seq    INTEGER NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX ix_plan_version ON price_plan_versions(plan_id, effective_from);

-- 고객 단가에 mode 'plan' 추가. SQLite는 CHECK를 바꿀 수 없어 테이블을 다시 만든다.
CREATE TABLE customer_price_versions_new (
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  effective_from TEXT NOT NULL,
  mode           TEXT NOT NULL CHECK (mode IN ('inherit','plan','fixed')),
  unit_price     INTEGER CHECK (unit_price IS NULL OR unit_price >= 0),
  plan_id        INTEGER REFERENCES price_plans(id),
  created_seq    INTEGER NOT NULL,
  created_at     TEXT NOT NULL,
  CHECK ((mode = 'fixed') = (unit_price IS NOT NULL)),
  CHECK ((mode = 'plan') = (plan_id IS NOT NULL))
);
INSERT INTO customer_price_versions_new
  (id, customer_id, effective_from, mode, unit_price, plan_id, created_seq, created_at)
  SELECT id, customer_id, effective_from, mode, unit_price, NULL, created_seq, created_at
  FROM customer_price_versions;
DROP TABLE customer_price_versions;
ALTER TABLE customer_price_versions_new RENAME TO customer_price_versions;
CREATE INDEX ix_customer_price_customer ON customer_price_versions(customer_id, effective_from);
