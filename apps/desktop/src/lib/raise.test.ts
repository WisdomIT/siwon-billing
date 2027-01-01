import {
  computeMonth,
  defaultPlanRows,
  emptyState,
  prepareBatch,
  prepareUndo,
  type Command,
  type DbState,
} from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import { planPriceOn, priceOn } from './prices';
import {
  affectedCustomers,
  parsePercent,
  raiseCommands,
  raisedPrice,
  raiseRows,
  type RaiseRule,
} from './raise';

const clock = { today: '2026-12-09', now: '2026-12-09T10:00:00+09:00' };
let n = 0;
const prepare = (state: DbState, commands: Command[]) => {
  n += 1;
  return prepareBatch(
    state,
    { id: `r${n}`, origin: 'ui', summary: '가격 올리기', commands },
    clock,
  );
};
const run = (state: DbState, commands: Command[]) => prepare(state, commands).nextState;

const KIM = 1; // 월·수·금, 국1 반찬4 · 주3회 (기준 가격 5, 18,000원)
const A = 2; // 회사 기본 (기준 가격 11, 6,500원)
const B = 3; // 이 고객만 6,000원
const PARK = 4; // 가게 기본 단가 15,000원

/** 가격표 11줄 + 가게 기본 단가 + 고객 4곳 */
function base(): DbState {
  const seeded = { ...emptyState(), ...defaultPlanRows('2026-12-01T09:00:00+09:00') };
  return run(seeded, [
    { type: 'price.addStoreVersion', effectiveFrom: '2000-01-01', unitPrice: 15_000 },
    {
      type: 'customer.create',
      customerType: 'household',
      name: '김씨네',
      initialPattern: { effectiveFrom: '2026-03-01', quantities: { mon: 1, wed: 1, fri: 1 } },
      initialPrice: { mode: 'plan', planId: 5 },
    },
    {
      type: 'customer.create',
      customerType: 'company',
      name: 'A회사',
      initialPattern: { effectiveFrom: '2026-11-01', quantities: { mon: 30, wed: 30, fri: 20 } },
      initialPrice: { mode: 'plan', planId: 11 },
    },
    {
      type: 'customer.create',
      customerType: 'company',
      name: 'B회사',
      initialPattern: { effectiveFrom: '2026-11-01', quantities: { tue: 10, thu: 10 } },
      initialPrice: { mode: 'fixed', unitPrice: 6000 },
    },
    {
      type: 'customer.create',
      customerType: 'household',
      name: '박씨네',
      initialPattern: { effectiveFrom: '2026-03-01', quantities: { tue: 1, thu: 1 } },
    },
  ]);
}

const plus500: RaiseRule = { kind: 'amount', amount: 500 };
const pct = (bp: number, unit: 100 | 500 | 1000 = 500, rounding: 'ceil' | 'round' = 'ceil') =>
  ({ kind: 'percent', bp, unit, rounding }) as const;
const keys = (rows: { key: string }[], pick: (k: string) => boolean = () => true) =>
  new Set(rows.map((r) => r.key).filter(pick));
const total = (state: DbState, id: number, month: string) =>
  computeMonth(state, id, month).draft.total;

describe('올린 가격 계산', () => {
  it('정액: 그대로 더한다', () => {
    expect(raisedPrice(18_000, plus500)).toBe(18_500);
    expect(raisedPrice(6_500, { kind: 'amount', amount: 1000 })).toBe(7_500);
  });

  it('%: 500원 단위 올림이 기본', () => {
    expect(raisedPrice(18_000, pct(500))).toBe(19_000); // 18,900 → 19,000
    expect(raisedPrice(17_500, pct(500))).toBe(18_500); // 18,375 → 18,500
    expect(raisedPrice(6_500, pct(500))).toBe(7_000); // 6,825 → 7,000
    expect(raisedPrice(20_000, pct(500))).toBe(21_000); // 딱 떨어지면 그대로
  });

  it('%: 정리 단위와 반올림', () => {
    expect(raisedPrice(6_500, pct(500, 100))).toBe(6_900); // 6,825 → 6,900
    expect(raisedPrice(6_500, pct(500, 100, 'round'))).toBe(6_800);
    expect(raisedPrice(6_500, pct(500, 1000))).toBe(7_000);
    expect(raisedPrice(18_000, pct(500, 500, 'round'))).toBe(19_000); // 18,900 → 19,000
    expect(raisedPrice(17_500, pct(500, 500, 'round'))).toBe(18_500); // 18,375 → 18,500
    expect(raisedPrice(18_000, pct(100, 500, 'round'))).toBe(18_000); // 18,180 → 18,000
    expect(raisedPrice(17_000, pct(250, 500, 'round'))).toBe(17_500); // 17,425 → 17,500
    expect(raisedPrice(10_250, pct(0, 500, 'round'))).toBe(10_500); // 정확히 절반이면 올린다
  });

  it('소수 %도 정수로만 계산한다 (부동소수 오차 없음)', () => {
    expect(parsePercent('5')).toBe(500);
    expect(parsePercent('5.5')).toBe(550);
    expect(parsePercent('12.25')).toBe(1225);
    expect(parsePercent('0.1')).toBe(10);
    expect(parsePercent('')).toBeNull();
    expect(parsePercent('5.555')).toBeNull();
    expect(parsePercent('-5')).toBeNull();
    expect(raisedPrice(20_000, pct(250, 100))).toBe(20_500); // 2.5% 딱 떨어짐: 올림해도 그대로
    expect(raisedPrice(10_000, pct(parsePercent('0.1') as number, 100))).toBe(10_100);
    expect(Number.isInteger(raisedPrice(17_777, pct(333, 100)))).toBe(true);
  });
});

