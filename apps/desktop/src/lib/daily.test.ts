import { emptyState, prepareBatch, type Command, type DbState } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import { cellText, monthView } from './cells';
import { closingRows, summarize } from './closing';
import { dailySlots, entryCommand, missingEntries, orderSlotsOn } from './daily';
import { daysOfMonth } from './format';

const clock = { today: '2026-12-09', now: '2026-12-09T10:00:00+09:00' };
let n = 0;

function run(state: DbState, commands: Command[]): DbState {
  n += 1;
  return prepareBatch(state, { id: `d${n}`, origin: 'ui', summary: '작업', commands }, clock)
    .nextState;
}

const A = 1;
const B = 2;

/** A회사(정해진 인분) + B회사(매일 주문받음, 월~금 보통 30, 6,500원, 12/1부터) */
function base(): DbState {
  return run(emptyState(), [
    { type: 'price.addStoreVersion', effectiveFrom: '2000-01-01', unitPrice: 4000 },
    {
      type: 'customer.create',
      customerType: 'company',
      name: 'A회사',
      initialPattern: { effectiveFrom: '2026-11-01', quantities: { mon: 30, wed: 30, fri: 20 } },
      initialPrice: { mode: 'fixed', unitPrice: 6000 },
    },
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
  ]);
}

const enter = (s: DbState, date: string, q: number) => run(s, [entryCommand(s, B, date, q)]);
const nums = (ds: { date: string }[]) => ds.map((d) => Number(d.date.slice(8)));

describe('매일 주문받는 곳 — 화면 계산', () => {
  it('할 일: 오늘까지 안 적은 날만 (앞날·정해진 인분 고객은 빠진다)', () => {
    const m = missingEntries(base(), clock.today);
    expect(m.every((x) => x.customerId === B)).toBe(true);
    expect(nums(m)).toEqual([1, 2, 3, 4, 7, 8, 9]);
    expect(m[0]).toMatchObject({ name: 'B회사', unitLabel: '인분', usualQuantity: 30 });
  });

  it('적으면 할 일에서 빠진다. 0을 적어도 빠진다', () => {
    let s = enter(base(), '2026-12-01', 32);
    s = enter(s, '2026-12-02', 0);
    expect(nums(missingEntries(s, clock.today))).toEqual([3, 4, 7, 8, 9]);
  });

  it('적을 날은 적은 뒤에도 적을 날이다', () => {
    const s = enter(base(), '2026-12-01', 32);
    const slots = dailySlots(s, B, '2026-12');
    expect(slots.get('2026-12-01')).toBe(30);
    expect(slots.size).toBe(23);
    expect(dailySlots(s, A, '2026-12').size).toBe(0);
  });

  it('인분 적기 창: 그날 적을 곳, 이미 적은 값, 지난번 값', () => {
    let s = enter(base(), '2026-12-07', 28);
    expect(orderSlotsOn(s, '2026-12-08')).toMatchObject([
      { customer: { name: 'B회사' }, usualQuantity: 30, entered: null, last: 28 },
    ]);
    s = enter(s, '2026-12-08', 31);
    expect(orderSlotsOn(s, '2026-12-08')[0]).toMatchObject({ entered: 31, last: 28 });
    // 토요일은 적을 곳이 없다
    expect(orderSlotsOn(s, '2026-12-05')).toEqual([]);
  });

  it('적는 명령은 그날 따로 정한 단가·문구를 지우지 않는다', () => {
    const s = run(base(), [
      {
        type: 'dayOverride.set',
        customerId: B,
        date: '2026-12-01',
        unitPrice: 7000,
        publicNote: '특식',
      },
    ]);
    expect(entryCommand(s, B, '2026-12-01', 20)).toEqual({
      type: 'dayOverride.set',
      customerId: B,
      date: '2026-12-01',
      quantity: 20,
      unitPrice: 7000,
      publicNote: '특식',
    });
  });

  it('월 표 칸: 안 적은 칸·0으로 적은 칸·적은 칸', () => {
    let s = enter(base(), '2026-12-01', 32);
    s = enter(s, '2026-12-02', 0);
    const b = s.customers.find((c) => c.id === B)!;
    const v = monthView(s, b, '2026-12', daysOfMonth('2026-12'));
    const cell = (d: number) => v.cells[d - 1]!;
    expect(cell(1)).toMatchObject({ dailySlot: true, unconfirmed: false, quantity: 32 });
    expect(cell(1).overridden).toBe(false); // 적는 것은 '이날만 바꾼 칸'이 아니다
    expect(cell(2)).toMatchObject({ dailySlot: true, unconfirmed: false, quantity: 0 });
    expect(cellText(b, cell(2))).toBe('0');
    expect(cell(3)).toMatchObject({ dailySlot: true, unconfirmed: true, quantity: 0 });
    expect(cell(3).reasons.join(' ')).toContain('안 적었어요');
    expect(cell(5)).toMatchObject({ dailySlot: false, unconfirmed: false });
    expect(cellText(b, cell(5))).toBe('');
    expect(v.result?.draft.total).toBe(6500 * 32);
  });

  it('마감: 안 적은 곳은 발행할 곳에서 빠지고, 다 적으면 들어온다', () => {
    let s = base();
    let sum = summarize(closingRows(s, '2026-12', clock));
    expect(sum.ready.map((r) => r.customer.name)).toEqual(['A회사']);
    expect(sum.blocked.map((r) => r.customer.name)).toEqual(['B회사']);
    expect(nums(sum.blocked[0]!.missing.map((date) => ({ date })))).toEqual([1, 2, 3, 4, 7, 8, 9]);

    for (const d of ['01', '02', '03', '04', '07', '08', '09']) s = enter(s, `2026-12-${d}`, 30);
    sum = summarize(closingRows(s, '2026-12', clock));
    expect(sum.blocked).toEqual([]);
    expect(sum.ready.map((r) => r.customer.name)).toEqual(['A회사', 'B회사']);
  });
});
