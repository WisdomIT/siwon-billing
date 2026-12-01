// M2 완료 조건: 명령으로 TEST_CASES 시나리오를 재현했을 때 엔진 결과와 같다.
import { computeBalance } from '@siwon/engine';
import { describe, expect, it } from 'vitest';
import { invoiceRecords, paymentRecords } from './bridge';
import { CommandError } from './errors';
import { ACOMPANY, ALL, baseSession, KIM, PARK } from './test-session';

const total = (s: ReturnType<typeof baseSession>, id: number, month = '2026-12') =>
  s.month(id, month).draft.total;

describe('기본·가게 일정 (TC01~TC07)', () => {
  it('TC01 김씨네 기본 13회 52,000', () => {
    const s = baseSession();
    expect(s.days(KIM)).toEqual([2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25, 28, 30]);
    expect(total(s, KIM)).toBe(52_000);
  });

  it('TC02 박씨네 기본 10회 40,000', () => {
    const s = baseSession();
    expect(s.days(PARK)).toEqual([1, 3, 8, 10, 15, 17, 22, 24, 29, 31]);
    expect(total(s, PARK)).toBe(40_000);
  });

  it('TC03 12-25 쉬는 날 → 48,000, cancelled=[25]', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'closed' }]);
    expect(total(s, KIM)).toBe(48_000);
    expect(s.month(KIM).calendar.cancelled.map((c) => c.date)).toEqual(['2026-12-25']);
  });

  it('TC04·TC05 12-25 → 12-24 옮기기', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' }]);
    const d24 = s.month(KIM).calendar.days.find((d) => d.date === '2026-12-24');
    expect(d24?.source).toBe('moved');
    expect(d24?.movedFrom).toEqual(['2026-12-25']);
    expect(total(s, KIM)).toBe(52_000);
    expect(total(s, PARK)).toBe(40_000);
  });

  it('TC06 12-25 → 12-23 합산 MERGED', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' }]);
    const d23 = s.month(KIM).calendar.days.find((d) => d.date === '2026-12-23');
    expect(d23?.quantity).toBe(2);
    expect(d23?.flags).toContain('MERGED');
    expect(total(s, KIM)).toBe(52_000);
  });

  it('TC07 2027-01-01 → 2026-12-31 (월을 넘는 대체)', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2027-01-01', kind: 'move', moveTo: '2026-12-31' }]);
    expect(total(s, KIM)).toBe(56_000);
    expect(s.days(KIM, '2027-01')).not.toContain(1);
  });
});

describe('패턴·단가 변경 (TC08~TC13, TC36)', () => {
  it('TC08 12-09부터 화·목 → 40,000', () => {
    const s = baseSession();
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-09',
        quantities: { tue: 1, thu: 1 },
      },
    ]);
    expect(s.days(KIM)).toEqual([2, 4, 7, 10, 15, 17, 22, 24, 29, 31]);
    expect(total(s, KIM)).toBe(40_000);
  });

  it('TC09 12-10부터 화·목 → 44,000', () => {
    const s = baseSession();
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-10',
        quantities: { tue: 1, thu: 1 },
      },
    ]);
    expect(total(s, KIM)).toBe(44_000);
  });

  it('TC10 12-14부터 배달 중단 → 20,000', () => {
    const s = baseSession();
    s.run([
      { type: 'pattern.addVersion', customerId: KIM, effectiveFrom: '2026-12-14', quantities: {} },
    ]);
    expect(s.days(KIM)).toEqual([2, 4, 7, 9, 11]);
    expect(total(s, KIM)).toBe(20_000);
  });

  it('TC11 가게 단가 12-15부터 4,500 → 라인 2개, 55,500', () => {
    const s = baseSession();
    s.run([{ type: 'price.addStoreVersion', effectiveFrom: '2026-12-15', unitPrice: 4500 }]);
    expect(s.month(KIM).lines.map((l) => [l.unitPrice, l.quantity, l.amount])).toEqual([
      [4000, 6, 24_000],
      [4500, 7, 31_500],
    ]);
    expect(total(s, KIM)).toBe(55_500);
  });

  it('TC12 TC11 + 김씨네 고정 3,500 from 2026-01-01 → 45,500', () => {
    const s = baseSession();
    s.run(
      [
        { type: 'price.addStoreVersion', effectiveFrom: '2026-12-15', unitPrice: 4500 },
        {
          type: 'price.addCustomerVersion',
          customerId: KIM,
          effectiveFrom: '2026-01-01',
          mode: 'fixed',
          unitPrice: 3500,
        },
      ],
      { retroactive: true },
    );
    expect(total(s, KIM)).toBe(45_500);
  });

  it('TC13 TC11 + 12-25 → 12-24 (실제 배달일 단가)', () => {
    const s = baseSession();
    s.run([
      { type: 'price.addStoreVersion', effectiveFrom: '2026-12-15', unitPrice: 4500 },
      { type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' },
    ]);
    expect(total(s, KIM)).toBe(55_500);
  });

  it('TC36 TC11 + 12-14 → 12-15 (단가 경계를 넘는 대체) → 56,000', () => {
    const s = baseSession();
    s.run([
      { type: 'price.addStoreVersion', effectiveFrom: '2026-12-15', unitPrice: 4500 },
      { type: 'storeDay.set', date: '2026-12-14', kind: 'move', moveTo: '2026-12-15' },
    ]);
    expect(total(s, KIM)).toBe(56_000);
  });
});

