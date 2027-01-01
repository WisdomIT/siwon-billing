// 매일 주문받는 곳 (BILLING_LOGIC §3, §9, §11 · TEST_CASES TC53~TC56)
import { describe, expect, it } from 'vitest';
import { CommandError } from './errors';
import { baseSession, type Session } from './test-session';

const BCOMPANY = 4;

/** 공통 전제 + B회사(매일 주문받음, 월~금 보통 30, 6,500원) */
function dailySession(today = '2026-12-01'): Session {
  const s = baseSession();
  s.today = today;
  s.run(
    [
      {
        type: 'customer.create',
        customerType: 'company',
        name: 'B회사',
        initialPattern: {
          effectiveFrom: '2026-12-01',
          quantities: { mon: 30, tue: 30, wed: 30, thu: 30, fri: 30 },
          quantityMode: 'daily',
        },
        initialPrice: { mode: 'fixed', unitPrice: 6500 },
      },
    ],
    { retroactive: true },
  );
  return s;
}

const enter = (date: string, quantity: number) =>
  ({ type: 'dayOverride.set', customerId: BCOMPANY, date, quantity }) as const;

function errorOf(fn: () => unknown): CommandError {
  try {
    fn();
  } catch (e) {
    if (e instanceof CommandError) return e;
    throw e;
  }
  throw new Error('오류가 나야 하는데 나지 않았다');
}

describe('매일 주문받는 곳', () => {
  it('등록하면 방식이 저장되고, 적기 전에는 0원·안 적음', () => {
    const s = dailySession();
    expect(s.state.pattern_versions.find((r) => r.customer_id === BCOMPANY)?.quantity_mode).toBe(
      'daily',
    );
    // 다른 고객은 그대로 fixed
    expect(
      s.state.pattern_versions
        .filter((r) => r.customer_id !== BCOMPANY)
        .map((r) => r.quantity_mode),
    ).toEqual(['fixed', 'fixed', 'fixed']);
    const m = s.month(BCOMPANY);
    expect(m.draft.total).toBe(0);
    expect(m.calendar.unconfirmed).toHaveLength(23);
  });

  it('TC53 지난 날을 처음 적는 것은 확인 없이, 이미 적은 지난 날을 고치면 확인 필요', () => {
    const s = dailySession('2026-12-10');
    const first = s.prepare([enter('2026-12-07', 30)]);
    expect(first.requires.retroactive).toBe(false);
    s.run([enter('2026-12-07', 30)]);
    expect(s.month(BCOMPANY).draft.total).toBe(195000);

    const fix = s.prepare([enter('2026-12-07', 25)]);
    expect(fix.requires.retroactive).toBe(true);
    expect(errorOf(() => s.run([enter('2026-12-07', 25)])).code).toBe('NEEDS_CONFIRMATION');

    // 0을 적는 것(그날 주문 없음)도 확인 없이 된다
    expect(s.prepare([enter('2026-12-08', 0)]).requires.retroactive).toBe(false);
  });

  it('TC54 안 적은 날이 있으면 발행할 수 없다. 다 적으면(0 포함) 발행된다', () => {
    const s = dailySession('2026-12-03');
    s.run([enter('2026-12-01', 32), enter('2026-12-02', 28)]);
    const issue = { type: 'invoice.issue', customerId: BCOMPANY, month: '2026-12' } as const;

    const e = errorOf(() => s.run([issue]));
    expect(e.code).toBe('UNCONFIRMED_DAYS');
    expect(e.detail).toBe('2026-12-03'); // 오늘까지만 본다(앞날은 아직 적을 수 없다)
    expect(e.message).toContain('12/3');
    expect(s.state.invoices).toHaveLength(0);

    s.run([enter('2026-12-03', 0)]);
    s.run([issue]);
    expect(s.state.invoices[0]?.total).toBe(390000);
  });

  it('TC55 요일만 바꾸면 방식은 그대로 이어진다. 방식을 바꾸면 그날부터 적용', () => {
    const s = dailySession();
    const p = s.run([
      {
        type: 'pattern.addVersion',
        customerId: BCOMPANY,
        effectiveFrom: '2026-12-14',
        quantities: { mon: 30, wed: 30, fri: 30 },
      },
    ]);
    const row = s.state.pattern_versions.find((r) => r.effective_from === '2026-12-14');
    expect(row?.quantity_mode).toBe('daily');
    expect(p.mutations[0]?.after).toMatchObject({ quantity_mode: 'daily' });
    // 14일부터 월·수·금만 적을 날
    const nums = s.month(BCOMPANY).calendar.unconfirmed.map((u) => Number(u.date.slice(8)));
    expect(nums).toEqual([1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 16, 18, 21, 23, 25, 28, 30]);

    s.run([
      {
        type: 'pattern.addVersion',
        customerId: BCOMPANY,
        effectiveFrom: '2026-12-21',
        quantities: { mon: 30, wed: 30, fri: 30 },
        quantityMode: 'fixed',
      },
    ]);
    const m = s.month(BCOMPANY);
    expect(m.calendar.days.map((d) => Number(d.date.slice(8)))).toEqual([21, 23, 25, 28, 30]);
    expect(m.draft.total).toBe(6500 * 150);
  });

  it('TC56 지난 날짜부터 방식을 바꿔 지난 배달이 사라지면 확인이 필요하다', () => {
    const s = dailySession('2026-12-10');
    // A회사(3, 정해진 인분)를 12/1부터 매일 주문받는 곳으로 → 2·4·7·9일 배달이 0이 된다
    const p = s.prepare([
      {
        type: 'pattern.addVersion',
        customerId: 3,
        effectiveFrom: '2026-12-01',
        quantities: { mon: 30, wed: 30, fri: 20 },
        quantityMode: 'daily',
      },
    ]);
    expect(p.requires.retroactive).toBe(true);
  });

  it('적은 것을 실행 취소하면 다시 안 적음으로 돌아간다', () => {
    const s = dailySession();
    s.run([enter('2026-12-01', 32)]);
    expect(s.month(BCOMPANY).calendar.unconfirmed).toHaveLength(22);
    s.undo();
    expect(s.month(BCOMPANY).calendar.unconfirmed).toHaveLength(23);
    s.redo();
    expect(s.month(BCOMPANY).draft.total).toBe(6500 * 32);
  });

  it('방식 값이 이상하면 거절한다', () => {
    const s = dailySession();
    const e = errorOf(() =>
      s.run([
        {
          type: 'pattern.addVersion',
          customerId: BCOMPANY,
          effectiveFrom: '2026-12-14',
          quantities: { mon: 30 },
          quantityMode: 'sometimes' as never,
        },
      ]),
    );
    expect(e.code).toBe('INVALID_INPUT');
  });
});
