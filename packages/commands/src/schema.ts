/**
 * DB 행 타입 — docs/DATA_MODEL.md 와 1:1 (컬럼 이름도 그대로 snake_case).
 * Rust 쪽(`src-tauri/migrations/*.sql`, `db.rs`의 TABLES)과 함께 바꿔야 한다.
 */
import type { QuantityMode, YM, YMD } from '@siwon/engine';

export interface MetaRow {
  key: string;
  value: string;
}

export interface SettingRow {
  key: string;
  value: string;
}

export interface StorePriceVersionRow {
  id: number;
  effective_from: YMD;
  unit_price: number;
  created_seq: number;
  created_at: string;
}

export type CustomerType = 'household' | 'company';
export type ReceiptStyle = 'auto' | 'receipt' | 'statement';

export interface CustomerRow {
  id: number;
  type: CustomerType;
  name: string;
  unit_label: string;
  phone: string | null;
  address: string | null;
  biz_no: string | null;
  contact_name: string | null;
  receipt_style: ReceiptStyle;
  memo: string | null;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
}

export interface PatternVersionRow {
  id: number;
  customer_id: number;
  effective_from: YMD;
  mon: number;
  tue: number;
  wed: number;
  thu: number;
  fri: number;
  sat: number;
  sun: number;
  /** fixed = 요일별 수량 그대로, daily = 그날그날 주문을 받아 적는다 */
  quantity_mode: QuantityMode;
  created_seq: number;
  created_at: string;
}

export interface CustomerPriceVersionRow {
  id: number;
  customer_id: number;
  effective_from: YMD;
  mode: 'inherit' | 'plan' | 'fixed';
  unit_price: number | null;
  plan_id: number | null;
  created_seq: number;
  created_at: string;
}

/** 기준 가격 ("가정 주3회" 등) */
export interface PricePlanRow {
  id: number;
  name: string;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
  /** 구성 (0005). 분류일 뿐 계산에는 쓰이지 않는다. 구성이 없는 기준 가격은 모두 null */
  kind: 'household' | 'company' | null;
  soup_count: number | null;
  side_count: number | null;
  per_week: number | null;
}

export interface PricePlanVersionRow {
  id: number;
  plan_id: number;
  effective_from: YMD;
  unit_price: number;
  created_seq: number;
  created_at: string;
}

export interface HolidayRow {
  date: YMD;
  name: string;
  source: 'bundled' | 'manual';
}

export interface StoreDayRow {
  date: YMD;
  kind: 'closed' | 'move';
  move_to: YMD | null;
  public_note: string | null;
  internal_memo: string | null;
}

/** 가게 일정의 고객별 예외: 이 집만 안 받음 / 이 집만 다른 날에 */
export interface StoreDayExceptionRow {
  date: YMD;
  customer_id: number;
  action: 'skip' | 'move';
  move_to: YMD | null;
}

export interface DayOverrideRow {
  customer_id: number;
  date: YMD;
  quantity: number | null;
  unit_price: number | null;
  public_note: string | null;
  internal_memo: string | null;
}

export interface AdjustmentRow {
  id: number;
  customer_id: number;
  month: YM;
  kind: 'percent' | 'amount';
  value: number;
  public_label: string;
  internal_memo: string | null;
  sort_order: number;
  created_at: string;
}

export interface InvoiceRow {
  id: number;
  customer_id: number;
  month: YM;
  version: number;
  status: 'issued' | 'void';
  total: number;
  prev_balance: number;
  snapshot_json: string;
  engine_version: string;
  issued_at: string;
  voided_at: string | null;
  void_reason: string | null;
}

export interface PaymentRow {
  id: number;
  customer_id: number;
  paid_on: YMD;
  amount: number;
  method: string | null;
  memo: string | null;
  created_at: string;
}

export type Origin = 'ui' | 'assistant' | 'system' | 'import';

export interface CommandLogRow {
  seq: number;
  batch_id: string;
  type: string;
  summary: string;
  payload_json: string;
  inverse_json: string;
  origin: Origin;
  retroactive: 0 | 1;
  undone_at: string | null;
  /** 새 batch가 생겨 다시 실행할 수 없게 된 시각 (COMMANDS.md 실행 취소 규칙) */
  redo_dropped_at: string | null;
  created_at: string;
}

export interface Tables {
  meta: MetaRow;
  settings: SettingRow;
  store_price_versions: StorePriceVersionRow;
  customers: CustomerRow;
  pattern_versions: PatternVersionRow;
  customer_price_versions: CustomerPriceVersionRow;
  price_plans: PricePlanRow;
  price_plan_versions: PricePlanVersionRow;
  holidays: HolidayRow;
  store_days: StoreDayRow;
  store_day_exceptions: StoreDayExceptionRow;
  day_overrides: DayOverrideRow;
  adjustments: AdjustmentRow;
  invoices: InvoiceRow;
  payments: PaymentRow;
  command_log: CommandLogRow;
}

export type TableName = keyof Tables;

/** 각 테이블의 기본키 컬럼. 행을 찾고 지우는 기준 */
export const PRIMARY_KEYS = {
  meta: ['key'],
  settings: ['key'],
  store_price_versions: ['id'],
  customers: ['id'],
  pattern_versions: ['id'],
  customer_price_versions: ['id'],
  price_plans: ['id'],
  price_plan_versions: ['id'],
  holidays: ['date'],
  store_days: ['date'],
  store_day_exceptions: ['date', 'customer_id'],
  day_overrides: ['customer_id', 'date'],
  adjustments: ['id'],
  invoices: ['id'],
  payments: ['id'],
  command_log: ['seq'],
} as const satisfies { [T in TableName]: readonly (keyof Tables[T] & string)[] };

export const TABLE_NAMES = Object.keys(PRIMARY_KEYS) as TableName[];

/** 앱이 들고 있는 DB 전체 사본. 반찬가게 규모(고객 수십 명)라 통째로 메모리에 둔다. */
export type DbState = { readonly [T in TableName]: readonly Tables[T][] };

export function emptyState(): DbState {
  return Object.fromEntries(TABLE_NAMES.map((t) => [t, []])) as unknown as DbState;
}
