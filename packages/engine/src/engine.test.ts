// TEST_CASES 외 계약 검사
import { describe, expect, it } from 'vitest';
import { buildCalendar } from './calendar';
import { EngineError } from './errors';
import { buildInvoiceDraft } from './invoice';
import { calendar, KIM, STORE } from './test-fixtures';

describe('engine contracts', () => {
  it('가게 기본 단가가 없는 날짜면 NO_STORE_PRICE', () => {
    expect(() =>
      buildCalendar({
        month: '2026-12',
        customer: KIM,
        store: { priceVersions: [] },
        storeDays: [],
        overrides: [],
      }),
    ).toThrow(expect.objectContaining({ code: 'NO_STORE_PRICE' }));
  });

  it('정수가 아닌 수량·금액은 거부 (절대 규칙 1)', () => {
    expect(() => calendar(KIM, { overrides: [{ date: '2026-12-02', quantity: 1.5 }] })).toThrow(
      EngineError,
    );
    expect(() =>
      buildInvoiceDraft({
        lines: [],
        roundingUnit: 0,
        adjustments: [{ kind: 'amount', value: 10.5, publicLabel: 'x', sortOrder: 0 }],
      }),
    ).toThrow(expect.objectContaining({ code: 'NON_INTEGER' }));
  });

  it('move인데 moveTo가 없으면 MISSING_MOVE_TO', () => {
    expect(() => calendar(KIM, { storeDays: [{ date: '2026-12-02', kind: 'move' }] })).toThrow(
      expect.objectContaining({ code: 'MISSING_MOVE_TO' }),
    );
  });

  it('내부 메모는 notes가 아니라 internalNotes에만 들어간다', () => {
    const r = calendar(KIM, {
      storeDays: [
        {
          date: '2026-12-25',
          kind: 'move',
          moveTo: '2026-12-24',
          publicNote: '성탄절 휴무로 24일에 배달',
          internalMemo: '사장님 가족 행사',
        },
      ],
    });
    const d24 = r.days.find((d) => d.date === '2026-12-24');
    expect(d24?.notes).toEqual(['성탄절 휴무로 24일에 배달']);
    expect(d24?.internalNotes).toEqual(['사장님 가족 행사']);
  });

  it('첫 패턴 버전 이전 날짜는 배달 없음', () => {
    const r = calendar(KIM, { month: '2026-02' });
    expect(r.days).toEqual([]);
    expect(STORE.priceVersions).toHaveLength(1);
  });
});
