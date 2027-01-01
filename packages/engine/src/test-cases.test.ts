/**
 * docs/TEST_CASES.md 시나리오 TC01~TC42, TC47~TC52.
 * 기대값을 바꿔야 한다고 판단되면 코드를 맞추지 말고 먼저 보고한다 (AGENTS.md §4).
 */
import { describe, expect, it } from 'vitest';
import { computeBalance, computePreviousBalance } from './balance';
import { buildChargeLines } from './charge';
import { diffCalendars } from './diff';
import { buildInvoiceDraft } from './invoice';
import {
  ACOMPANY,
  BCOMPANY,
  calendar,
  day,
  dayNums,
  fixedPrice,
  KIM,
  lineTuples,
  PARK,
  pattern,
  STORE,
  storePrice,
  subtotal,
  totalQty,
  unconfirmedNums,
  withRules,
} from './test-fixtures';
import type { ChargeLine, IssuedInvoiceRecord, StoreRules } from './types';

const KIM_DAYS = [2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25, 28, 30];
const STORE_WITH_4500: StoreRules = {
  priceVersions: [...STORE.priceVersions, storePrice('2026-12-15', 4500)],
};

describe('기본', () => {
  it('TC01 김씨네 기본: 13회, 4,000×13 = 52,000', () => {
    const r = calendar(KIM);
    expect(dayNums(r)).toEqual(KIM_DAYS);
    expect(lineTuples(r)).toEqual([[4000, 13, 52000]]);
  });

  it('TC02 박씨네 기본: 10회, 40,000', () => {
    const r = calendar(PARK);
    expect(dayNums(r)).toEqual([1, 3, 8, 10, 15, 17, 22, 24, 29, 31]);
    expect(subtotal(r)).toBe(40000);
  });
});

