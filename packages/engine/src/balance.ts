import { assertInteger } from './errors';
import type {
  BalanceResult,
  InvoiceAllocation,
  IssuedInvoiceRecord,
  PaymentRecord,
  YM,
  YMD,
} from './types';

export interface ComputeBalanceInput {
  invoices: readonly IssuedInvoiceRecord[];
  payments: readonly PaymentRecord[];
  /** 이 날짜까지(포함)의 발행·입금만 본다 */
  asOf: YMD;
}

function activeInvoices(invoices: readonly IssuedInvoiceRecord[], asOf: YMD) {
  return invoices
    .filter((i) => i.status === 'issued' && i.issuedOn <= asOf)
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : a.version - b.version));
}

function paidUpTo(payments: readonly PaymentRecord[], asOf: YMD): number {
  return payments
    .filter((p) => p.paidOn <= asOf)
    .reduce((sum, p) => {
      assertInteger(p.amount, `payment ${p.paidOn}`);
      return sum + p.amount;
    }, 0);
}

/**
 * 잔액 = Σ 유효 청구서 청구금액 − Σ 입금 (BILLING_LOGIC §10)
 * 청구서별 상태는 입금을 오래된 청구서부터 배분(FIFO)해서 계산하고, 배분 결과는 저장하지 않는다.
 */
export function computeBalance(input: ComputeBalanceInput): BalanceResult {
  const invoices = activeInvoices(input.invoices, input.asOf);
  const totalPaid = paidUpTo(input.payments, input.asOf);

  let pool = totalPaid;
  const allocations: InvoiceAllocation[] = invoices.map((inv) => {
    assertInteger(inv.total, `invoice ${inv.month} total`);
    if (inv.total <= 0) {
      pool -= inv.total; // 음수 청구서는 다음 청구서에 쓸 수 있는 금액이 된다
      return {
        id: inv.id,
        month: inv.month,
        total: inv.total,
        allocated: 0,
        remaining: 0,
        status: 'paid',
      };
    }
    const allocated = Math.max(0, Math.min(pool, inv.total));
    pool -= allocated;
    const remaining = inv.total - allocated;
    const status = remaining === 0 ? 'paid' : allocated > 0 ? 'partial' : 'unpaid';
    return { id: inv.id, month: inv.month, total: inv.total, allocated, remaining, status };
  });

  const totalBilled = invoices.reduce((sum, i) => sum + i.total, 0);
  return { totalBilled, totalPaid, balance: totalBilled - totalPaid, invoices: allocations };
}

export interface PreviousBalanceInput {
  invoices: readonly IssuedInvoiceRecord[];
  payments: readonly PaymentRecord[];
  /** 지금 발행하려는 청구서의 월 */
  month: YM;
  /** 발행 시점 */
  asOf: YMD;
}

/**
 * 이전 잔액(M월 청구서) = M월 이전 발행분 합 − 발행 시점까지 입금 합
 * 양수 = "전월 미수금", 음수 = "이전 선납액", 0 = 표시 생략
 */
export function computePreviousBalance(input: PreviousBalanceInput): number {
  const billedBefore = activeInvoices(input.invoices, input.asOf)
    .filter((i) => i.month < input.month)
    .reduce((sum, i) => sum + i.total, 0);
  return billedBefore - paidUpTo(input.payments, input.asOf);
}
