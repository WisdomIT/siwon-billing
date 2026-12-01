import { describe, expect, it } from 'vitest';
import { CommandError } from './errors';
import { prepareRedo, prepareUndo, redoTarget, undoTarget } from './history';
import { emptyState } from './schema';
import { baseSession, clock, dataOnly, KIM, PARK, Session } from './test-session';

describe('실행 취소·다시 실행', () => {
  it('여러 batch를 모두 되돌리면 처음 데이터, 다시 실행하면 같은 데이터', () => {
    const s = baseSession();
    const start = dataOnly(s.state);
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' }]);
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-10',
        quantities: { tue: 1, thu: 1 },
      },
      { type: 'dayOverride.set', customerId: KIM, date: '2026-12-31', quantity: 3 },
    ]);
    s.run([
      { type: 'customer.update', id: PARK, changes: { name: '박씨 댁', phone: '010-0000-0000' } },
    ]);
    const end = dataOnly(s.state);
    const endTotal = s.month(KIM).draft.total;

    s.undo();
    s.undo();
    s.undo();
    expect(dataOnly(s.state)).toEqual(start);
    expect(s.month(KIM).draft.total).toBe(52_000);

    s.redo();
    s.redo();
    s.redo();
    expect(dataOnly(s.state)).toEqual(end);
    expect(s.month(KIM).draft.total).toBe(endTotal);
    expect(redoTarget(s.state)).toBeNull();
  });

  it('고객 등록을 되돌리면 고객·요일·단가가 함께 사라지고, 다시 실행하면 같은 번호로 돌아온다', () => {
    const s = new Session();
    s.run([{ type: 'price.addStoreVersion', effectiveFrom: '2026-12-01', unitPrice: 4000 }]);
    s.run([
      {
        type: 'customer.create',
        customerType: 'company',
        name: 'B회사',
        initialPattern: { effectiveFrom: '2026-12-01', quantities: { mon: 10 } },
        initialPrice: { mode: 'fixed', unitPrice: 5000 },
      },
    ]);
    const created = dataOnly(s.state);
    s.undo();
    expect(s.state.customers).toEqual([]);
    expect(s.state.pattern_versions).toEqual([]);
    expect(s.state.customer_price_versions).toEqual([]);
    s.redo();
    expect(dataOnly(s.state)).toEqual(created);
    expect(s.state.customers[0]?.id).toBe(1);
    expect(s.state.pattern_versions[0]?.created_seq).toBe(2);
  });

  it('되돌린 뒤 새로 적용하면 다시 실행 목록이 비워진다', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'closed' }]);
    s.undo();
    expect(redoTarget(s.state)).not.toBeNull();
    s.run([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-16', quantity: 0 }]);
    expect(redoTarget(s.state)).toBeNull();
    expect(() => prepareRedo(s.state, clock())).toThrow(CommandError);
    // 새 작업을 되돌려도 비워진 작업(쉬는 날)은 다시 살아나지 않는다
    s.undo();
    expect(redoTarget(s.state)?.map((r) => r.type)).toEqual(['dayOverride.set']);
    s.redo();
    expect(redoTarget(s.state)).toBeNull();
    expect(s.state.store_days).toEqual([]);
  });

  it('순서대로만 되돌린다 (가장 최근 batch부터)', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'closed' }]);
    s.run([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-16', quantity: 0 }]);
    const target = undoTarget(s.state);
    expect(target?.map((r) => r.type)).toEqual(['dayOverride.set']);
    s.undo();
    expect(s.state.day_overrides).toEqual([]);
    expect(s.state.store_days).toHaveLength(1);
  });

  it('이전 값이 있던 이날만 바꾸기를 되돌리면 이전 값으로 돌아온다', () => {
    const s = baseSession();
    s.run([
      {
        type: 'dayOverride.set',
        customerId: KIM,
        date: '2026-12-16',
        quantity: 2,
        internalMemo: '첫 메모',
      },
    ]);
    s.run([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-16', quantity: 0 }]);
    s.undo();
    expect(s.state.day_overrides).toEqual([
      {
        customer_id: KIM,
        date: '2026-12-16',
        quantity: 2,
        unit_price: null,
        public_note: null,
        internal_memo: '첫 메모',
      },
    ]);
  });

  it('지난 날짜를 바꾸는 실행 취소도 확인을 받는다', () => {
    const s = baseSession();
    s.run([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-16', quantity: 0 }]);
    s.today = '2026-12-20';
    const p = prepareUndo(s.state, clock(s.today));
    expect(p.requires.retroactive).toBe(true);
    expect(() => s.undo()).toThrow(CommandError);
    s.undo({ retroactive: true });
    expect(s.state.day_overrides).toEqual([]);
  });

  it('발행 실행 취소: 한 번 더 확인, 지우지 않고 무효로 남기며 다시 실행할 수 없다', () => {
    const s = baseSession();
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }]);
    expect(() => s.undo()).toThrow(/한 번 더 확인/);
    s.undo({ moneyRecords: true });
    expect(s.state.invoices).toHaveLength(1);
    expect(s.state.invoices[0]).toMatchObject({ status: 'void', void_reason: '실행 취소' });
    expect(redoTarget(s.state)).toBeNull();
    // 다시 발행하면 v2
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }]);
    expect(s.state.invoices.map((i) => [i.version, i.status])).toEqual([
      [1, 'void'],
      [2, 'issued'],
    ]);
  });

  it('재발행을 되돌리면 v2는 무효, v1은 다시 유효', () => {
    const s = baseSession();
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }]);
    s.run([{ type: 'invoice.reissue', customerId: KIM, month: '2026-11', reason: '다시 보냄' }]);
    s.undo({ moneyRecords: true });
    expect(s.state.invoices.map((i) => [i.version, i.status])).toEqual([
      [1, 'issued'],
      [2, 'void'],
    ]);
  });

  it('입금 실행 취소는 한 번 더 확인하고, 다시 실행할 수 있다', () => {
    const s = baseSession();
    s.run([{ type: 'payment.add', customerId: KIM, paidOn: '2026-12-01', amount: 10_000 }]);
    expect(() => s.undo()).toThrow(CommandError);
    s.undo({ moneyRecords: true });
    expect(s.state.payments).toEqual([]);
    s.redo({ moneyRecords: true });
    expect(s.state.payments.map((p) => [p.id, p.amount])).toEqual([[1, 10_000]]);
  });

  it('되돌릴 것이 없으면 알려 준다', () => {
    expect(() => prepareUndo(emptyState(), clock())).toThrow(/되돌릴 작업이 없어요/);
    expect(() => prepareRedo(emptyState(), clock())).toThrow(/다시 할 작업이 없어요/);
  });
});
