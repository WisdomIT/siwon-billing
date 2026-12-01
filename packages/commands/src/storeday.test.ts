// 가게 일정 집마다 다르게 (BILLING_LOGIC §5, TC40~TC42)
import { describe, expect, it } from 'vitest';
import { ACOMPANY, baseSession, KIM, PARK } from './test-session';

describe('가게 일정: 집마다 다르게', () => {
  it('TC40 쉼 + 김씨네만 26일, A회사는 빠짐', () => {
    const s = baseSession();
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'closed',
        publicNote: '성탄절 휴무',
        exceptions: [{ customerId: KIM, action: 'move', moveTo: '2026-12-26' }],
      },
    ]);
    expect(s.days(KIM)).toContain(26);
    expect(s.month(KIM).draft.total).toBe(52_000);
    expect(s.month(ACOMPANY).draft.total).toBe(330 * 6000);
  });

  it('TC41 모두 24일로 + 김씨네만 안 받음', () => {
    const s = baseSession();
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'move',
        moveTo: '2026-12-24',
        exceptions: [{ customerId: KIM, action: 'skip' }],
      },
    ]);
    expect(s.month(KIM).draft.total).toBe(48_000);
    expect(s.month(ACOMPANY).calendar.days.find((d) => d.date === '2026-12-24')?.quantity).toBe(20);
  });

  it('세 집 세 가지: 김씨네 안 받음, A회사 내일(26일), 나머지는 기본(24일)', () => {
    const s = baseSession();
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'move',
        moveTo: '2026-12-24',
        exceptions: [
          { customerId: KIM, action: 'skip' },
          { customerId: ACOMPANY, action: 'move', moveTo: '2026-12-26' },
        ],
      },
    ]);
    expect(s.state.store_day_exceptions).toHaveLength(2);
    expect(s.days(KIM)).not.toContain(25);
    expect(s.days(ACOMPANY)).toEqual(expect.arrayContaining([26]));
    expect(s.days(ACOMPANY)).not.toContain(24);
  });

  it('기본과 같은 선택은 저장하지 않는다', () => {
    const s = baseSession();
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'move',
        moveTo: '2026-12-24',
        exceptions: [
          { customerId: KIM, action: 'move', moveTo: '2026-12-24' },
          { customerId: ACOMPANY, action: 'skip' },
        ],
      },
    ]);
    expect(s.state.store_day_exceptions.map((e) => e.customer_id)).toEqual([ACOMPANY]);
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-18',
        kind: 'closed',
        exceptions: [{ customerId: KIM, action: 'skip' }],
      },
    ]);
    expect(s.state.store_day_exceptions.filter((e) => e.date === '2026-12-18')).toEqual([]);
  });

  it('다시 저장하면 그날 예외를 통째로 바꾸고, 지우면 예외도 함께 지운다. 실행 취소로 돌아온다', () => {
    const s = baseSession();
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'closed',
        exceptions: [
          { customerId: KIM, action: 'move', moveTo: '2026-12-26' },
          { customerId: ACOMPANY, action: 'move', moveTo: '2026-12-24' },
        ],
      },
    ]);
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'closed',
        exceptions: [{ customerId: ACOMPANY, action: 'move', moveTo: '2026-12-28' }],
      },
    ]);
    expect(s.state.store_day_exceptions).toEqual([
      { date: '2026-12-25', customer_id: ACOMPANY, action: 'move', move_to: '2026-12-28' },
    ]);
    s.run([{ type: 'storeDay.clear', date: '2026-12-25' }]);
    expect(s.state.store_day_exceptions).toEqual([]);
    expect(s.state.store_days).toEqual([]);
    s.undo();
    expect(s.state.store_day_exceptions).toHaveLength(1);
    s.undo();
    expect(s.state.store_day_exceptions).toHaveLength(2);
  });

  it('검사: 범위·겹치는 일정·두 번 들어간 집', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-24', kind: 'closed' }]);
    const set = (exceptions: { customerId: number; action: 'skip' | 'move'; moveTo?: string }[]) =>
      s.prepare([{ type: 'storeDay.set', date: '2026-12-25', kind: 'closed', exceptions }]);
    expect(() => set([{ customerId: KIM, action: 'move', moveTo: '2026-12-24' }])).toThrow(
      /김씨네: .*이미 가게 일정/,
    );
    expect(() => set([{ customerId: KIM, action: 'move', moveTo: '2027-01-15' }])).toThrow(
      /김씨네: .*14일 안/,
    );
    expect(() => set([{ customerId: KIM, action: 'move', moveTo: '2026-12-25' }])).toThrow(
      /같아요/,
    );
    expect(() =>
      set([
        { customerId: KIM, action: 'skip' },
        { customerId: KIM, action: 'skip' },
      ]),
    ).toThrow(/두 번/);
    expect(() => set([{ customerId: KIM, action: 'move' }])).toThrow(/날짜/);
  });

  it('다른 집이 옮겨 오기로 한 날에는 가게 일정을 둘 수 없다', () => {
    const s = baseSession();
    s.run([
      {
        type: 'storeDay.set',
        date: '2026-12-25',
        kind: 'closed',
        exceptions: [{ customerId: KIM, action: 'move', moveTo: '2026-12-26' }],
      },
    ]);
    expect(() => s.prepare([{ type: 'storeDay.set', date: '2026-12-26', kind: 'closed' }])).toThrow(
      /옮겨 오기로 한 날/,
    );
    void PARK;
  });
});