describe('가게 일정', () => {
  it('TC03 12-25 휴무: 12회, 48,000, cancelled=[25]', () => {
    const r = calendar(KIM, { storeDays: [{ date: '2026-12-25', kind: 'closed' }] });
    expect(dayNums(r)).toEqual(KIM_DAYS.filter((d) => d !== 25));
    expect(subtotal(r)).toBe(48000);
    expect(r.cancelled.map((c) => c.date)).toEqual(['2026-12-25']);
    expect(r.cancelled[0]?.reason).toBe('store_closed');
  });

  it('TC04 12-25 → 12-24 대체: 13회, 52,000, 24일 source=moved, movedFrom=25', () => {
    const r = calendar(KIM, {
      storeDays: [{ date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' }],
    });
    expect(dayNums(r)).toEqual([2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 24, 28, 30]);
    expect(subtotal(r)).toBe(52000);
    expect(day(r, 24)?.source).toBe('moved');
    expect(day(r, 24)?.movedFrom).toEqual(['2026-12-25']);
  });

  it('TC05 박씨네 + 12-25 → 12-24 대체: 변화 없음, 24일 pattern·플래그 없음', () => {
    const r = calendar(PARK, {
      storeDays: [{ date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' }],
    });
    expect(totalQty(r)).toBe(10);
    expect(subtotal(r)).toBe(40000);
    expect(day(r, 24)?.source).toBe('pattern');
    expect(day(r, 24)?.flags).toEqual([]);
  });

  it('TC06 12-25 → 12-23 대체: 23일 수량 2 MERGED, 배달일 12일, 수량 13, 52,000', () => {
    const r = calendar(KIM, {
      storeDays: [{ date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' }],
    });
    expect(day(r, 23)?.quantity).toBe(2);
    expect(day(r, 23)?.flags).toContain('MERGED');
    expect(r.days).toHaveLength(12);
    expect(totalQty(r)).toBe(13);
    expect(lineTuples(r)).toEqual([[4000, 13, 52000]]);
    expect(r.warnings).toEqual([{ code: 'MERGED', date: '2026-12-23' }]);
  });

  it('TC07 2027-01-01 → 2026-12-31 대체: 12월 14회 56,000, 2027-01에는 1/1 없음', () => {
    const storeDays = [{ date: '2027-01-01', kind: 'move' as const, moveTo: '2026-12-31' }];
    const dec = calendar(KIM, { storeDays });
    expect(dayNums(dec)).toEqual([...KIM_DAYS, 31]);
    expect(subtotal(dec)).toBe(56000);
    expect(day(dec, 31)?.movedFrom).toEqual(['2027-01-01']);

    const jan = calendar(KIM, { month: '2027-01', storeDays });
    expect(jan.days.map((d) => d.date)).not.toContain('2027-01-01');
  });
});

describe('패턴 변경 (월 중간, "수요일 당일 변경")', () => {
  const TUE_THU_FROM_10 = [10, 15, 17, 22, 24, 29, 31];

  it('TC08 v2 from 12-09 (오늘부터) 화1·목1: 10회 40,000, 9일 배달 없음', () => {
    const r = calendar(withRules(KIM, { patterns: [pattern('2026-12-09', { tue: 1, thu: 1 })] }));
    expect(dayNums(r)).toEqual([2, 4, 7, ...TUE_THU_FROM_10]);
    expect(subtotal(r)).toBe(40000);
    expect(day(r, 9)).toBeUndefined();
  });

  it('TC09 v2 from 12-10 (내일부터) 화1·목1: 11회 44,000, 12/7 주 = 7,9,10', () => {
    const r = calendar(withRules(KIM, { patterns: [pattern('2026-12-10', { tue: 1, thu: 1 })] }));
    expect(dayNums(r)).toEqual([2, 4, 7, 9, ...TUE_THU_FROM_10]);
    expect(subtotal(r)).toBe(44000);
    expect(dayNums(r).filter((d) => d >= 7 && d <= 13)).toEqual([7, 9, 10]);
  });

  it('TC10 v2 from 12-14 = {} (배달 중단): 5회 20,000', () => {
    const r = calendar(withRules(KIM, { patterns: [pattern('2026-12-14', {})] }));
    expect(dayNums(r)).toEqual([2, 4, 7, 9, 11]);
    expect(subtotal(r)).toBe(20000);
  });
});

describe('단가 변경', () => {
  it('TC11 가게 기본 단가 v2 from 12-15 = 4,500: 라인 2개, 소계 55,500', () => {
    const r = calendar(KIM, { store: STORE_WITH_4500 });
    const lines = buildChargeLines(r.days);
    expect(lines.map((l) => [l.unitPrice, l.quantity, l.amount])).toEqual([
      [4000, 6, 24000],
      [4500, 7, 31500],
    ]);
    expect(lines[0]?.dates.map((d) => Number(d.slice(8)))).toEqual([2, 4, 7, 9, 11, 14]);
    expect(lines[1]?.dates.map((d) => Number(d.slice(8)))).toEqual([16, 18, 21, 23, 25, 28, 30]);
    expect(subtotal(r)).toBe(55500);
  });

  it('TC12 TC11 + 김씨네 고객 단가 fixed 3,500: 3,500×13 = 45,500', () => {
    const r = calendar(withRules(KIM, { prices: [fixedPrice('2026-01-01', 3500)] }), {
      store: STORE_WITH_4500,
    });
    expect(lineTuples(r)).toEqual([[3500, 13, 45500]]);
  });

  it('TC13 TC11 + 12-25 → 12-24 대체: 24일은 4,500(실제 배달일 기준)', () => {
    const r = calendar(KIM, {
      store: STORE_WITH_4500,
      storeDays: [{ date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' }],
    });
    expect(day(r, 24)?.unitPrice).toBe(4500);
    expect(lineTuples(r)).toEqual([
      [4000, 6, 24000],
      [4500, 7, 31500],
    ]);
    expect(subtotal(r)).toBe(55500);
  });
  it('TC36 TC11 + 12-14 → 12-15 대체: 단가 경계를 넘으면 실제 배달일(15일) 단가 4,500', () => {
    const r = calendar(KIM, {
      store: STORE_WITH_4500,
      storeDays: [{ date: '2026-12-14', kind: 'move', moveTo: '2026-12-15' }],
    });
    expect(day(r, 15)?.unitPrice).toBe(4500);
    expect(lineTuples(r)).toEqual([
      [4000, 5, 20000],
      [4500, 8, 36000],
    ]);
    expect(subtotal(r)).toBe(56000);
  });
});

describe('날짜 예외', () => {
  it('TC14 override(12-16, qty 0): 12회, 48,000', () => {
    const r = calendar(KIM, { overrides: [{ date: '2026-12-16', quantity: 0 }] });
    expect(totalQty(r)).toBe(12);
    expect(subtotal(r)).toBe(48000);
    expect(r.cancelled).toEqual([{ date: '2026-12-16', reason: 'customer_skip', quantity: 1 }]);
  });

  it('TC15 override(12-05 토, qty 1): 14회, 56,000, 5일 source=override_added', () => {
    const r = calendar(KIM, { overrides: [{ date: '2026-12-05', quantity: 1 }] });
    expect(totalQty(r)).toBe(14);
    expect(subtotal(r)).toBe(56000);
    expect(day(r, 5)?.source).toBe('override_added');
  });

  it('TC16 override(12-09, unitPrice 5,000, "추가 반찬"): 4,000×12 먼저, 5,000×1, 소계 53,000', () => {
    const r = calendar(KIM, {
      overrides: [{ date: '2026-12-09', unitPrice: 5000, publicNote: '추가 반찬' }],
    });
    expect(lineTuples(r)).toEqual([
      [4000, 12, 48000],
      [5000, 1, 5000],
    ]);
    expect(subtotal(r)).toBe(53000);
    expect(day(r, 9)?.notes).toEqual(['추가 반찬']);
    expect(day(r, 9)?.priceOverridden).toBe(true);
  });

  it('TC17 TC06 + override(12-23, qty 1): 23일 최종 1 (set 의미), 수량 12, 48,000', () => {
    const r = calendar(KIM, {
      storeDays: [{ date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' }],
      overrides: [{ date: '2026-12-23', quantity: 1 }],
    });
    expect(day(r, 23)?.quantity).toBe(1);
    expect(totalQty(r)).toBe(12);
    expect(subtotal(r)).toBe(48000);
  });

  it('TC18 12-25 휴무 + override(12-25, qty 1): 25일 배달, CLOSED_BUT_OVERRIDDEN, 13회 52,000', () => {
    const r = calendar(KIM, {
      storeDays: [{ date: '2026-12-25', kind: 'closed', publicNote: '성탄절 휴무' }],
      overrides: [{ date: '2026-12-25', quantity: 1 }],
    });
    expect(day(r, 25)?.flags).toContain('CLOSED_BUT_OVERRIDDEN');
    expect(totalQty(r)).toBe(13);
    expect(subtotal(r)).toBe(52000);
    expect(r.warnings).toEqual([{ code: 'CLOSED_BUT_OVERRIDDEN', date: '2026-12-25' }]);
    // 결국 배달했으므로 "휴무" 각주용 취소 기록은 남지 않는다
    expect(r.cancelled).toEqual([]);
  });

  it('TC19 override(12-11, unitPrice 0, "서비스"): 4,000×12, 0×1, 소계 48,000', () => {
    const r = calendar(KIM, {
      overrides: [{ date: '2026-12-11', unitPrice: 0, publicNote: '서비스' }],
    });
    expect(lineTuples(r)).toEqual([
      [4000, 12, 48000],
      [0, 1, 0],
    ]);
    expect(subtotal(r)).toBe(48000);
  });
});

describe('회사(인분)', () => {
  it('TC20 A회사 기본: 350인분, 6,000×350 = 2,100,000', () => {
    const r = calendar(ACOMPANY);
    expect(totalQty(r)).toBe(350);
    expect(lineTuples(r)).toEqual([[6000, 350, 2100000]]);
  });

  it('TC21 A회사 + override(12-09, qty 10): 330인분, 1,980,000', () => {
    const r = calendar(ACOMPANY, { overrides: [{ date: '2026-12-09', quantity: 10 }] });
    expect(totalQty(r)).toBe(330);
    expect(subtotal(r)).toBe(1980000);
  });

  it('TC22 A회사 + 패턴·단가 v2 from 12-15: 6,000×160 + 6,500×225 = 2,422,500', () => {
    const r = calendar(
      withRules(ACOMPANY, {
        patterns: [pattern('2026-12-15', { mon: 35, wed: 35, fri: 25 })],
        prices: [fixedPrice('2026-12-15', 6500)],
      }),
    );
    expect(lineTuples(r)).toEqual([
      [6000, 160, 960000],
      [6500, 225, 1462500],
    ]);
    expect(subtotal(r)).toBe(2422500);
  });
});

describe('조정·끝전', () => {
  const linesOf = (amount: number): ChargeLine[] => [
    { unitPrice: amount, quantity: 1, amount, dates: ['2026-12-01'] },
  ];

  it('TC23 소계 55,500 + 정률 −300bp, 정액 +5,000, −2,000, 끝전 100원 → 56,800', () => {
    const lines = buildChargeLines(calendar(KIM, { store: STORE_WITH_4500 }).days);
    const draft = buildInvoiceDraft({
      lines,
      roundingUnit: 100,
      adjustments: [
        { kind: 'percent', value: -300, publicLabel: '장기고객 할인', sortOrder: 1 },
        { kind: 'amount', value: 5000, publicLabel: '추가 반찬', sortOrder: 2 },
        {
          kind: 'amount',
          value: -2000,
          publicLabel: '할인',
          sortOrder: 3,
          internalMemo: '지난달 늦게 배달',
        },
      ],
    });
    expect(draft.subtotal).toBe(55500);
    expect(draft.adjustments.map((a) => a.amount)).toEqual([-1665, 5000, -2000]);
    expect(draft.preRoundingTotal).toBe(56835);
    expect(draft.rounding).toBe(-35);
    expect(draft.total).toBe(56800);
    // 내부 메모는 결과 어디에도 나가지 않는다
    expect(JSON.stringify(draft)).not.toContain('지난달 늦게 배달');
  });

  it('TC24 TC09(소계 44,000) + 정률 −333bp: −1,465 → 42,535', () => {
    const lines = buildChargeLines(
      calendar(withRules(KIM, { patterns: [pattern('2026-12-10', { tue: 1, thu: 1 })] })).days,
    );
    const draft = buildInvoiceDraft({
      lines,
      roundingUnit: 0,
      adjustments: [{ kind: 'percent', value: -333, publicLabel: '할인', sortOrder: 1 }],
    });
    expect(draft.subtotal).toBe(44000);
    expect(draft.adjustments[0]?.amount).toBe(-1465);
    expect(draft.total).toBe(42535);
  });

  it('TC25 정률 2개(−300bp, −200bp), 소계 50,000: 각각 소계 기준 → 47,500', () => {
    const draft = buildInvoiceDraft({
      lines: linesOf(50000),
      roundingUnit: 0,
      adjustments: [
        { kind: 'percent', value: -300, publicLabel: 'A', sortOrder: 1 },
        { kind: 'percent', value: -200, publicLabel: 'B', sortOrder: 2 },
      ],
    });
    expect(draft.adjustments.map((a) => a.amount)).toEqual([-1500, -1000]);
    expect(draft.total).toBe(47500);
  });

  it('TC26 소계 10,000 + 정액 −15,000: −5,000, NEGATIVE_TOTAL, 끝전 정리 안 함', () => {
    const draft = buildInvoiceDraft({
      lines: linesOf(10000),
      roundingUnit: 1000,
      adjustments: [{ kind: 'amount', value: -15000, publicLabel: '정정', sortOrder: 1 }],
    });
    expect(draft.total).toBe(-5000);
    expect(draft.rounding).toBe(0);
    expect(draft.warnings).toEqual(['NEGATIVE_TOTAL']);
  });
});

describe('잔액·수금', () => {
  const NOV: IssuedInvoiceRecord = {
    id: 'nov-v1',
    month: '2026-11',
    version: 1,
    status: 'issued',
    total: 50000,
    issuedOn: '2026-11-30',
  };
  const decTotal = subtotal(calendar(KIM)); // TC01 = 52,000
  const DEC: IssuedInvoiceRecord = {
    id: 'dec-v1',
    month: '2026-12',
    version: 1,
    status: 'issued',
    total: decTotal,
    issuedOn: '2026-12-31',
  };
  const PAY_1205 = { paidOn: '2026-12-05', amount: 30000 };

  it('TC27 11월 50,000 발행, 12-05 입금 30,000, 12월 발행: 전월 미수금 20,000, 납부할 금액 72,000', () => {
    const prev = computePreviousBalance({
      invoices: [NOV],
      payments: [PAY_1205],
      month: '2026-12',
      asOf: '2026-12-31',
    });
    expect(decTotal).toBe(52000);
    expect(prev).toBe(20000);
    expect(decTotal + prev).toBe(72000);
  });

  it('TC28 TC27 후 2027-01-03 입금 72,000: 11월·12월 완납, 잔액 0', () => {
    const r = computeBalance({
      invoices: [NOV, DEC],
      payments: [PAY_1205, { paidOn: '2027-01-03', amount: 72000 }],
      asOf: '2027-01-03',
    });
    expect(r.invoices.map((i) => i.status)).toEqual(['paid', 'paid']);
    expect(r.balance).toBe(0);
  });

  it('TC29 TC27 후 입금 40,000: 11월 완납(20,000 배분), 12월 일부(20,000/52,000), 잔액 32,000', () => {
    const r = computeBalance({
      invoices: [DEC, NOV], // 입력 순서와 무관하게 오래된 청구서부터 배분
      payments: [PAY_1205, { paidOn: '2027-01-03', amount: 40000 }],
      asOf: '2027-01-03',
    });
    expect(r.invoices).toEqual([
      {
        id: 'nov-v1',
        month: '2026-11',
        total: 50000,
        allocated: 50000,
        remaining: 0,
        status: 'paid',
      },
      {
        id: 'dec-v1',
        month: '2026-12',
        total: 52000,
        allocated: 20000,
        remaining: 32000,
        status: 'partial',
      },
    ]);
    expect(r.balance).toBe(32000);
  });

  it('TC30 11월 v1 50,000 → 재발행 v2 46,000: v1 void, 잔액에는 v2만', () => {
    const v1 = { ...NOV, status: 'void' as const };
    const v2: IssuedInvoiceRecord = {
      ...NOV,
      id: 'nov-v2',
      version: 2,
      total: 46000,
      issuedOn: '2026-12-02',
    };
    const prev = computePreviousBalance({
      invoices: [v1, v2],
      payments: [PAY_1205],
      month: '2026-12',
      asOf: '2026-12-31',
    });
    expect(prev).toBe(46000 - 30000);
    const r = computeBalance({ invoices: [v1, v2], payments: [], asOf: '2026-12-31' });
    expect(r.totalBilled).toBe(46000);
    expect(r.invoices.map((i) => i.id)).toEqual(['nov-v2']);
  });
});

describe('잠금', () => {
  const tueThuFrom = (d: string) =>
    calendar(withRules(KIM, { patterns: [pattern(d, { tue: 1, thu: 1 })] })).days;

  it('TC31 lockedThrough=12-08, v2 from 12-07: 7·8일 변화 → RETROACTIVE_CHANGE [7, 8]', () => {
    const diff = diffCalendars(calendar(KIM).days, tueThuFrom('2026-12-07'), {
      lockedThrough: '2026-12-08',
    });
    expect(diff.codes).toEqual(['RETROACTIVE_CHANGE']);
    expect(diff.lockedChanges).toEqual(['2026-12-07', '2026-12-08']);
    expect(diff.changes.find((c) => c.date === '2026-12-07')).toEqual({
      date: '2026-12-07',
      before: { quantity: 1, unitPrice: 4000 },
      after: null,
    });
  });

  it('TC32 lockedThrough=12-08, v2 from 12-09: 잠긴 날짜 변화 없음 → 허용', () => {
    const diff = diffCalendars(calendar(KIM).days, tueThuFrom('2026-12-09'), {
      lockedThrough: '2026-12-08',
    });
    expect(diff.changes.length).toBeGreaterThan(0);
    expect(diff.lockedChanges).toEqual([]);
    expect(diff.codes).toEqual([]);
  });

  it('TC33 11월 발행됨, 11월 날짜 override 추가: ISSUED_MONTH_AFFECTED', () => {
    const before = calendar(KIM, { month: '2026-11' }).days;
    const after = calendar(KIM, {
      month: '2026-11',
      overrides: [{ date: '2026-11-04', quantity: 0 }],
    }).days;
    const diff = diffCalendars(before, after, {
      lockedThrough: '2026-12-08',
      issuedMonths: ['2026-11'],
    });
    expect(diff.codes).toContain('ISSUED_MONTH_AFFECTED');
    expect(diff.issuedMonthsAffected).toEqual(['2026-11']);
  });
});

describe('결정성', () => {
  it('TC34 같은 입력으로 buildCalendar 2회: 깊은 비교 동일', () => {
    const opts = {
      storeDays: [
        { date: '2026-12-25', kind: 'move' as const, moveTo: '2026-12-23', publicNote: '성탄절' },
        { date: '2026-12-31', kind: 'closed' as const },
      ],
      overrides: [
        { date: '2026-12-05', quantity: 2 },
        { date: '2026-12-09', unitPrice: 5000, publicNote: '추가 반찬', internalMemo: '메모' },
      ],
    };
    expect(calendar(KIM, opts)).toEqual(calendar(KIM, opts));
    // 입력 배열 순서가 달라도 결과는 같다
    expect(
      calendar(KIM, {
        storeDays: [...opts.storeDays].reverse(),
        overrides: [...opts.overrides].reverse(),
      }),
    ).toEqual(calendar(KIM, opts));
  });

  it('TC35 같은 effectiveFrom 버전 2개(createdSeq 1, 2): createdSeq 2가 적용', () => {
    const v1 = pattern('2026-12-01', { mon: 1 }, 1);
    const v2 = pattern('2026-12-01', { tue: 1 }, 2);
    for (const versions of [
      [v1, v2],
      [v2, v1],
    ]) {
      const r = calendar({ patternVersions: versions, priceVersions: [] });
      expect(dayNums(r)).toEqual([1, 8, 15, 22, 29]);
    }
  });
});

describe('기준 가격 (TC37~TC39)', () => {
  // 기준 가격 1 "가정 주3회" 4,000, 2 "가정 주2회" 4,500 (둘 다 from 2026-01-01)
  const PLANS: StoreRules = {
    ...STORE,
    plans: {
      1: [storePrice('2026-01-01', 4000)],
      2: [storePrice('2026-01-01', 4500)],
    },
  };
  const plan = (effectiveFrom: string, planId: number) =>
    ({ effectiveFrom, mode: 'plan', planId, createdSeq: 900 + planId }) as const;

  it('TC37 박씨네 + 기준 가격 "가정 주2회": 4,500×10 = 45,000', () => {
    const r = calendar(withRules(PARK, { prices: [plan('2026-01-01', 2)] }), { store: PLANS });
    expect(lineTuples(r)).toEqual([[4500, 10, 45000]]);
  });

  it('TC38 TC37 + "가정 주2회" 가격 12-15부터 5,000: 라인 2개, 48,000', () => {
    const store: StoreRules = {
      ...PLANS,
      plans: {
        ...PLANS.plans,
        2: [storePrice('2026-01-01', 4500), storePrice('2026-12-15', 5000)],
      },
    };
    const r = calendar(withRules(PARK, { prices: [plan('2026-01-01', 2)] }), { store });
    expect(lineTuples(r)).toEqual([
      [4500, 4, 18000],
      [5000, 6, 30000],
    ]);
    // 가게 기본 단가·다른 기준 가격 고객은 영향 없음
    expect(subtotal(calendar(KIM, { store }))).toBe(52000);
  });

  it('TC39 김씨네 "주3회" → 12-09부터 화·목 + "주2회": 12,000 + 31,500 = 43,500', () => {
    const r = calendar(
      withRules(KIM, {
        patterns: [pattern('2026-12-09', { tue: 1, thu: 1 })],
        prices: [plan('2026-03-01', 1), plan('2026-12-09', 2)],
      }),
      { store: PLANS },
    );
    expect(lineTuples(r)).toEqual([
      [4000, 3, 12000],
      [4500, 7, 31500],
    ]);
  });

  it('기준 가격에 그날 단가가 없으면 NO_PLAN_PRICE', () => {
    expect(() =>
      calendar(withRules(PARK, { prices: [plan('2026-01-01', 3)] }), { store: PLANS }),
    ).toThrow(expect.objectContaining({ code: 'NO_PLAN_PRICE' }));
  });
});

describe('가게 일정 집마다 다르게 (TC40~TC42)', () => {
  const closed25 = [{ date: '2026-12-25', kind: 'closed' as const }];
  const move25to24 = [{ date: '2026-12-25', kind: 'move' as const, moveTo: '2026-12-24' }];

  it('TC40 12-25 쉼 + 김씨네만 12-26(토)에 받음: 김씨네 13회 52,000, A회사는 빠짐 330인분', () => {
    const kim = calendar(KIM, {
      storeDays: closed25,
      storeDayExceptions: [{ date: '2026-12-25', action: 'move', moveTo: '2026-12-26' }],
    });
    expect(day(kim, 25)).toBeUndefined();
    expect(day(kim, 26)).toMatchObject({ quantity: 1, source: 'moved', movedFrom: ['2026-12-25'] });
    expect(subtotal(kim)).toBe(52000);
    expect(kim.cancelled).toEqual([]);
    const a = calendar(ACOMPANY, { storeDays: closed25 });
    expect(totalQty(a)).toBe(330);
  });

  it('TC41 12-25 → 12-24 옮김 + 김씨네만 안 받음: 김씨네 12회 48,000(쉼으로 기록), A회사 24일 20인분', () => {
    const kim = calendar(KIM, {
      storeDays: move25to24,
      storeDayExceptions: [{ date: '2026-12-25', action: 'skip' }],
    });
    expect(subtotal(kim)).toBe(48000);
    expect(kim.cancelled).toEqual([{ date: '2026-12-25', reason: 'store_closed', quantity: 1 }]);
    const a = calendar(ACOMPANY, { storeDays: move25to24 });
    expect(day(a, 24)).toMatchObject({ quantity: 20, source: 'moved' });
  });

  it('TC42 고객별 대체일에 이미 배달이 있으면 합산 + MERGED (12-25 → 12-23)', () => {
    const kim = calendar(KIM, {
      storeDays: closed25,
      storeDayExceptions: [{ date: '2026-12-25', action: 'move', moveTo: '2026-12-23' }],
    });
    expect(day(kim, 23)).toMatchObject({ quantity: 2, flags: ['MERGED'] });
    expect(subtotal(kim)).toBe(52000);
  });

  it('가게 일정이 없는 날의 예외는 무시한다', () => {
    const kim = calendar(KIM, {
      storeDayExceptions: [{ date: '2026-12-25', action: 'skip' }],
    });
    expect(subtotal(kim)).toBe(52000);
  });
});

describe('매일 주문받는 곳 (TC47~TC52)', () => {
  // 2026-12 평일 23일
  const WEEKDAYS_DEC = [
    1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 28, 29, 30, 31,
  ];
  const without = (...skip: number[]) => WEEKDAYS_DEC.filter((d) => !skip.includes(d));

  it('TC47 B회사, 아무것도 안 적음: 배달 0, 0원, 평일 23일이 모두 안 적음(보통 30)', () => {
    const r = calendar(BCOMPANY);
    expect(r.days).toEqual([]);
    expect(subtotal(r)).toBe(0);
    expect(unconfirmedNums(r)).toEqual(WEEKDAYS_DEC);
    expect(r.unconfirmed.every((u) => u.usualQuantity === 30)).toBe(true);
  });

  it('TC48 1일 32, 2일 28, 3일 0 적음: 6,500×60 = 390,000. 3일은 적은 날(취소 기록 없음)', () => {
    const r = calendar(BCOMPANY, {
      overrides: [
        { date: '2026-12-01', quantity: 32 },
        { date: '2026-12-02', quantity: 28 },
        { date: '2026-12-03', quantity: 0 },
      ],
    });
    expect(dayNums(r)).toEqual([1, 2]);
    expect(lineTuples(r)).toEqual([[6500, 60, 390000]]);
    expect(unconfirmedNums(r)).toEqual(without(1, 2, 3));
    expect(r.cancelled).toEqual([]);
    expect(day(r, 1)?.source).toBe('pattern');
  });

  it('TC49 가게가 쉬는 날(12-25)은 적을 날이 아니다', () => {
    const r = calendar(BCOMPANY, { storeDays: [{ date: '2026-12-25', kind: 'closed' }] });
    expect(unconfirmedNums(r)).toEqual(without(25));
    expect(r.cancelled).toEqual([{ date: '2026-12-25', reason: 'store_closed', quantity: 30 }]);
  });

  it('TC50 12-25 → 12-26(토) 옮김: 26일이 적을 날. 26일에 15 적으면 15인분(moved)', () => {
    const storeDays = [{ date: '2026-12-25', kind: 'move' as const, moveTo: '2026-12-26' }];
    const before = calendar(BCOMPANY, { storeDays });
    expect(unconfirmedNums(before)).toEqual([...without(25), 26].sort((a, b) => a - b));
    expect(before.unconfirmed.find((u) => u.date === '2026-12-26')?.movedFrom).toEqual([
      '2026-12-25',
    ]);

    const after = calendar(BCOMPANY, {
      storeDays,
      overrides: [{ date: '2026-12-26', quantity: 15 }],
    });
    expect(day(after, 26)).toMatchObject({ quantity: 15, source: 'moved', unitPrice: 6500 });
    expect(unconfirmedNums(after)).toEqual(without(25));
  });

  it('TC51 A회사가 12-15부터 매일 주문받는 곳으로: 14일까지 160인분 960,000, 15일부터는 안 적음', () => {
    const r = calendar(
      withRules(ACOMPANY, {
        patterns: [pattern('2026-12-15', { mon: 30, wed: 30, fri: 20 }, undefined, 'daily')],
      }),
    );
    expect(dayNums(r)).toEqual([2, 4, 7, 9, 11, 14]);
    expect(lineTuples(r)).toEqual([[6000, 160, 960000]]);
    expect(unconfirmedNums(r)).toEqual([16, 18, 21, 23, 25, 28, 30]);
  });

  it('TC52 잠금: 안 적은 지난 날을 처음 적는 것은 허용, 이미 적은 지난 날을 고치면 RETROACTIVE_CHANGE', () => {
    const empty = calendar(BCOMPANY);
    const entered = calendar(BCOMPANY, { overrides: [{ date: '2026-12-07', quantity: 30 }] });
    const edited = calendar(BCOMPANY, { overrides: [{ date: '2026-12-07', quantity: 25 }] });
    const lock = { lockedThrough: '2026-12-08' };

    const first = diffCalendars(empty.days, entered.days, {
      ...lock,
      firstEntryDates: ['2026-12-07'],
    });
    expect(first.changes.map((c) => c.date)).toEqual(['2026-12-07']);
    expect(first.codes).toEqual([]);

    const fix = diffCalendars(entered.days, edited.days, lock);
    expect(fix.codes).toEqual(['RETROACTIVE_CHANGE']);

    // 발행한 달이면 처음 적는 것이어도 잠긴다
    const issued = diffCalendars(empty.days, entered.days, {
      ...lock,
      issuedMonths: ['2026-12'],
      firstEntryDates: ['2026-12-07'],
    });
    expect(issued.codes).toEqual(['RETROACTIVE_CHANGE', 'ISSUED_MONTH_AFFECTED']);
  });
});
