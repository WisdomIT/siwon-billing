-- 0001: 첫 스키마 (docs/DATA_MODEL.md)
-- 날짜 TEXT 'YYYY-MM-DD', 시각 TEXT ISO-8601, 금액·수량·비율 INTEGER(비율은 bp)
-- 컬럼을 바꾸면 packages/commands/src/schema.ts 와 db.rs 의 TABLES 를 함께 바꾼다.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE store_price_versions (
  id             INTEGER PRIMARY KEY,
  effective_from TEXT NOT NULL,
  unit_price     INTEGER NOT NULL CHECK (unit_price >= 0),
  created_seq    INTEGER NOT NULL,
  created_at     TEXT NOT NULL
);

CREATE TABLE customers (
  id            INTEGER PRIMARY KEY,
  type          TEXT NOT NULL CHECK (type IN ('household','company')),
  name          TEXT NOT NULL,
  unit_label    TEXT NOT NULL,
  phone         TEXT,
  address       TEXT,
  biz_no        TEXT,
  contact_name  TEXT,
  receipt_style TEXT NOT NULL DEFAULT 'auto' CHECK (receipt_style IN ('auto','receipt','statement')),
  memo          TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  archived_at   TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE pattern_versions (
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  effective_from TEXT NOT NULL,
  mon INTEGER NOT NULL DEFAULT 0 CHECK (mon >= 0),
  tue INTEGER NOT NULL DEFAULT 0 CHECK (tue >= 0),
  wed INTEGER NOT NULL DEFAULT 0 CHECK (wed >= 0),
  thu INTEGER NOT NULL DEFAULT 0 CHECK (thu >= 0),
  fri INTEGER NOT NULL DEFAULT 0 CHECK (fri >= 0),
  sat INTEGER NOT NULL DEFAULT 0 CHECK (sat >= 0),
  sun INTEGER NOT NULL DEFAULT 0 CHECK (sun >= 0),
  created_seq    INTEGER NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX ix_pattern_customer ON pattern_versions(customer_id, effective_from);

CREATE TABLE customer_price_versions (
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  effective_from TEXT NOT NULL,
  mode           TEXT NOT NULL CHECK (mode IN ('inherit','fixed')),
  unit_price     INTEGER CHECK (unit_price IS NULL OR unit_price >= 0),
  created_seq    INTEGER NOT NULL,
  created_at     TEXT NOT NULL,
  CHECK ((mode = 'fixed') = (unit_price IS NOT NULL))
);
CREATE INDEX ix_customer_price_customer ON customer_price_versions(customer_id, effective_from);

CREATE TABLE holidays (
  date   TEXT PRIMARY KEY,
  name   TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'bundled' CHECK (source IN ('bundled','manual'))
);

CREATE TABLE store_days (
  date          TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('closed','move')),
  move_to       TEXT,
  public_note   TEXT,
  internal_memo TEXT,
  CHECK ((kind = 'move') = (move_to IS NOT NULL))
);

CREATE TABLE day_overrides (
  customer_id   INTEGER NOT NULL REFERENCES customers(id),
  date          TEXT NOT NULL,
  quantity      INTEGER CHECK (quantity IS NULL OR quantity >= 0),
  unit_price    INTEGER CHECK (unit_price IS NULL OR unit_price >= 0),
  public_note   TEXT,
  internal_memo TEXT,
  PRIMARY KEY (customer_id, date),
  CHECK (quantity IS NOT NULL OR unit_price IS NOT NULL)
);

CREATE TABLE adjustments (
  id            INTEGER PRIMARY KEY,
  customer_id   INTEGER NOT NULL REFERENCES customers(id),
  month         TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('percent','amount')),
  value         INTEGER NOT NULL,
  public_label  TEXT NOT NULL,
  internal_memo TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);
CREATE INDEX ix_adjustment_customer_month ON adjustments(customer_id, month);

CREATE TABLE invoices (
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  month          TEXT NOT NULL,
  version        INTEGER NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('issued','void')),
  total          INTEGER NOT NULL,
  prev_balance   INTEGER NOT NULL,
  snapshot_json  TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  issued_at      TEXT NOT NULL,
  voided_at      TEXT,
  void_reason    TEXT,
  UNIQUE (customer_id, month, version)
);
-- 같은 고객·월에 issued는 최대 1개
CREATE UNIQUE INDEX ux_invoice_active ON invoices(customer_id, month) WHERE status = 'issued';

CREATE TABLE payments (
  id          INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  paid_on     TEXT NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount <> 0),
  method      TEXT,
  memo        TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX ix_payment_customer ON payments(customer_id, paid_on);

CREATE TABLE command_log (
  seq             INTEGER PRIMARY KEY,
  batch_id        TEXT NOT NULL,
  type            TEXT NOT NULL,
  summary         TEXT NOT NULL DEFAULT '',
  payload_json    TEXT NOT NULL,
  inverse_json    TEXT NOT NULL,
  origin          TEXT NOT NULL CHECK (origin IN ('ui','assistant','system','import')),
  retroactive     INTEGER NOT NULL DEFAULT 0 CHECK (retroactive IN (0,1)),
  undone_at       TEXT,
  redo_dropped_at TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX ix_command_log_batch ON command_log(batch_id);
