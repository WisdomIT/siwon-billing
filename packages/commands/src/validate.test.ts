import { describe, expect, it } from 'vitest';
import { CommandError } from './errors';
import type { Command } from './types';
import { baseSession, KIM } from './test-session';

function rejects(
  commands: Command[],
  pattern: RegExp,
  setup?: (s: ReturnType<typeof baseSession>) => void,
) {
  const s = baseSession();
  setup?.(s);
  const before = s.state;
  let error: unknown;
  try {
    s.prepare(commands);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(CommandError);
  expect((error as CommandError).message).toMatch(pattern);
  expect(s.state).toBe(before);
}

describe('명령 검증', () => {
  it('대체일은 원래 날짜 앞뒤 14일 안', () => {
    rejects(
      [{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-10' }],
      /14일 안/,
    );
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-11' }]);
    expect(s.state.store_days).toHaveLength(1);
  });

  it('대체일이 다른 가게 일정 날짜면 거부', () => {
    rejects(
      [{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' }],
      /이미 가게 일정/,
      (s) => s.run([{ type: 'storeDay.set', date: '2026-12-24', kind: 'closed' }]),
    );
  });

  it('다른 날 배달을 옮겨 오기로 한 날은 쉬는 날로 바꿀 수 없음', () => {
    rejects(
      [{ type: 'storeDay.set', date: '2026-12-24', kind: 'closed' }],
      /옮겨 오기로 한 날/,
      (s) =>
        s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' }]),
    );
  });

  it('같은 날로 옮기기, 쉬는 날에 옮길 날짜 거부', () => {
    rejects(
      [{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-25' }],
      /같아요/,
    );
    rejects(
      [{ type: 'storeDay.set', date: '2026-12-25', kind: 'closed', moveTo: '2026-12-24' }],
      /넣지 않아요/,
    );
  });

  it('잘못된 날짜·숫자', () => {
    rejects([{ type: 'storeDay.set', date: '2026-02-30', kind: 'closed' }], /올바르지 않아요/);
    rejects(
      [{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-10', quantity: 1.5 }],
      /소수점/,
    );
    rejects(
      [{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-10', quantity: -1 }],
      /0보다 작을/,
    );
    rejects(
      [{ type: 'price.addStoreVersion', effectiveFrom: '2026-12-10', unitPrice: 4500.5 }],
      /소수점/,
    );
    rejects(
      [
        {
          type: 'pattern.addVersion',
          customerId: KIM,
          effectiveFrom: '2026-12-10',
          quantities: { mon: 1, xyz: 1 } as never,
        },
      ],
      /요일/,
    );
  });

  it('이날만 바꾸기는 수량이나 단가 중 하나 필요', () => {
    rejects([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-10' }], /하나는 넣어/);
  });

  it('없는 고객·보관된 고객', () => {
    rejects(
      [{ type: 'dayOverride.set', customerId: 99, date: '2026-12-10', quantity: 1 }],
      /찾지 못했어요/,
    );
    rejects(
      [
        {
          type: 'pattern.addVersion',
          customerId: KIM,
          effectiveFrom: '2026-12-10',
          quantities: { mon: 1 },
        },
      ],
      /보관된 고객/,
      (s) => s.run([{ type: 'customer.archive', id: KIM }]),
    );
  });

  it('보관했다가 다시 사용', () => {
    const s = baseSession();
    s.run([{ type: 'customer.archive', id: KIM }]);
    expect(s.state.customers.find((c) => c.id === KIM)?.archived_at).not.toBeNull();
    s.run([{ type: 'customer.restore', id: KIM }]);
    expect(s.state.customers.find((c) => c.id === KIM)?.archived_at).toBeNull();
  });

  it('조정은 영수증 문구가 필요하고 0은 안 됨', () => {
    rejects(
      [
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-12',
          kind: 'amount',
          value: 1000,
          publicLabel: '  ',
        },
      ],
      /문구/,
    );
    rejects(
      [
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-12',
          kind: 'amount',
          value: 0,
          publicLabel: '할인',
        },
      ],
      /0은/,
    );
    rejects(
      [
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-12',
          kind: 'percent',
          value: -20_000,
          publicLabel: '할인',
        },
      ],
      /너무 작아요/,
    );
  });

  it('같은 달 두 번 발행 거부, 다시 발행 안내', () => {
    rejects([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }], /다시 발행/, (s) =>
      s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }]),
    );
    rejects(
      [{ type: 'invoice.reissue', customerId: KIM, month: '2026-11', reason: '정정' }],
      /아직 발행되지/,
    );
  });

  it('입금 0원 거부, 환불(음수)은 허용', () => {
    rejects([{ type: 'payment.add', customerId: KIM, paidOn: '2026-12-01', amount: 0 }], /0은/);
    const s = baseSession();
    s.run([
      { type: 'payment.add', customerId: KIM, paidOn: '2026-12-01', amount: -5000, memo: '환불' },
    ]);
    expect(s.state.payments[0]?.amount).toBe(-5000);
  });

  it('마지막 남은 배달 요일은 지울 수 없음, 정정은 가능', () => {
    rejects([{ type: 'pattern.removeVersion', versionId: 1 }], /지울 수 없어요/);
    const s = baseSession();
    s.run([{ type: 'pattern.correctVersion', versionId: 1, quantities: { tue: 1 } }], {
      retroactive: true,
    });
    expect(s.days(KIM)).toEqual([1, 8, 15, 22, 29]);
  });

  it('설정 값 검사', () => {
    rejects([{ type: 'settings.update', key: 'rounding_unit', value: '50' }], /끝전/);
    rejects([{ type: 'settings.update', key: 'same_day_cutoff', value: '9시' }], /09:00/);
    rejects([{ type: 'settings.update', key: 'nope' as never, value: '1' }], /설정 항목/);
    rejects(
      [{ type: 'settings.update', key: 'dismissed_holidays', value: '2026-12-25,25일' }],
      /공휴일/,
    );
    const s = baseSession();
    s.run([
      {
        type: 'settings.update',
        key: 'dismissed_holidays',
        value: '2026-12-25, 2026-10-09,2026-12-25',
      },
    ]);
    expect(s.state.settings.find((r) => r.key === 'dismissed_holidays')?.value).toBe(
      '2026-10-09,2026-12-25',
    );
  });

  it('batch 안에서 하나라도 틀리면 아무것도 적용하지 않는다', () => {
    rejects(
      [
        { type: 'storeDay.set', date: '2026-12-25', kind: 'closed' },
        { type: 'dayOverride.set', customerId: 99, date: '2026-12-10', quantity: 1 },
      ],
      /찾지 못했어요/,
    );
  });

  it('가게 기본 단가가 없는 날짜에 배달이 생기면 거부하고 안내', () => {
    rejects(
      [
        {
          type: 'customer.create',
          customerType: 'household',
          name: '최씨네',
          initialPattern: { effectiveFrom: '2025-06-01', quantities: { mon: 1 } },
        },
      ],
      /기본 단가를 먼저/,
    );
  });

  it('발행 스냅샷에는 화면 전용 메모가 들어가지 않는다 (절대 규칙 8)', () => {
    const s = baseSession();
    s.run(
      [
        {
          type: 'storeDay.set',
          date: '2026-11-27',
          kind: 'closed',
          publicNote: '가게 휴무',
          internalMemo: '집안 행사',
        },
        {
          type: 'dayOverride.set',
          customerId: KIM,
          date: '2026-11-25',
          quantity: 2,
          internalMemo: '전화로 부탁',
        },
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-11',
          kind: 'amount',
          value: -1000,
          publicLabel: '할인',
          internalMemo: '단골 서비스',
        },
        { type: 'invoice.issue', customerId: KIM, month: '2026-11' },
      ],
      { retroactive: true },
    );
    const snap = s.state.invoices[0]?.snapshot_json ?? '';
    expect(snap).toContain('가게 휴무');
    for (const memo of ['집안 행사', '전화로 부탁', '단골 서비스'])
      expect(snap).not.toContain(memo);
  });
});
