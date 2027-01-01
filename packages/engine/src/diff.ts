import { compareYmd, monthOf } from './date';
import type { CalendarDiff, DayChange, DayValue, DeliveryDay, LockCode, YM, YMD } from './types';

export interface DiffOptions {
  /** 이 날짜까지(포함)는 확정. null = 잠금 없음 */
  lockedThrough: YMD | null;
  /** 청구서가 발행된 달. 그 달 전체가 잠긴 것으로 본다. */
  issuedMonths?: readonly YM[];
  /**
   * 안 적은 날에 수량을 처음 적은 날짜. 지난 날짜여도 잠금일 때문에 막지 않는다
   * (발행된 달이면 그대로 잠긴다). BILLING_LOGIC §9
   */
  firstEntryDates?: readonly YMD[];
}

const valueOf = (d: DeliveryDay | undefined): DayValue | null =>
  d ? { quantity: d.quantity, unitPrice: d.unitPrice } : null;

/**
 * 변경 전/후 달력을 날짜별로 비교한다. 미리보기와 잠금 검사 공용 (BILLING_LOGIC §9)
 * 규칙 종류를 가리지 않고 결과(수량·단가)가 달라진 날짜만 본다.
 */
export function diffCalendars(
  before: readonly DeliveryDay[],
  after: readonly DeliveryDay[],
  options: DiffOptions,
): CalendarDiff {
  const b = new Map(before.map((d) => [d.date, d]));
  const a = new Map(after.map((d) => [d.date, d]));
  const dates = [...new Set([...b.keys(), ...a.keys()])].sort(compareYmd);

  const changes: DayChange[] = [];
  for (const date of dates) {
    const bv = valueOf(b.get(date));
    const av = valueOf(a.get(date));
    const same =
      bv !== null && av !== null
        ? bv.quantity === av.quantity && bv.unitPrice === av.unitPrice
        : bv === av;
    if (!same) changes.push({ date, before: bv, after: av });
  }

  const issued = new Set(options.issuedMonths ?? []);
  const { lockedThrough } = options;
  const firstEntry = new Set(options.firstEntryDates ?? []);
  const isLocked = (d: YMD) =>
    (lockedThrough !== null && d <= lockedThrough && !firstEntry.has(d)) || issued.has(monthOf(d));

  const lockedChanges = changes.filter((c) => isLocked(c.date)).map((c) => c.date);
  const issuedMonthsAffected = [
    ...new Set(changes.map((c) => monthOf(c.date)).filter((m) => issued.has(m))),
  ].sort();

  const codes: LockCode[] = [];
  if (lockedChanges.length > 0) codes.push('RETROACTIVE_CHANGE');
  if (issuedMonthsAffected.length > 0) codes.push('ISSUED_MONTH_AFFECTED');

  return { changes, lockedChanges, issuedMonthsAffected, codes };
}
