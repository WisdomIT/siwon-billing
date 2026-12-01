/** 확인 창에 쓰는 결과 문장: "김씨네 12월: 13회 52,000원 → 12회 48,000원" (UX.md 접근성 규칙) */
import { computeMonth, type DbState, type Prepared } from '@siwon/commands';
import type { YM } from '@siwon/engine';
import { monthLabel, shortDay, won } from './format';

export interface ImpactLine {
  customerId: number;
  name: string;
  month: YM;
  text: string;
  issued: boolean;
}

function countOf(state: DbState, customerId: number, month: YM): number | null {
  try {
    return computeMonth(state, customerId, month).calendar.days.reduce((s, d) => s + d.quantity, 0);
  } catch {
    return null;
  }
}

export function impactLines(before: DbState, prepared: Prepared): ImpactLine[] {
  const after = prepared.nextState;
  return prepared.impact.items.map((item) => {
    const c =
      after.customers.find((x) => x.id === item.customerId) ??
      before.customers.find((x) => x.id === item.customerId);
    const unit = c?.unit_label ?? '회';
    const cb = countOf(before, item.customerId, item.month);
    const ca = countOf(after, item.customerId, item.month);
    const side = (count: number | null, total: number | null) =>
      count === null || total === null ? '계산 안 됨' : `${count}${unit} ${won(total)}`;
    const name = c?.name ?? '고객';
    const same = cb === ca && item.totalBefore === item.totalAfter;
    return {
      customerId: item.customerId,
      name,
      month: item.month,
      issued: item.issued,
      text: same
        ? `${name} ${monthLabel(item.month)}: ${side(ca, item.totalAfter)} 그대로 (배달 날짜만 바뀌어요)`
        : `${name} ${monthLabel(item.month)}: ${side(cb, item.totalBefore)} → ${side(ca, item.totalAfter)}`,
    };
  });
}

/** 지난 날짜 중 바뀌는 날짜: '11/30' 또는 '11/28, 11/30 외 3일' */
export function lockedDaysText(prepared: Prepared): string {
  const all = [...new Set(prepared.impact.items.flatMap((i) => i.lockedChanges))].sort();
  const shown = all.slice(0, 5).map(shortDay).join(', ');
  return all.length > 5 ? `${shown} 외 ${all.length - 5}일` : shown;
}