describe('가격 한꺼번에 올리기: 묶음 만들기', () => {
  it('올릴 수 있는 줄: 기준 가격 11 + 가게 기본 단가 + 가격을 따로 정한 고객', () => {
    const rows = raiseRows(base(), '2027-01-01', plus500);
    expect(rows).toHaveLength(13);
    expect(rows.find((r) => r.key === 'plan:5')).toMatchObject({
      label: '국1 반찬4 · 주3회',
      current: 18_000,
      suggested: 18_500,
      scheduled: [],
    });
    expect(rows.find((r) => r.key === 'store')).toMatchObject({ current: 15_000 });
    expect(rows.find((r) => r.key === `customer:${B}`)).toMatchObject({
      label: 'B회사',
      current: 6000,
      suggested: 6500,
    });
  });

  it('TC57 다음 달부터 500원 인상: 12월은 그대로, 1월부터 새 가격. 실행 취소 한 번으로 전부 되돌린다', () => {
    const s0 = base();
    const rows = raiseRows(s0, '2027-01-01', plus500);
    const commands = raiseCommands(rows, keys(rows), {}, '2027-01-01');
    expect(commands).toHaveLength(13);
    const p = prepare(s0, commands);
    const s1 = p.nextState;
    expect(p.requires.retroactive).toBe(false);
    // 12월 청구는 그대로
    for (const id of [KIM, A, B, PARK]) {
      expect(total(s1, id, '2026-12')).toBe(total(s0, id, '2026-12'));
    }
    // 1월: 김씨네 월수금 13회 × 18,500
    expect(total(s0, KIM, '2027-01')).toBe(13 * 18_000);
    expect(total(s1, KIM, '2027-01')).toBe(13 * 18_500);
    expect(planPriceOn(s1, 11, '2027-01-01')).toBe(7_000);
    expect(priceOn(s1, '2027-01-01')).toBe(15_500);
    expect(priceOn(s1, '2027-01-01', B)).toBe(6_500);
    expect(priceOn(s1, '2026-12-31', B)).toBe(6_000);
    // 되돌리기 한 번
    const undone = prepareUndo(s1, clock).nextState;
    expect(total(undone, KIM, '2027-01')).toBe(13 * 18_000);
    expect(undone.price_plan_versions).toEqual(s0.price_plan_versions);
    expect(undone.customer_price_versions).toEqual(s0.customer_price_versions);
  });

  it('TC58 5% 인상, 500원 단위 올림', () => {
    const s0 = base();
    const rows = raiseRows(s0, '2027-01-01', pct(500));
    const s1 = run(s0, raiseCommands(rows, keys(rows), {}, '2027-01-01'));
    expect(planPriceOn(s1, 5, '2027-01-01')).toBe(19_000);
    expect(planPriceOn(s1, 9, '2027-01-01')).toBe(18_500); // 17,500 → 18,375 → 18,500
    expect(planPriceOn(s1, 11, '2027-01-01')).toBe(7_000);
    expect(total(s1, KIM, '2027-01')).toBe(13 * 19_000);
  });

  it('TC59 월 중간(12/15)부터: 영수증 줄이 가격별로 나뉜다', () => {
    const s0 = base();
    const rows = raiseRows(s0, '2026-12-15', plus500);
    const s1 = run(s0, raiseCommands(rows, keys(rows), {}, '2026-12-15'));
    const month = computeMonth(s1, KIM, '2026-12');
    // 12월 월수금: 1~14일 6회(2·4·7·9·11·14), 15~31일 7회(16·18·21·23·25·28·30)
    expect(month.lines.map((l) => [l.unitPrice, l.quantity])).toEqual([
      [18_000, 6],
      [18_500, 7],
    ]);
    expect(month.draft.total).toBe(6 * 18_000 + 7 * 18_500);
  });

  it('TC60 가격을 따로 정한 고객: 포함하면 그 고객 단가도 새 버전, 제외하면 그대로', () => {
    const s0 = base();
    const rows = raiseRows(s0, '2027-01-01', plus500);
    const without = raiseCommands(
      rows,
      keys(rows, (k) => !k.startsWith('customer:')),
      {},
      '2027-01-01',
    );
    expect(without.some((c) => c.type === 'price.addCustomerVersion')).toBe(false);
    expect(priceOn(run(s0, without), '2027-01-01', B)).toBe(6_000);
    const withFixed = raiseCommands(rows, keys(rows), {}, '2027-01-01');
    expect(withFixed.filter((c) => c.type === 'price.addCustomerVersion')).toEqual([
      {
        type: 'price.addCustomerVersion',
        customerId: B,
        effectiveFrom: '2027-01-01',
        mode: 'fixed',
        unitPrice: 6_500,
      },
    ]);
  });

  it('줄마다 고친 가격이 우선한다. 가격이 그대로인 줄은 명령을 만들지 않는다', () => {
    const rows = raiseRows(base(), '2027-01-01', plus500);
    const only = new Set(['plan:5', 'plan:6']);
    expect(raiseCommands(rows, only, { 'plan:5': 19_000, 'plan:6': 22_000 }, '2027-01-01')).toEqual(
      [{ type: 'plan.addVersion', planId: 5, effectiveFrom: '2027-01-01', unitPrice: 19_000 }],
    );
  });

  it('이미 잡혀 있는 가격 변경을 알려 준다. 같은 시작일 것은 이번 것이 대신한다', () => {
    let s = base();
    s = run(s, [
      { type: 'plan.addVersion', planId: 5, effectiveFrom: '2027-01-01', unitPrice: 18_200 },
      { type: 'plan.addVersion', planId: 6, effectiveFrom: '2027-02-01', unitPrice: 25_000 },
    ]);
    const rows = raiseRows(s, '2027-01-01', plus500);
    // 시작일 가격(이미 잡힌 18,200)에서 올린다
    expect(rows.find((r) => r.key === 'plan:5')).toMatchObject({
      current: 18_200,
      suggested: 18_700,
      scheduled: ['2027-01-01'],
    });
    expect(rows.find((r) => r.key === 'plan:6')?.scheduled).toEqual(['2027-02-01']);
    const s1 = run(s, raiseCommands(rows, new Set(['plan:5', 'plan:6']), {}, '2027-01-01'));
    expect(planPriceOn(s1, 5, '2027-01-01')).toBe(18_700); // 나중에 넣은 것이 이긴다
    expect(planPriceOn(s1, 6, '2027-01-15')).toBe(22_500);
    expect(planPriceOn(s1, 6, '2027-02-01')).toBe(25_000); // 뒤에 잡힌 변경은 그날부터 그대로
  });

  it('지난 날짜부터 올리면 "지난 날짜가 바뀝니다" 확인이 필요하다', () => {
    const s0 = base();
    const rows = raiseRows(s0, '2026-12-01', plus500);
    const p = prepare(s0, raiseCommands(rows, keys(rows), {}, '2026-12-01'));
    expect(p.requires.retroactive).toBe(true);
  });

  it('적용되는 고객 수: 고른 줄의 가격을 따르는 고객만', () => {
    const s = base();
    const rows = raiseRows(s, '2027-01-01', plus500);
    expect(affectedCustomers(s, keys(rows), '2027-01-01')).toBe(4);
    expect(affectedCustomers(s, new Set(['plan:5']), '2027-01-01')).toBe(1);
    expect(affectedCustomers(s, new Set(['store']), '2027-01-01')).toBe(1);
    expect(affectedCustomers(s, new Set(['plan:1']), '2027-01-01')).toBe(0);
  });

  it('"이날만 가격"은 건드리지 않는다', () => {
    let s = base();
    s = run(s, [
      { type: 'dayOverride.set', customerId: KIM, date: '2027-01-04', unitPrice: 10_000 },
    ]);
    const rows = raiseRows(s, '2027-01-01', plus500);
    const s1 = run(s, raiseCommands(rows, keys(rows), {}, '2027-01-01'));
    expect(total(s1, KIM, '2027-01')).toBe(12 * 18_500 + 10_000);
  });
});
