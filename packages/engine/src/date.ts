/**
 * 문자열 날짜 헬퍼. 'YYYY-MM-DD'(로컬 날짜)만 다루고 Date 객체를 쓰지 않는다 (AGENTS.md 절대 규칙 2).
 * 날짜 ↔ 일련번호 변환은 그레고리력 정수 공식(Howard Hinnant, days_from_civil)을 쓴다.
 */
import { EngineError } from './errors';
import type { Weekday, YM, YMD } from './types';

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const YM_RE = /^(\d{4})-(\d{2})$/;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

export function parseYmd(s: YMD): { y: number; m: number; d: number } {
  const match = YMD_RE.exec(s);
  if (!match) throw new EngineError('INVALID_DATE', s);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw new EngineError('INVALID_DATE', s);
  return { y, m, d };
}

export function parseYm(s: YM): { y: number; m: number } {
  const match = YM_RE.exec(s);
  if (!match) throw new EngineError('INVALID_MONTH', s);
  const y = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) throw new EngineError('INVALID_MONTH', s);
  return { y, m };
}

export function assertYmd(s: YMD): void {
  parseYmd(s);
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const pad4 = (n: number) => String(n).padStart(4, '0');

export function formatYmd(y: number, m: number, d: number): YMD {
  return `${pad4(y)}-${pad2(m)}-${pad2(d)}`;
}

/** 1970-01-01 = 0 인 일련번호 */
export function toDayNumber(s: YMD): number {
  const { y: y0, m, d } = parseYmd(s);
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDayNumber(n: number): YMD {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return formatYmd(y, m, d);
}

export function addDays(s: YMD, days: number): YMD {
  return fromDayNumber(toDayNumber(s) + days);
}

// 1970-01-01은 목요일
const WEEKDAYS_FROM_THU: readonly Weekday[] = ['thu', 'fri', 'sat', 'sun', 'mon', 'tue', 'wed'];

export function weekdayOf(s: YMD): Weekday {
  const n = toDayNumber(s);
  return WEEKDAYS_FROM_THU[((n % 7) + 7) % 7] as Weekday;
}

export function monthOf(s: YMD): YM {
  assertYmd(s);
  return s.slice(0, 7);
}

export function monthRange(month: YM): { first: YMD; last: YMD } {
  const { y, m } = parseYm(month);
  return { first: formatYmd(y, m, 1), last: formatYmd(y, m, daysInMonth(y, m)) };
}

/** from..to (양 끝 포함) */
export function eachDay(from: YMD, to: YMD): YMD[] {
  const out: YMD[] = [];
  const end = toDayNumber(to);
  for (let n = toDayNumber(from); n <= end; n++) out.push(fromDayNumber(n));
  return out;
}

/** 형식이 고정된 'YYYY-MM-DD'는 사전순 비교가 곧 날짜 비교다. */
export function compareYmd(a: YMD, b: YMD): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
