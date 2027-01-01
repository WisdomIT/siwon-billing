# DATA_MODEL — SQLite 스키마

원칙:

- 날짜는 `TEXT 'YYYY-MM-DD'`, 시각은 `TEXT ISO-8601 (로컬 +09:00)`.
- 금액·수량·비율은 `INTEGER`. 비율은 베이시스포인트(1% = 100).
- 규칙은 버전 테이블에 **추가만** 한다(정정 명령 제외).
- 삭제는 소프트 삭제(`archived_at`)를 기본으로 한다. 고객을 지워도 과거 청구서는 남아야 한다.
- 모든 쓰기는 명령 계층을 통해서만 한다(`COMMANDS.md`).

## 테이블

> 실제 스키마: `apps/desktop/src-tauri/migrations/0001_init.sql`. TS 행 타입은 `packages/commands/src/schema.ts`, Rust 허용 목록은 `src-tauri/src/db.rs`의 `TABLES`. 셋이 어긋나면 테스트가 실패한다.

```sql
-- 메타
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,          -- 'schema_version', 'app_version_last_run', 'locked_through' ...
  value TEXT NOT NULL
);

-- 가게 설정 (키-값)
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,          -- 'store_name','store_phone','store_account','store_biz_no','same_day_cutoff'('09:00'),
  value TEXT NOT NULL              -- 'rounding_unit'('0'),'auto_lock'('1'),'backup_dir',...
);

CREATE TABLE store_price_versions (
  id             INTEGER PRIMARY KEY,
  effective_from TEXT NOT NULL,
  unit_price     INTEGER NOT NULL CHECK (unit_price >= 0),
  created_seq    INTEGER NOT NULL,       -- 같은 시작일 충돌 시 나중 것이 이김
  created_at     TEXT NOT NULL
);

CREATE TABLE customers (
  id            INTEGER PRIMARY KEY,
  type          TEXT NOT NULL CHECK (type IN ('household','company')),
  name          TEXT NOT NULL,           -- 영수증 표시 이름 "김OO 님 댁" / "(주)OO"
  unit_label    TEXT NOT NULL,           -- '회' | '인분'
  phone         TEXT, address TEXT,
  biz_no        TEXT, contact_name TEXT, -- 회사용
  receipt_style TEXT NOT NULL DEFAULT 'auto', -- 'auto'|'receipt'|'statement'
  memo          TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  archived_at   TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE pattern_versions (
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  effective_from TEXT NOT NULL,
  mon INTEGER NOT NULL DEFAULT 0, tue INTEGER NOT NULL DEFAULT 0,
  wed INTEGER NOT NULL DEFAULT 0, thu INTEGER NOT NULL DEFAULT 0,
  fri INTEGER NOT NULL DEFAULT 0, sat INTEGER NOT NULL DEFAULT 0,
  sun INTEGER NOT NULL DEFAULT 0,          -- 요일별 수량, 0 = 없음
  created_seq    INTEGER NOT NULL,
  created_at     TEXT NOT NULL,
  -- 0004: 'fixed' = 요일별 수량 그대로 | 'daily' = 그날그날 주문을 받아 적음(요일별 수량은 보통 인분)
  quantity_mode  TEXT NOT NULL DEFAULT 'fixed' CHECK (quantity_mode IN ('fixed','daily'))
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
  CHECK ((mode='fixed') = (unit_price IS NOT NULL))
);

-- 기준 가격 (0002_price_plans.sql): "가정 주3회" 등 1회(1인분) 가격. 고객이 하나를 고른다
CREATE TABLE price_plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT, created_at TEXT NOT NULL,
  -- 구성 (0005_plan_composition.sql): 분류일 뿐 계산에 쓰이지 않는다. 버전으로 쌓지 않는다.
  -- 구성이 없는 기준 가격(회사 기본, 직접 이름 붙인 가격)은 모두 NULL
  kind TEXT CHECK (kind IS NULL OR kind IN ('household','company')),
  soup_count INTEGER, side_count INTEGER, per_week INTEGER   -- NULL 또는 0 이상
);
-- 0005는 그 전의 기준 가격과 그것을 고른 고객 단가(mode='plan')를 지우고, 가격표 11줄(가정 10줄 + "회사 기본" 6,500원)을 넣는다(D70·D71)
-- meta.undo_floor_seq: 이 seq까지의 command_log는 실행 취소·다시 하기 대상이 아니다(0005가 행을 지웠기 때문)
CREATE TABLE price_plan_versions (
  id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES price_plans(id),
  effective_from TEXT NOT NULL, unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  created_seq INTEGER NOT NULL, created_at TEXT NOT NULL
);
-- customer_price_versions: mode IN ('inherit','plan','fixed'), plan_id (mode='plan'일 때만)

CREATE TABLE holidays (
  date TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'bundled'   -- 'bundled' | 'manual'
);

CREATE TABLE store_days (
  date          TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('closed','move')),
  move_to       TEXT,
  public_note   TEXT,
  internal_memo TEXT,
  CHECK ((kind='move') = (move_to IS NOT NULL))
);

-- 가게 일정의 고객별 예외 (0003): 쉬는/옮기는 날, 기본과 다르게 받는 집만
CREATE TABLE store_day_exceptions (
  date TEXT NOT NULL REFERENCES store_days(date),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  action TEXT NOT NULL CHECK (action IN ('skip','move')),
  move_to TEXT,
  PRIMARY KEY (date, customer_id),
  CHECK ((action = 'move') = (move_to IS NOT NULL))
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
  month         TEXT NOT NULL,              -- 'YYYY-MM'
  kind          TEXT NOT NULL CHECK (kind IN ('percent','amount')),
  value         INTEGER NOT NULL,           -- percent: bp(부호), amount: 원(부호)
  public_label  TEXT NOT NULL,
  internal_memo TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);

CREATE TABLE invoices (
  id            INTEGER PRIMARY KEY,
  customer_id   INTEGER NOT NULL REFERENCES customers(id),
  month         TEXT NOT NULL,
  version       INTEGER NOT NULL,           -- 1, 2, ...
  status        TEXT NOT NULL CHECK (status IN ('issued','void')),
  total         INTEGER NOT NULL,           -- 청구금액 (이전 잔액 제외)
  prev_balance  INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,              -- 출력에 필요한 모든 값 (BILLING_LOGIC §11)
  engine_version TEXT NOT NULL,
  issued_at     TEXT NOT NULL,
  voided_at     TEXT,
  void_reason   TEXT,
  UNIQUE (customer_id, month, version)
);
-- 같은 고객·월에 issued는 최대 1개 (앱 레벨 + 부분 인덱스)
CREATE UNIQUE INDEX ux_invoice_active ON invoices(customer_id, month) WHERE status='issued';

CREATE TABLE payments (
  id          INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  paid_on     TEXT NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount <> 0),  -- 환불은 음수
  method      TEXT,                                  -- '현금','계좌이체','카드' ...
  memo        TEXT,
  created_at  TEXT NOT NULL
);

-- 명령 로그 (실행 취소·감사)
CREATE TABLE command_log (
  seq          INTEGER PRIMARY KEY,
  batch_id     TEXT NOT NULL,             -- 한 번의 '적용'으로 묶인 명령들
  type         TEXT NOT NULL,
  summary      TEXT NOT NULL DEFAULT '',  -- batch 요약(최근 변경 목록용)
  payload_json TEXT NOT NULL,
  inverse_json TEXT NOT NULL,             -- 실행 취소용 역명령
  origin       TEXT NOT NULL CHECK (origin IN ('ui','assistant','system','import')),
  retroactive  INTEGER NOT NULL DEFAULT 0,
  undone_at    TEXT,
  redo_dropped_at TEXT,                   -- 새 batch가 생겨 다시 실행할 수 없게 된 시각
  created_at   TEXT NOT NULL
);
```