describe('이날만 바꾸기 (TC14~TC19)', () => {
  it('TC14 12-16 0회 → 48,000', () => {
    const s = baseSession();
    s.run([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-16', quantity: 0 }]);
    expect(total(s, KIM)).toBe(48_000);
  });

  it('TC15 12-05(토) 추가 → 56,000', () => {
    const s = baseSession();
    s.run([{ type: 'dayOverride.set', customerId: KIM, date: '2026-12-05', quantity: 1 }]);
    expect(total(s, KIM)).toBe(56_000);
  });

  it('TC16 12-09 단가 5,000 → 53,000', () => {
    const s = baseSession();
    s.run([
      {
        type: 'dayOverride.set',
        customerId: KIM,
        date: '2026-12-09',
        unitPrice: 5000,
        publicNote: '추가 반찬',
      },
    ]);
    expect(s.month(KIM).lines.map((l) => l.unitPrice)).toEqual([4000, 5000]);
    expect(total(s, KIM)).toBe(53_000);
  });

  it('TC17 TC06 + 12-23 1회 (set) → 48,000', () => {
    const s = baseSession();
    s.run([
      { type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' },
      { type: 'dayOverride.set', customerId: KIM, date: '2026-12-23', quantity: 1 },
    ]);
    expect(total(s, KIM)).toBe(48_000);
  });

  it('TC18 쉬는 날 + 그날 배달 → CLOSED_BUT_OVERRIDDEN, 52,000', () => {
    const s = baseSession();
    s.run([
      { type: 'storeDay.set', date: '2026-12-25', kind: 'closed' },
      { type: 'dayOverride.set', customerId: KIM, date: '2026-12-25', quantity: 1 },
    ]);
    expect(s.month(KIM).calendar.days.find((d) => d.date === '2026-12-25')?.flags).toContain(
      'CLOSED_BUT_OVERRIDDEN',
    );
    expect(total(s, KIM)).toBe(52_000);
  });

  it('TC19 12-11 무료(0원) → 48,000', () => {
    const s = baseSession();
    s.run([
      {
        type: 'dayOverride.set',
        customerId: KIM,
        date: '2026-12-11',
        unitPrice: 0,
        publicNote: '서비스',
      },
    ]);
    expect(total(s, KIM)).toBe(48_000);
  });
});

describe('회사(인분) (TC20~TC22)', () => {
  it('TC20 A회사 기본 350인분 2,100,000', () => {
    expect(total(baseSession(), ACOMPANY)).toBe(2_100_000);
  });

  it('TC21 12-09 10인분 → 1,980,000', () => {
    const s = baseSession();
    s.run([{ type: 'dayOverride.set', customerId: ACOMPANY, date: '2026-12-09', quantity: 10 }]);
    expect(total(s, ACOMPANY)).toBe(1_980_000);
  });

  it('TC22 12-15부터 월35·수35·금25 + 6,500 → 2,422,500', () => {
    const s = baseSession();
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: ACOMPANY,
        effectiveFrom: '2026-12-15',
        quantities: { mon: 35, wed: 35, fri: 25 },
      },
      {
        type: 'price.addCustomerVersion',
        customerId: ACOMPANY,
        effectiveFrom: '2026-12-15',
        mode: 'fixed',
        unitPrice: 6500,
      },
    ]);
    expect(total(s, ACOMPANY)).toBe(2_422_500);
  });
});

