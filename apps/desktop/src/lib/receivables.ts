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

export const PAY_STATUS_TEXT = { unpaid: '미납', partial: '일부', paid: '완납' } as const;

/** 입금 방법 기본 목록 (HANDOFF Q10: 자유 선택 목록) */
export const PAY_METHODS = ['계좌이체', '현금', '카드'] as const;