## 메모

- `created_seq`는 `command_log.seq`를 그대로 쓴다(명령 하나당 seq 하나).
- `payload_json`에는 적용할 때 정해진 id까지 채운 명령을 저장한다(다시 실행 시 같은 id). `inverse_json`은 그 명령이 바꾼 행의 '바뀌기 전 값' 목록이다(HISTORY D36).
- 잠금 기준일은 저장하지 않는다. `settings.auto_lock = '1'`이면 '오늘 − 1일'로 계산한다(D37). `meta`에는 `schema_version`, `app_version_last_run`만 둔다.
- 매일 주문받는 곳(`quantity_mode='daily'`)의 그날 인분은 따로 테이블을 두지 않고 `day_overrides.quantity`에 적는다. "적었는지"는 그 행이 있는지로 안다(0도 적은 것).
- `day_overrides`는 (고객, 날짜)당 1행. "이날만 바꾸기"를 해제하면 행 삭제(역명령으로 복원 가능).
- `store_days`도 날짜당 1행.
- `snapshot_json`에는 고객 표시 이름, 가게 정보, 단위 표기까지 넣는다. 나중에 고객 이름이 바뀌어도 발행본은 그대로여야 한다.
- 엑셀 내보내기는 이 테이블들을 시트별로 그대로 내보낸다(`STORAGE_BACKUP.md`).
