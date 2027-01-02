/** 화면 표기용 도우미 (계산은 하지 않는다) */
import { dates, type Weekday, type YM, type YMD } from '@siwon/engine';
import type { Clock } from '@siwon/commands';

export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const WEEKDAY_KO: Record<Weekday, string> = {
  mon: '월',
  tue: '화',
  wed: '수',
  thu: '목',
  fri: '금',
  sat: '토',
  sun: '일',
};

export function won(n: number): string {
  return `${n.toLocaleString('ko-KR')}원`;
}

export function monthLabel(month: YM): string {
  const { y, m } = dates.parseYm(month);
  return `${y}년 ${m}월`;
}

/** '12월 9일 (수)' */
export function dayLabel(d: YMD, withWeekday = true): string {
  const { m, d: day } = dates.parseYmd(d);
  return withWeekday ? `${m}월 ${day}일 (${WEEKDAY_KO[dates.weekdayOf(d)]})` : `${m}월 ${day}일`;
}

/** '2026년 12월 9일 (수)': 여러 해에 걸친 기록에 쓴다 */
export function fullDayLabel(d: YMD): string {
  return `${dates.parseYmd(d).y}년 ${dayLabel(d)}`;
}

/** '12/9' */
export function shortDay(d: YMD): string {
  const { m, d: day } = dates.parseYmd(d);
  return `${m}/${day}`;
}

export function addMonths(month: YM, n: number): YM {
  const { y, m } = dates.parseYm(month);
  const total = y * 12 + (m - 1) + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function daysOfMonth(month: YM): YMD[] {
  const { first, last } = dates.monthRange(month);
  return dates.eachDay(first, last);
}

export type StartKey = 'today' | 'tomorrow' | 'nextMonday' | 'nextMonth' | 'custom';

export interface StartOption {
  key: Exclude<StartKey, 'custom'>;
  label: string;
  date: YMD;
}

/** "언제부터?" 선택지 (UX.md 변경 마법사 3단계) */
export function startOptions(today: YMD): StartOption[] {
  const tomorrow = dates.addDays(today, 1);
  const wd = WEEKDAYS.indexOf(dates.weekdayOf(today));
  const nextMonday = dates.addDays(today, 7 - wd);
  const nextMonth = `${addMonths(dates.monthOf(today), 1)}-01`;
  return [
    { key: 'today', label: `오늘 (${shortDay(today)})`, date: today },
    { key: 'tomorrow', label: `내일 (${shortDay(tomorrow)})`, date: tomorrow },
    { key: 'nextMonday', label: `다음 주 월요일 (${shortDay(nextMonday)})`, date: nextMonday },
    { key: 'nextMonth', label: `다음 달 1일 (${shortDay(nextMonth)})`, date: nextMonth },
  ];
}

/** 당일 마감 시각 전이면 오늘, 지나면 내일 (BILLING_LOGIC §12) */
export function defaultStartKey(clock: Clock, cutoff: string): 'today' | 'tomorrow' {
  const time = clock.now.slice(11, 16);
  return time < cutoff ? 'today' : 'tomorrow';
}

/** command_log 시각 → '오후 2:05' 또는 '12/9 오후 2:05' */
export function timeLabel(iso: string, today: YMD): string {
  const day = iso.slice(0, 10);
  const h = Number(iso.slice(11, 13));
  const m = iso.slice(14, 16);
  const t = `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${m}`;
  return day === today ? t : `${shortDay(day)} ${t}`;
}
