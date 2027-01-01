/**
 * 매일 주문받는 곳(BILLING_LOGIC §3): 적을 날·안 적은 날·적는 명령.
 * 수량·금액은 엔진 결과(computeMonth)만 쓴다. 여기서는 "어느 날을 적어야 하는지"만 모은다.
 */
import { computeMonth, type Command, type CustomerRow, type DbState } from '@siwon/commands';
import { dates, type YM, type YMD } from '@siwon/engine';
import { addMonths } from './format';

function withoutOverrides(state: DbState, customerId: number): DbState {
  return {
    ...state,
    day_overrides: state.day_overrides.filter((o) => o.customer_id !== customerId),
  };
}

/**
 * 이 달에 인분을 적어야 하는 날 → 보통 인분. 이미 적은 날도 들어 있다
 * (적은 것을 모두 지웠을 때 '안 적음'이 되는 날 = 적을 날).
 */
export function dailySlots(state: DbState, customerId: number, month: YM): Map<YMD, number> {
  try {
    const r = computeMonth(withoutOverrides(state, customerId), customerId, month);
    return new Map(r.calendar.unconfirmed.map((u) => [u.date, u.usualQuantity]));
  } catch {
    return new Map();
  }
}

export interface MissingEntry {
  customerId: number;
  name: string;
  unitLabel: string;
  date: YMD;
  usualQuantity: number;
}

/** 이 달에서 오늘까지 안 적은 날 */
export function missingInMonth(
  state: DbState,
  customer: CustomerRow,
  month: YM,
  today: YMD,
): MissingEntry[] {
  try {
    return computeMonth(state, customer.id, month)
      .calendar.unconfirmed.filter((u) => u.date <= today)
      .map((u) => ({
        customerId: customer.id,
        name: customer.name,
        unitLabel: customer.unit_label,
        date: u.date,
        usualQuantity: u.usualQuantity,
      }));
  } catch {
    return [];
  }
}

/** 할 일용: 지난달과 이번 달에서 오늘까지 안 적은 날 (날짜순) */
export function missingEntries(state: DbState, today: YMD): MissingEntry[] {
  const thisMonth = dates.monthOf(today);
  const months = [addMonths(thisMonth, -1), thisMonth];
  const out: MissingEntry[] = [];
  for (const c of state.customers) {
    if (c.archived_at) continue;
    for (const m of months) out.push(...missingInMonth(state, c, m, today));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.customerId - b.customerId);
}

export interface OrderSlot {
  customer: CustomerRow;
  usualQuantity: number;
  /** 이미 적은 인분. 안 적었으면 null */
  entered: number | null;
  /** 이 날 전에 마지막으로 적은 인분 (참고) */
  last: number | null;
}

/** 그날 인분을 적어야 하는 곳 전부 (적은 곳 포함) */
export function orderSlotsOn(state: DbState, date: YMD): OrderSlot[] {
  const month = dates.monthOf(date);
  const out: OrderSlot[] = [];
  for (const c of state.customers) {
    if (c.archived_at) continue;
    const usual = dailySlots(state, c.id, month).get(date);
    if (usual === undefined) continue;
    const mine = state.day_overrides.filter((o) => o.customer_id === c.id && o.quantity !== null);
    const entered = mine.find((o) => o.date === date)?.quantity ?? null;
    const before = mine.filter((o) => o.date < date).sort((a, b) => b.date.localeCompare(a.date));
    out.push({ customer: c, usualQuantity: usual, entered, last: before[0]?.quantity ?? null });
  }
  return out.sort(
    (a, b) => a.customer.sort_order - b.customer.sort_order || a.customer.id - b.customer.id,
  );
}

/** 그날 인분을 적는 명령. 그날 따로 정한 단가·문구·메모는 그대로 둔다 */
export function entryCommand(
  state: DbState,
  customerId: number,
  date: YMD,
  quantity: number,
): Command {
  const o = state.day_overrides.find((x) => x.customer_id === customerId && x.date === date);
  return {
    type: 'dayOverride.set',
    customerId,
    date,
    quantity,
    ...(o?.unit_price != null && { unitPrice: o.unit_price }),
    ...(o?.public_note && { publicNote: o.public_note }),
    ...(o?.internal_memo && { internalMemo: o.internal_memo }),
  };
}