describe('조정·끝전 (TC23·TC24)', () => {
  it('TC23 정률 −3%, +5,000, −2,000, 끝전 100원 → 56,800 (내부 메모는 청구서에 없음)', () => {
    const s = baseSession();
    s.run([
      { type: 'price.addStoreVersion', effectiveFrom: '2026-12-15', unitPrice: 4500 },
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-12',
        kind: 'percent',
        value: -300,
        publicLabel: '장기고객 할인',
        internalMemo: '사장님 지인',
      },
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-12',
        kind: 'amount',
        value: 5000,
        publicLabel: '추가 반찬',
        sortOrder: 1,
      },
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-12',
        kind: 'amount',
        value: -2000,
        publicLabel: '할인',
        sortOrder: 2,
      },
      { type: 'settings.update', key: 'rounding_unit', value: '100' },
    ]);
    const draft = s.month(KIM).draft;
    expect(draft.total).toBe(56_800);
    expect(JSON.stringify(draft)).not.toContain('사장님 지인');
  });

  it('TC24 TC09 + 정률 −3.33% → 42,535', () => {
    const s = baseSession();
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-10',
        quantities: { tue: 1, thu: 1 },
      },
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-12',
        kind: 'percent',
        value: -333,
        publicLabel: '할인',
      },
    ]);
    expect(total(s, KIM)).toBe(42_535);
  });
});

/** 김씨네 11월 50,000 발행(11월 기본 52,000 − 2,000), 12-05 입금 30,000, 12월 발행 */
function tc27() {
  const s = baseSession();
  s.run([
    {
      type: 'adjustment.add',
      customerId: KIM,
      month: '2026-11',
      kind: 'amount',
      value: -2000,
      publicLabel: '할인',
    },
    { type: 'invoice.issue', customerId: KIM, month: '2026-11' },
  ]);
  s.today = '2026-12-05';
  s.run([
    {
      type: 'payment.add',
      customerId: KIM,
      paidOn: '2026-12-05',
      amount: 30_000,
      method: '계좌이체',
    },
  ]);
  s.today = '2026-12-31';
  s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-12' }]);
  return s;
}

const balance = (s: ReturnType<typeof baseSession>, asOf: string) =>
  computeBalance({
    invoices: invoiceRecords(s.state, KIM),
    payments: paymentRecords(s.state, KIM),
    asOf,
  });

describe('발행·수금 (TC27~TC30)', () => {
  it('TC27 12월 청구 52,000 + 전월 미수 20,000 = 72,000', () => {
    const s = tc27();
    const dec = s.state.invoices.find((i) => i.month === '2026-12');
    expect(dec?.total).toBe(52_000);
    expect(dec?.prev_balance).toBe(20_000);
    const snap = JSON.parse(dec?.snapshot_json ?? '{}');
    expect(snap.amountDue).toBe(72_000);
    expect(snap.customer.name).toBe('김씨네');
  });

  it('TC28 2027-01-03 72,000 입금 → 둘 다 완납, 잔액 0', () => {
    const s = tc27();
    s.today = '2027-01-03';
    s.run([{ type: 'payment.add', customerId: KIM, paidOn: '2027-01-03', amount: 72_000 }]);
    const b = balance(s, '2027-01-03');
    expect(b.balance).toBe(0);
    expect(b.invoices.map((i) => i.status)).toEqual(['paid', 'paid']);
  });

  it('TC29 40,000 입금 → 11월 완납, 12월 일부, 잔액 32,000', () => {
    const s = tc27();
    s.run([{ type: 'payment.add', customerId: KIM, paidOn: '2026-12-31', amount: 40_000 }]);
    const b = balance(s, '2026-12-31');
    expect(b.balance).toBe(32_000);
    expect(b.invoices.map((i) => i.status)).toEqual(['paid', 'partial']);
  });

  it('TC30 11월 재발행 46,000 → v1 무효, 12월 전월 미수 = 46,000 − 입금', () => {
    const s = baseSession();
    s.run([
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-11',
        kind: 'amount',
        value: -2000,
        publicLabel: '할인',
      },
      { type: 'invoice.issue', customerId: KIM, month: '2026-11' },
    ]);
    const p = s.prepare([
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-11',
        kind: 'amount',
        value: -4000,
        publicLabel: '11월 정정',
      },
      { type: 'invoice.reissue', customerId: KIM, month: '2026-11', reason: '금액 정정' },
    ]);
    expect(p.requires.issuedMonth).toBe(true);
    s.run(
      [
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-11',
          kind: 'amount',
          value: -4000,
          publicLabel: '11월 정정',
        },
        { type: 'invoice.reissue', customerId: KIM, month: '2026-11', reason: '금액 정정' },
      ],
      { issuedMonth: true },
    );
    const nov = s.state.invoices.filter((i) => i.month === '2026-11');
    expect(nov.map((i) => [i.version, i.status, i.total])).toEqual([
      [1, 'void', 50_000],
      [2, 'issued', 46_000],
    ]);
    s.today = '2026-12-05';
    s.run([{ type: 'payment.add', customerId: KIM, paidOn: '2026-12-05', amount: 30_000 }]);
    s.today = '2026-12-31';
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-12' }]);
    expect(s.state.invoices.find((i) => i.month === '2026-12')?.prev_balance).toBe(16_000);
  });
});

