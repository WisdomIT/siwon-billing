import { emptyState, prepareBatch, type Command, type DbState } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import { baseQuantityOn, monthView, quantityText } from './cells';
import { defaultStartKey, startOptions, timeLabel, won } from './format';
import { impactLines } from './impact';
import { holidaySuggestions, monthWarnings, recentChanges } from './suggest';

const clock = { today: '2026-12-09', now: '2026-12-09T10:00:00+09:00' };
let n = 0;

function run(state: DbState, commands: Command[], summary = '작업'): DbState {
  n += 1;
  return prepareBatch(state, { id: `t${n}`, origin: 'ui', summary, commands }, clock).nextState;
}

function base(): DbState {
  let s = emptyState();
  s = run(
    s,
    [
      { type: 'price.addStoreVersion', effectiveFrom: '2000-01-01', unitPrice: 4000 },
      {
        type: 'customer.create',
        customerType: 'household',
        name: '김씨네',
        initialPattern: { effectiveFrom: '2026-03-01', quantities: { mon: 1, wed: 1, fri: 1 } },
      },
      {
        type: 'customer.create',
        customerType: 'company',
        name: 'A회사',
        initialPattern: { effectiveFrom: '2026-11-01', quantities: { mon: 30, wed: 30, fri: 20 } },
        initialPrice: { mode: 'fixed', unitPrice: 6000 },
      },
    ],
    '처음',
  );
  return { ...s, holidays: [{ date: '2026-12-25', name: '성탄절', source: 'bundled' }] };
}

describe('표기', () => {
  it('금액·시작일 선택지·마감 시각', () => {
    expect(won(2_100_000)).toBe('2,100,000원');
    const opts = startOptions('2026-12-09'); // 수요일
    expect(opts.map((o) => o.date)).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-14',
      '2027-01-01',
    ]);
    expect(
      defaultStartKey({ today: '2026-12-09', now: '2026-12-09T08:59:00+09:00' }, '09:00'),
    ).toBe('today');
    expect(
      defaultStartKey({ today: '2026-12-09', now: '2026-12-09T09:00:00+09:00' }, '09:00'),
    ).toBe('tomorrow');
    expect(startOptions('2026-12-14')[2]?.date).toBe('2026-12-21'); // 월요일이면 다음 주 월요일
    expect(timeLabel('2026-12-09T14:05:00+09:00', '2026-12-09')).toBe('오후 2:05');
    expect(timeLabel('2026-12-08T09:30:00+09:00', '2026-12-09')).toBe('12/8 오전 9:30');
  });
});

