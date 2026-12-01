import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysInMonth,
  eachDay,
  fromDayNumber,
  monthRange,
  parseYmd,
  toDayNumber,
  weekdayOf,
} from './date';
import { EngineError } from './errors';

describe('date helpers', () => {
  it('weekday: 2026-12-01은 화요일, 1970-01-01은 목요일', () => {
    expect(weekdayOf('2026-12-01')).toBe('tue');
    expect(weekdayOf('2027-01-01')).toBe('fri');
    expect(weekdayOf('1970-01-01')).toBe('thu');
    expect(weekdayOf('1969-12-31')).toBe('wed');
  });

  it('addDays: 월·연·윤년 경계', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-01', -14)).toBe('2026-11-17');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29');
  });

  it('dayNumber 왕복', () => {
    for (let n = -1000; n < 60000; n += 37) expect(toDayNumber(fromDayNumber(n))).toBe(n);
  });

  it('monthRange·daysInMonth·eachDay', () => {
    expect(monthRange('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(eachDay('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('잘못된 날짜는 거부', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-01', '20261201', '']) {
      expect(() => parseYmd(bad)).toThrow(EngineError);
    }
  });
});
