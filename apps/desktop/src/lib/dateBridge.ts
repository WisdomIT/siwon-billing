/** 날짜 선택 라이브러리(Date)와 앱('YYYY-MM-DD') 사이의 경계. Date는 여기서만 만든다. */
import { dates, type YMD } from '@siwon/engine';

export function toDate(d: YMD): Date {
  const { y, m, d: day } = dates.parseYmd(d);
  return new Date(y, m - 1, day);
}

export function fromDate(d: Date): YMD {
  return dates.formatYmd(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
