import { emptyState, prepareBatch, type Command, type DbState } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import { closingRows, summarize } from './closing';

const clock = { today: '2026-12-31', now: '2026-12-31T18:00:00+09:00' };
let n = 0;
function run(state: DbState, commands: Command[]): DbState {
  n += 1;
  return prepareBatch(state, { id: `c${n}`, origin: 'ui', summary: '작업', commands }, clock)
    .nextState;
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
      name: '새집',
      initialPattern: { effectiveFrom: '2027-01-04', quantities: { mon: 1 } },
    },
  ]);
}

describe('마감 정리', () => {
  it('배달이 있으면 발행 전, 없으면 청구할 것 없음', () => {
    const rows = closingRows(base(), '2026-12', clock);
    expect(rows.map((r) => [r.customer.name, r.status])).toEqual([
      ['김씨네', 'ready'],
      ['새집', 'empty'],
    ]);
    const sum = summarize(rows);
    expect(sum.ready).toHaveLength(1);
    expect(sum.monthTotal).toBe(52_000);
  });

  it('TC45 발행하면 발행함, 그 뒤 배달이 바뀌면 발행 뒤 바뀜, 입금은 바뀜으로 보지 않는다', () => {
    let s = run(base(), [{ type: 'invoice.issue', customerId: 1, month: '2026-12' }]);
    expect(closingRows(s, '2026-12', clock)[0]?.status).toBe('issued');
    s = run(s, [{ type: 'payment.add', customerId: 1, paidOn: '2026-12-31', amount: 1000 }]);
    expect(closingRows(s, '2026-12', clock)[0]?.status).toBe('issued');
    s = run(s, [{ type: 'dayOverride.set', customerId: 1, date: '2026-12-02', quantity: 0 }]);
    const row = closingRows(s, '2026-12', clock)[0];
    expect(row?.status).toBe('changed');
    expect(row?.issued?.draft.total).toBe(52_000);
    expect(row?.current?.draft.total).toBe(48_000);
    expect(row?.diff).toBe(-4000);
    // 다음 달에 정정하면 다시 '발행함'
    s = run(s, [
      {
        type: 'adjustment.add',
        customerId: 1,
        month: '2027-01',
        kind: 'amount',
        value: -4000,
        publicLabel: '12월 정정',
      },
    ]);
    const after = closingRows(s, '2026-12', clock)[0];
    expect(after?.status).toBe('issued');
    expect(after?.corrected).toBe(-4000);
  });

  it('합쳐진 날은 확인할 것으로 센다', () => {
    const s = run(base(), [
      { type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' },
    ]);
    const rows = closingRows(s, '2026-12', clock);
    expect(rows[0]?.warnings).toEqual([
      { date: '2026-12-23', text: '옮긴 배달이 원래 배달과 겹쳐 합쳐졌어요' },
    ]);
    expect(summarize(rows).warningCount).toBe(1);
  });
});
