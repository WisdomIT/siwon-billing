/**
 * 수금 화면용 정리 (UX.md 수금, BILLING_LOGIC §10).
 * 잔액·청구서별 상태는 엔진 computeBalance(FIFO)로 계산하고 저장하지 않는다.
 */
import {
  invoiceRecords,
  paymentRecords,
  type CustomerRow,
  type DbState,
  type PaymentRow,
} from '@siwon/commands';
import {
  computeBalance,
  type BalanceResult,
  type InvoiceAllocation,
  type YM,
  type YMD,
} from '@siwon/engine';

export interface ReceivableRow {
  customer: CustomerRow;
  balance: BalanceResult;
  /** 아직 덜 받은 청구서 (오래된 것부터) */
  unpaid: InvoiceAllocation[];
  /** 입금 기록 (최근 것부터) */
  payments: PaymentRow[];
}

export function receivables(state: DbState, today: YMD): ReceivableRow[] {
  const rows: ReceivableRow[] = [];
  for (const c of state.customers) {
    const hasInvoice = state.invoices.some((r) => r.customer_id === c.id);
    const payments = state.payments
      .filter((p) => p.customer_id === c.id)
      .sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.id - a.id);
    // 청구서도 입금도 없는 고객은 수금 화면에 보일 것이 없다
    if (!hasInvoice && payments.length === 0) continue;
    const balance = computeBalance({
      invoices: invoiceRecords(state, c.id),
      payments: paymentRecords(state, c.id),
      asOf: today,
    });
    rows.push({
      customer: c,
      balance,
      unpaid: balance.invoices.filter((i) => i.remaining > 0),
      payments,
    });
  }
  return rows;
}

export interface ReceivableSummary {
  /** 아직 안 낸 분 */
  unpaidCount: number;
  unpaidTotal: number;
  /** 미리 낸 분(선납) */
  prepaidCount: number;
}

export function summarizeReceivables(rows: ReceivableRow[]): ReceivableSummary {
  const unpaid = rows.filter((r) => r.balance.balance > 0);
  return {
    unpaidCount: unpaid.length,
    unpaidTotal: unpaid.reduce((n, r) => n + r.balance.balance, 0),
    prepaidCount: rows.filter((r) => r.balance.balance < 0).length,
  };
}

/** 기본 정렬: 미수금 큰 순, 같으면 이름 순 */
export function sortByOwed(rows: ReceivableRow[]): ReceivableRow[] {
  return [...rows].sort(
    (a, b) =>
      b.balance.balance - a.balance.balance || a.customer.name.localeCompare(b.customer.name, 'ko'),
  );
}

/** 수금 표의 한 줄: 보는 달의 영수증 하나와 그 전 달에 남은 미수금 */
export interface MonthReceivable {
  row: ReceivableRow;
  /** 보는 달에 발행한 영수증 (없으면 null) */
  invoice: InvoiceAllocation | null;
  /** 보는 달보다 이전 달에 남은 미수금 */
  earlier: number;
  /** 이 줄의 미수금 (보는 달 + 이전 달) */
  owed: number;
}

/**
 * 보는 달의 수금 표. 그 달에 영수증이 있거나 이전 달 미수금이 남은 고객만 나온다.
 * 미입금 고객이 위(미수금 큰 순), 같으면 이름 순.
 */
export function monthReceivables(rows: ReceivableRow[], month: YM): MonthReceivable[] {
  const out: MonthReceivable[] = [];
  for (const row of rows) {
    const invoice = row.balance.invoices.find((i) => i.month === month) ?? null;
    const earlier = row.balance.invoices
      .filter((i) => i.month < month)
      .reduce((n, i) => n + i.remaining, 0);
    if (!invoice && earlier === 0) continue;
    out.push({ row, invoice, earlier, owed: (invoice?.remaining ?? 0) + earlier });
  }
  return out.sort(
    (a, b) => b.owed - a.owed || a.row.customer.name.localeCompare(b.row.customer.name, 'ko'),
  );
}

export interface MonthReceivableSummary {
  /** 보는 달 청구 금액 / 입금액 / 미수금 */
  billed: number;
  paid: number;
  unpaid: number;
  /** 미수금이 남은 고객 수 (이전 달 포함) */
  unpaidCount: number;
  /** 이전 달에 남은 미수금 합계 */
  earlier: number;
}

export function summarizeMonth(rows: MonthReceivable[]): MonthReceivableSummary {
  return {
    billed: rows.reduce((n, r) => n + (r.invoice?.total ?? 0), 0),
    paid: rows.reduce((n, r) => n + (r.invoice?.allocated ?? 0), 0),
    unpaid: rows.reduce((n, r) => n + (r.invoice?.remaining ?? 0), 0),
    unpaidCount: rows.filter((r) => r.owed > 0).length,
    earlier: rows.reduce((n, r) => n + r.earlier, 0),
  };
}

export const PAY_STATUS_TEXT = {
  unpaid: '미입금',
  partial: '일부 입금',
  paid: '입금 완료',
} as const;

/** 입금 방법 기본 목록 (HANDOFF Q10: 자유 선택 목록) */
export const PAY_METHODS = ['계좌이체', '현금', '카드'] as const;
