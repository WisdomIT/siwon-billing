/** 'YYYY-MM-DD' 로컬 날짜 */
export type YMD = string;
/** 'YYYY-MM' */
export type YM = string;

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/** 버전 공통: 시작일(포함) + 생성 순번. 같은 시작일이면 createdSeq가 큰 것이 이긴다. */
export interface Versioned {
  effectiveFrom: YMD;
  createdSeq: number;
}

/**
 * 수량을 정하는 방식 (BILLING_LOGIC §3)
 * - fixed: 요일별 수량 그대로 배달
 * - daily: 그날그날 주문을 받아 적는다. 요일별 수량은 '보통 인분'(참고)일 뿐이고,
 *   적지 않은 날은 0으로 계산하며 '안 적음'으로 알려 준다
 */
export type QuantityMode = 'fixed' | 'daily';

/** 요일별 기본 수량. 없는 요일 = 배달 없음. `{}` = 배달 중단 */
export interface PatternVersion extends Versioned {
  quantities: Partial<Record<Weekday, number>>;
  /** 없으면 fixed */
  quantityMode?: QuantityMode;
}

export interface StorePriceVersion extends Versioned {
  unitPrice: number;
}

/**
 * 고객 단가 버전 (BILLING_LOGIC §4)
 * - inherit: 가게 기본 단가
 * - plan: 기준 가격(예: "가정 주3회") 중 하나. 기준 가격의 단가 변경을 따라간다
 * - fixed: 이 고객만 따로 정한 단가
 */
export type CustomerPriceVersion =
  | (Versioned & { mode: 'inherit' })
  | (Versioned & { mode: 'plan'; planId: number })
  | (Versioned & { mode: 'fixed'; unitPrice: number });

export interface CustomerRules {
  patternVersions: readonly PatternVersion[];
  priceVersions: readonly CustomerPriceVersion[];
}

export interface StoreRules {
  /** 가게 기본 단가 (기준 가격을 고르지 않은 고객) */
  priceVersions: readonly StorePriceVersion[];
  /** 기준 가격별 단가 버전 (planId → 버전들) */
  plans?: Readonly<Record<number, readonly StorePriceVersion[]>>;
}

/** 가게 전체 일정: 그날 예정된 모든 배달을 취소하거나 다른 날로 옮긴다. */
export interface StoreDay {
  date: YMD;
  kind: 'closed' | 'move';
  moveTo?: YMD;
  publicNote?: string;
  internalMemo?: string;
}

/**
 * 가게 일정의 고객별 예외: 가게가 쉬거나 옮기는 날, 이 고객만 다르게 (BILLING_LOGIC §5)
 * skip = 이 고객은 그날 안 받음, move = 이 고객은 moveTo에 받음
 */
export interface StoreDayException {
  date: YMD;
  action: 'skip' | 'move';
  moveTo?: YMD;
}

/** 고객 한 명의 "이날만 바꾸기". quantity·unitPrice는 '설정' 의미(0 = 미배달 / 무료) */
export interface DayOverride {
  date: YMD;
  quantity?: number;
  unitPrice?: number;
  publicNote?: string;
  internalMemo?: string;
}

export type DeliverySource = 'pattern' | 'moved' | 'override_added';
export type DayFlag = 'MERGED' | 'CLOSED_BUT_OVERRIDDEN';

export interface DeliveryDay {
  date: YMD;
  quantity: number;
  unitPrice: number;
  source: DeliverySource;
  /** 가게 일정으로 이 날짜로 옮겨 온 원래 날짜들 */
  movedFrom: YMD[];
  flags: DayFlag[];
  /** 영수증에 나가도 되는 문구 */
  notes: string[];
  /** 화면 툴팁 전용. 영수증·출력물에 쓰지 말 것 (AGENTS.md 절대 규칙 8) */
  internalNotes: string[];
  /** 이날만 바꾸기로 수량을 정했는지 */
  quantityOverridden: boolean;
  /** 이날만 바꾸기로 단가를 정했는지 */
  priceOverridden: boolean;
}

export interface CancelledDay {
  date: YMD;
  reason: 'store_closed' | 'customer_skip';
  /** 취소되기 전 수량 */
  quantity: number;
  publicNote?: string;
}

export interface CalendarWarning {
  code: DayFlag;
  date: YMD;
}

/** 매일 주문받는 고객의, 아직 수량을 적지 않은 날. 청구에는 0으로 들어간다 */
export interface UnconfirmedDay {
  date: YMD;
  /** 보통 인분(참고). 청구에 쓰지 않는다 */
  usualQuantity: number;
  /** 가게 일정으로 이 날짜로 옮겨 온 원래 날짜들 */
  movedFrom: YMD[];
}

export interface CalendarResult {
  month: YM;
  days: DeliveryDay[];
  cancelled: CancelledDay[];
  warnings: CalendarWarning[];
  /** 수량을 적어야 하는데 아직 안 적은 날 (날짜 오름차순). 엔진은 오늘을 모르므로 앞날도 들어 있다 */
  unconfirmed: UnconfirmedDay[];
}

export interface ChargeLine {
  unitPrice: number;
  quantity: number;
  amount: number;
  dates: YMD[];
}

export interface Adjustment {
  kind: 'percent' | 'amount';
  /** percent: 베이시스포인트(1% = 100), amount: 원. 둘 다 부호 포함 */
  value: number;
  publicLabel: string;
  sortOrder: number;
  internalMemo?: string;
}

/** 청구서에 나가는 조정 줄. internalMemo는 의도적으로 담지 않는다. */
export interface AdjustmentLine {
  kind: 'percent' | 'amount';
  value: number;
  publicLabel: string;
  amount: number;
}

export type RoundingUnit = 0 | 10 | 100 | 1000;

export type InvoiceWarningCode = 'NEGATIVE_TOTAL';

export interface InvoiceDraft {
  lines: ChargeLine[];
  subtotal: number;
  adjustments: AdjustmentLine[];
  /** 끝전 정리 전 금액 */
  preRoundingTotal: number;
  roundingUnit: RoundingUnit;
  /** 끝전 정리 금액(0 이하). 0이 아니면 영수증에 한 줄로 표시 */
  rounding: number;
  /** 청구금액 (이전 잔액 제외) */
  total: number;
  warnings: InvoiceWarningCode[];
}

export interface IssuedInvoiceRecord {
  id: string | number;
  month: YM;
  version: number;
  status: 'issued' | 'void';
  total: number;
  issuedOn: YMD;
}

export interface PaymentRecord {
  paidOn: YMD;
  /** 환불은 음수 */
  amount: number;
}

export type InvoicePaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface InvoiceAllocation {
  id: string | number;
  month: YM;
  total: number;
  allocated: number;
  remaining: number;
  status: InvoicePaymentStatus;
}

export interface BalanceResult {
  totalBilled: number;
  totalPaid: number;
  /** 양수 = 미수금, 음수 = 선납 */
  balance: number;
  invoices: InvoiceAllocation[];
}

export type LockCode = 'RETROACTIVE_CHANGE' | 'ISSUED_MONTH_AFFECTED';

export interface DayValue {
  quantity: number;
  unitPrice: number;
}

export interface DayChange {
  date: YMD;
  before: DayValue | null;
  after: DayValue | null;
}

export interface CalendarDiff {
  changes: DayChange[];
  /** 잠긴 날짜(잠금일 이전 또는 발행된 달) 중 결과가 바뀐 날짜 */
  lockedChanges: YMD[];
  issuedMonthsAffected: YM[];
  codes: LockCode[];
}