describe('월 표 칸', () => {
  it('가정은 ●, 회사는 숫자', () => {
    const s = base();
    const [kim, a] = s.customers;
    expect(quantityText(kim!, 1)).toBe('●');
    expect(quantityText(kim!, 2)).toBe('2');
    expect(quantityText(a!, 30)).toBe('30');
    expect(quantityText(a!, 0)).toBe('');
  });

  it('이날만 바꾸기·쉬는 날·옮김을 색 구분과 이유로 보여 준다 (내부 메모는 화면에만)', () => {
    let s = base();
    s = run(s, [
      {
        type: 'dayOverride.set',
        customerId: 2,
        date: '2026-12-09',
        quantity: 10,
        publicNote: '회식',
        internalMemo: '부장님 전화',
      },
      { type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' },
      { type: 'storeDay.set', date: '2026-12-18', kind: 'closed', publicNote: '가게 휴무' },
    ]);
    const a = s.customers[1]!;
    const days = ['2026-12-09', '2026-12-18', '2026-12-24', '2026-12-25'];
    const [d9, d18, d24, d25] = monthView(s, a, '2026-12', days).cells;
    expect(d9).toMatchObject({ quantity: 10, overridden: true, patternQuantity: 30 });
    expect(d9?.reasons).toEqual(
      expect.arrayContaining([
        '규칙: 30인분',
        '이날만 10인분',
        '영수증 문구: 회식',
        '메모: 부장님 전화',
      ]),
    );
    expect(d18).toMatchObject({ quantity: 0, closed: true });
    expect(d24).toMatchObject({ quantity: 20, movedIn: true });
    expect(d24?.reasons).toContain('12/25 배달을 옮겨 옴');
    expect(d25).toMatchObject({ quantity: 0, movedOut: '2026-12-24' });
  });

  it('원래대로 판단용 수량은 이날만 바꾸기를 뺀 값', () => {
    let s = base();
    s = run(s, [{ type: 'dayOverride.set', customerId: 2, date: '2026-12-09', quantity: 10 }]);
    expect(baseQuantityOn(s, 2, '2026-12-09')).toBe(30);
    expect(baseQuantityOn(s, 1, '2026-12-10')).toBe(0);
  });

  it('합산된 날은 경고', () => {
    let s = base();
    s = run(s, [{ type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-23' }]);
    expect(monthWarnings(s, '2026-12').map((w) => [w.name, w.date])).toEqual([
      ['김씨네', '2026-12-23'],
      ['A회사', '2026-12-23'],
    ]);
  });
});

describe('할 일', () => {
  it('공휴일에 배달이 있으면 쉬나요? 제안, 정하면 사라진다', () => {
    let s = base();
    expect(holidaySuggestions(s, '2026-12')).toEqual([
      { date: '2026-12-25', name: '성탄절', customers: 2 },
    ]);
    const dismissed = run(s, [
      { type: 'settings.update', key: 'dismissed_holidays', value: '2026-12-25' },
    ]);
    expect(holidaySuggestions(dismissed, '2026-12')).toEqual([]);
    s = run(s, [{ type: 'storeDay.set', date: '2026-12-25', kind: 'closed' }]);
    expect(holidaySuggestions(s, '2026-12')).toEqual([]);
  });

  it('배달이 없는 공휴일은 묻지 않는다', () => {
    const s = {
      ...base(),
      holidays: [{ date: '2026-12-26', name: '토요일 행사', source: 'manual' as const }],
    };
    expect(holidaySuggestions(s, '2026-12')).toEqual([]);
  });

  it('최근 바꾼 것: 최신순, 되돌린 것 제외', () => {
    let s = base();
    s = run(s, [{ type: 'storeDay.set', date: '2026-12-18', kind: 'closed' }], '18일 쉼');
    s = run(
      s,
      [{ type: 'dayOverride.set', customerId: 1, date: '2026-12-16', quantity: 0 }],
      '김씨네 16일 빼기',
    );
    expect(recentChanges(s).map((r) => r.summary)).toEqual(['김씨네 16일 빼기', '18일 쉼', '처음']);
  });
});

describe('확인 창 문장', () => {
  it('고객·월별 전후 금액', () => {
    const s = base();
    const p = prepareBatch(
      s,
      {
        id: 'x',
        origin: 'ui',
        summary: '',
        commands: [{ type: 'dayOverride.set', customerId: 1, date: '2026-12-16', quantity: 0 }],
      },
      clock,
    );
    expect(impactLines(s, p).map((l) => l.text)).toEqual([
      '김씨네 2026년 12월: 13회 52,000원 → 12회 48,000원',
    ]);
    const moved = prepareBatch(
      s,
      {
        id: 'y',
        origin: 'ui',
        summary: '',
        commands: [
          { type: 'storeDay.set', date: '2026-12-25', kind: 'move', moveTo: '2026-12-24' },
        ],
      },
      clock,
    );
    expect(impactLines(s, moved).map((l) => l.text)).toEqual([
      '김씨네 2026년 12월: 13회 52,000원 그대로 (배달 날짜만 바뀌어요)',
      'A회사 2026년 12월: 350인분 2,100,000원 그대로 (배달 날짜만 바뀌어요)',
    ]);
  });
});
