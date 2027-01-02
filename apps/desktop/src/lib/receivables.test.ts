import { emptyState, prepareBatch, type Command, type DbState } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import {
  monthReceivables,
  receivables,
  sortByOwed,
  summarizeMonth,
  summarizeReceivables,
} from './receivables';

let n = 0;
function run(state: DbState, commands: Command[], today = '2026-12-31'): DbState {
  n += 1;
  return prepareBatch(
    state,
    { id: `r${n}`, origin: 'ui', summary: '작업', commands },
    {
      today,
      now: `${today}T18:00:00+09:00`,
    },
  ).nextState;
}

function base(): DbState {
  return run(emptyState(), [
    { type: 'price.addStoreVersion', effectiveFrom: '2000-01-01', unitPrice: 4000 },
    {
      type: 'customer.create',
      customerType: 'household',
      name: '김씨네',
      initialPattern: { effectiveFrom: '2026-03-01', quantities: { mon: 1, wed: 1, fri: 1 } },
    },
    {
      type: 'customer.create',
      customerType: 'household',
      name: '박씨네',
      initialPattern: { effectiveFrom: '2026-03-01', quantities: { tue: 1, thu: 1 } },
    },
    {
      type: 'customer.create',
      customerType: 'household',
      name: '새집',
      initialPattern: { effectiveFrom: '2027-01-04', quantities: { mon: 1 } },
    },
  ]);
}

describe('수금 정리', () => {
  it('청구서·입금이 없는 고객은 빠지고, 미수금 큰 순으로', () => {
    let s = base();
    s = run(s, [
      { type: 'invoice.issue', customerId: 1, month: '2026-11' },
      { type: 'invoice.issue', customerId: 1, month: '2026-12' },
      { type: 'invoice.issue', customerId: 2, month: '2026-12' },
    ]);
    const rows = sortByOwed(receivables(s, '2026-12-31'));
    expect(rows.map((r) => r.customer.name)).toEqual(['김씨네', '박씨네']);
    const sum = summarizeReceivables(rows);
    expect(sum.unpaidCount).toBe(2);
    expect(sum.unpaidTotal).toBe(rows.reduce((t, r) => t + r.balance.balance, 0));
    expect(sum.unpaidTotal).toBeGreaterThan(0);
  });

  it('입금은 오래된 청구서부터 채운다(FIFO): 11월 완납, 12월 일부', () => {
    let s = base();
    s = run(s, [
      { type: 'invoice.issue', customerId: 1, month: '2026-11' },
      { type: 'invoice.issue', customerId: 1, month: '2026-12' },
    ]);
    const novTotal = s.invoices.find((i) => i.month === '2026-11')?.total ?? 0;
    s = run(s, [
      { type: 'payment.add', customerId: 1, paidOn: '2026-12-31', amount: novTotal + 10_000 },
    ]);
    const kim = receivables(s, '2026-12-31')[0];
    expect(kim?.balance.invoices.map((i) => i.status)).toEqual(['paid', 'partial']);
    expect(kim?.unpaid.map((i) => i.month)).toEqual(['2026-12']);
    expect(kim?.payments).toHaveLength(1);
  });

  it('더 많이 내면 선납, 아직 안 온 날짜의 입금은 오늘 기준에서 빠진다', () => {
    let s = base();
    s = run(s, [{ type: 'payment.add', customerId: 2, paidOn: '2026-12-20', amount: 50_000 }]);
    s = run(s, [{ type: 'payment.add', customerId: 2, paidOn: '2027-01-05', amount: 1_000 }]);
    const rows = receivables(s, '2026-12-31');
    expect(rows[0]?.balance.balance).toBe(-50_000);
    expect(summarizeReceivables(rows).prepaidCount).toBe(1);
  });

  it('달별 표: 그 달 영수증과 이전 달 미수금을 나눠 보여 준다', () => {
    let s = base();
    s = run(s, [
      { type: 'invoice.issue', customerId: 1, month: '2026-11' },
      { type: 'invoice.issue', customerId: 1, month: '2026-12' },
      { type: 'invoice.issue', customerId: 2, month: '2026-11' },
    ]);
    const nov1 = s.invoices.find((i) => i.customer_id === 1 && i.month === '2026-11')?.total ?? 0;
    const dec1 = s.invoices.find((i) => i.customer_id === 1 && i.month === '2026-12')?.total ?? 0;
    const nov2 = s.invoices.find((i) => i.customer_id === 2)?.total ?? 0;
    const rows = receivables(s, '2026-12-31');

    // 12월: 김씨네는 12월 영수증 + 11월 미수금, 박씨네는 12월 영수증이 없어도 11월 미수금 때문에 나온다
    const dec = monthReceivables(rows, '2026-12');
    expect(dec.map((r) => r.row.customer.name)).toEqual(['김씨네', '박씨네']);
    expect(dec[0]).toMatchObject({ earlier: nov1, owed: nov1 + dec1 });
    expect(dec[1]).toMatchObject({ invoice: null, earlier: nov2, owed: nov2 });
    expect(summarizeMonth(dec)).toEqual({
      billed: dec1,
      paid: 0,
      unpaid: dec1,
      unpaidCount: 2,
      earlier: nov1 + nov2,
    });

    // 11월을 모두 입금하면 12월 표에서 박씨네는 빠진다
    s = run(s, [
      { type: 'payment.add', customerId: 1, paidOn: '2026-12-31', amount: nov1 },
      { type: 'payment.add', customerId: 2, paidOn: '2026-12-31', amount: nov2 },
    ]);
    const after = monthReceivables(receivables(s, '2026-12-31'), '2026-12');
    expect(after.map((r) => r.row.customer.name)).toEqual(['김씨네']);
    expect(after[0]?.earlier).toBe(0);
    const nov = monthReceivables(receivables(s, '2026-12-31'), '2026-11');
    expect(summarizeMonth(nov)).toMatchObject({
      billed: nov1 + nov2,
      paid: nov1 + nov2,
      unpaid: 0,
    });
  });
});
