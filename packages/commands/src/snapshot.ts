/**
 * 청구서 스냅샷 (BILLING_LOGIC §11, RECEIPT.md).
 * 발행할 때 저장하는 값과 마감 화면의 미리보기가 같은 함수를 쓴다 → 미리본 그대로 발행된다.
 * 출력물이므로 화면 전용 메모(internalNotes·internal_memo)는 담지 않는다 (AGENTS.md 절대 규칙 8).
 */
import {
  computePreviousBalance,
  ENGINE_VERSION,
  EngineError,
  type CancelledDay,
  type DayFlag,
  type DeliverySource,
  type InvoiceDraft,
  type YM,
  type YMD,
} from '@siwon/engine';
import { computeMonth, getSetting, invoiceRecords, paymentRecords } from './bridge';
import { CommandError } from './errors';
import type { CustomerRow, CustomerType, DbState, ReceiptStyle } from './schema';

export const SNAPSHOT_VERSION = 1;

export interface SnapshotDay {
  date: YMD;
  quantity: number;
  unitPrice: number;
  source: DeliverySource;
  movedFrom: YMD[];
  flags: DayFlag[];
  /** 영수증에 나가도 되는 문구만 */
  notes: string[];
}

export interface InvoiceSnapshot {
  snapshotVersion: number;
  engineVersion: string;
  month: YM;
  /** 1 = 처음 발행, 2부터 정정본 */
  version: number;
  /** 발행 시각(미리보기면 지금) */
  issuedAt: string;
  customer: {
    name: string;
    type: CustomerType;
    unitLabel: string;
    receiptStyle: ReceiptStyle;
    bizNo: string | null;
    contactName: string | null;
  };
  store: {
    name: string;
    phone: string;
    /** 입금 계좌 (없으면 빈 문자열) — 옛 스냅샷에는 없을 수 있다 */
    account?: string;
    /** 사업자등록번호 — 옛 스냅샷에는 없을 수 있다 */
    bizNo?: string;
  };
  days: SnapshotDay[];
  cancelled: CancelledDay[];
  draft: InvoiceDraft;
  /** 이전 잔액: 양수 = 전월 미수금, 음수 = 이전 선납액 */
  prevBalance: number;
  /** 납부하실 금액 = 청구금액 + 이전 잔액 */
  amountDue: number;
}

/** 지금 상태로 이 달 청구서를 만들면 나올 스냅샷. version은 다음에 발행할 번호 */
export function buildInvoiceSnapshot(
  state: DbState,
  customer: CustomerRow,
  month: YM,
  clock: { today: YMD; now: string },
): InvoiceSnapshot {
  let result;
  try {
    result = computeMonth(state, customer.id, month);
  } catch (e) {
    if (e instanceof EngineError && (e.code === 'NO_STORE_PRICE' || e.code === 'NO_PLAN_PRICE')) {
      throw new CommandError(
        'CALCULATION_FAILED',
        `${customer.name}: 가격이 정해지지 않은 날짜가 있어요. 설정에서 기준 가격을 먼저 넣어 주세요.`,
        e.message,
      );
    }
    throw e;
  }
  const prevBalance = computePreviousBalance({
    invoices: invoiceRecords(state, customer.id),
    payments: paymentRecords(state, customer.id),
    month,
    asOf: clock.today,
  });
  const version =
    state.invoices
      .filter((r) => r.customer_id === customer.id && r.month === month)
      .reduce((max, r) => Math.max(max, r.version), 0) + 1;
  return {
    snapshotVersion: SNAPSHOT_VERSION,
    engineVersion: ENGINE_VERSION,
    month,
    version,
    issuedAt: clock.now,
    customer: {
      name: customer.name,
      type: customer.type,
      unitLabel: customer.unit_label,
      receiptStyle: customer.receipt_style,
      bizNo: customer.biz_no,
      contactName: customer.contact_name,
    },
    store: {
      name: getSetting(state, 'store_name'),
      phone: getSetting(state, 'store_phone'),
      account: getSetting(state, 'store_account'),
      bizNo: getSetting(state, 'store_biz_no'),
    },
    days: result.calendar.days.map((d) => ({
      date: d.date,
      quantity: d.quantity,
      unitPrice: d.unitPrice,
      source: d.source,
      movedFrom: d.movedFrom,
      flags: d.flags,
      notes: d.notes,
    })),
    cancelled: result.calendar.cancelled,
    draft: result.draft,
    prevBalance,
    amountDue: result.draft.total + prevBalance,
  };
}

/** 저장된 스냅샷 읽기 */
export function parseSnapshot(json: string): InvoiceSnapshot {
  return JSON.parse(json) as InvoiceSnapshot;
}