describe('잠금 (TC31~TC33)', () => {
  it('TC31 오늘 12-09(어제까지 잠김), 12-07부터 화·목 → RETROACTIVE_CHANGE [7, 8]', () => {
    const s = baseSession();
    s.today = '2026-12-09';
    const cmd = {
      type: 'pattern.addVersion',
      customerId: KIM,
      effectiveFrom: '2026-12-07',
      quantities: { tue: 1, thu: 1 },
    } as const;
    const p = s.prepare([cmd]);
    expect(p.impact.lockedThrough).toBe('2026-12-08');
    expect(p.impact.codes).toEqual(['RETROACTIVE_CHANGE']);
    expect(p.impact.items.flatMap((i) => i.lockedChanges)).toEqual(['2026-12-07', '2026-12-08']);
    expect(() => s.run([cmd])).toThrow(CommandError);
    s.run([cmd], { retroactive: true });
    expect(s.state.command_log.at(-1)?.retroactive).toBe(1);
  });

  it('TC32 같은 변경을 12-09부터 → 확인 없이 적용', () => {
    const s = baseSession();
    s.today = '2026-12-09';
    const p = s.run([
      {
        type: 'pattern.addVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-09',
        quantities: { tue: 1, thu: 1 },
      },
    ]);
    expect(p.impact.codes).toEqual([]);
    expect(s.state.command_log.at(-1)?.retroactive).toBe(0);
  });

  it('TC33 11월 발행 후 11월 날짜 변경 → ISSUED_MONTH_AFFECTED', () => {
    const s = baseSession();
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }]);
    const p = s.prepare([
      { type: 'dayOverride.set', customerId: KIM, date: '2026-11-10', quantity: 2 },
    ]);
    expect(p.impact.codes).toEqual(['RETROACTIVE_CHANGE', 'ISSUED_MONTH_AFFECTED']);
    expect(p.impact.items).toHaveLength(1);
    expect(p.impact.items[0]).toMatchObject({ customerId: KIM, month: '2026-11', issued: true });
  });

  it('자동 잠금을 끄면 지난 날짜도 확인 없이 바뀐다', () => {
    const s = baseSession();
    s.today = '2026-12-09';
    s.run([{ type: 'settings.update', key: 'auto_lock', value: '0' }]);
    const p = s.run([
      {
        type: 'pattern.addVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-07',
        quantities: { tue: 1, thu: 1 },
      },
    ]);
    expect(p.impact.lockedThrough).toBeNull();
    expect(p.requires.retroactive).toBe(false);
  });
});

describe('결정성 (TC35)', () => {
  it('TC35 같은 시작일 버전 2개 → 나중에 넣은 것(seq 큰 것)이 적용', () => {
    const s = baseSession();
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: PARK,
        effectiveFrom: '2026-12-01',
        quantities: { mon: 1 },
      },
      {
        type: 'pattern.addVersion',
        customerId: PARK,
        effectiveFrom: '2026-12-01',
        quantities: { fri: 1 },
      },
    ]);
    expect(s.days(PARK)).toEqual([4, 11, 18, 25]);
  });

  it('전부 확인하면 어떤 batch든 적용된다 (ALL)', () => {
    const s = baseSession();
    s.run([{ type: 'storeDay.set', date: '2026-11-30', kind: 'closed' }], ALL);
    expect(s.days(KIM, '2026-11')).not.toContain(30);
  });
});
