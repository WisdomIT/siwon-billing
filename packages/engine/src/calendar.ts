import { addDays, assertYmd, compareYmd, eachDay, monthOf, monthRange, weekdayOf } from './date';
import { assertNonNegativeInteger, EngineError } from './errors';
import type {
  CalendarResult,
  CalendarWarning,
  CancelledDay,
  CustomerRules,
  DayFlag,
  DayOverride,
  DeliveryDay,
  DeliverySource,
  StoreDay,
  StoreDayException,
  StoreRules,
  UnconfirmedDay,
  YM,
  YMD,
} from './types';
import { resolveVersion, unitPriceAt } from './version';

/** 대체 배달이 월을 넘을 수 있어 대상 월 앞뒤로 이만큼 더 계산한다 (BILLING_LOGIC §5 월 경계) */
export const CALENDAR_MARGIN_DAYS = 14;

export interface BuildCalendarInput {
  month: YM;
  customer: CustomerRules;
  store: StoreRules;
  storeDays: readonly StoreDay[];
  /** 이 고객의 날짜 예외 */
  overrides: readonly DayOverride[];
  /** 이 고객의 가게 일정 예외 (그날 가게 일정 대신 적용) */
  storeDayExceptions?: readonly StoreDayException[];
}

/** 가게 일정에 이 고객의 예외를 덮어쓴 '이 고객이 보는 가게 일정' */
function effectiveStoreDays(
  storeDays: readonly StoreDay[],
  exceptions: readonly StoreDayException[],
): StoreDay[] {
  const exc = new Map(exceptions.map((e) => [e.date, e]));
  return storeDays.map((sd) => {
    const e = exc.get(sd.date);
    if (!e) return sd;
    if (e.action === 'skip') {
      const { moveTo: _drop, ...rest } = sd;
      void _drop;
      return { ...rest, kind: 'closed' };
    }
    if (!e.moveTo) throw new EngineError('MISSING_MOVE_TO', `exception ${e.date}`);
    return { ...sd, kind: 'move', moveTo: e.moveTo };
  });
}

interface Draft {
  date: YMD;
  quantity: number;
  source: DeliverySource;
  movedFrom: YMD[];
  flags: DayFlag[];
  notes: string[];
  internalNotes: string[];
  quantityOverridden: boolean;
  unitPriceOverride: number | null;
  /** 매일 주문받는 날인데 아직 수량을 적지 않음. quantity는 보통 인분(참고) */
  pending: boolean;
}

function newDraft(date: YMD, quantity: number, source: DeliverySource): Draft {
  return {
    date,
    quantity,
    source,
    movedFrom: [],
    flags: [],
    notes: [],
    internalNotes: [],
    quantityOverridden: false,
    unitPriceOverride: null,
    pending: false,
  };
}

function addFlag(d: Draft, flag: DayFlag) {
  if (!d.flags.includes(flag)) d.flags.push(flag);
}

function addNotes(d: Draft, publicNote: string | undefined, internalMemo: string | undefined) {
  if (publicNote) d.notes.push(publicNote);
  if (internalMemo) d.internalNotes.push(internalMemo);
}

const byDate = <T extends { date: YMD }>(a: T, b: T) => compareYmd(a.date, b.date);

/**
 * 고객 한 명의 한 달 배달 달력. 적용 순서는 고정: 패턴 → 가게 일정 → 고객 날짜 예외 (PRINCIPLES P6)
 * 날짜마다 독립적으로 판단하고, 주·월 단위 횟수를 직접 계산하지 않는다 (P1).
 */
export function buildCalendar(input: BuildCalendarInput): CalendarResult {
  const { month, customer, store } = input;
  const allStoreDays = effectiveStoreDays(input.storeDays, input.storeDayExceptions ?? []);
  const { first, last } = monthRange(month);
  const from = addDays(first, -CALENDAR_MARGIN_DAYS);
  const to = addDays(last, CALENDAR_MARGIN_DAYS);
  const inRange = (d: YMD) => d >= from && d <= to;

  const plan = new Map<YMD, Draft>();
  const cancelled: CancelledDay[] = [];

  // 1) 패턴
  for (const d of eachDay(from, to)) {
    const pv = resolveVersion(customer.patternVersions, d);
    const q = pv?.quantities[weekdayOf(d)] ?? 0;
    assertNonNegativeInteger(q, `pattern quantity ${d}`);
    if (q > 0) {
      const draft = newDraft(d, q, 'pattern');
      draft.pending = pv?.quantityMode === 'daily';
      plan.set(d, draft);
    }
  }

  // 2) 가게 일정 (날짜 오름차순)
  const storeDays = allStoreDays.filter((sd) => inRange(sd.date)).sort(byDate);
  for (const sd of storeDays) {
    assertYmd(sd.date);
    const cur = plan.get(sd.date);
    if (!cur) continue; // 그날 배달이 없던 고객은 영향 없음
    plan.delete(sd.date);

    if (sd.kind === 'move') {
      if (!sd.moveTo) throw new EngineError('MISSING_MOVE_TO', sd.date);
      assertYmd(sd.moveTo);
      const target = plan.get(sd.moveTo);
      if (target) {
        // 대체일에 이미 배달이 있으면 수량 합산 + 검토 표시 (Open Question Q2 기본값)
        target.quantity += cur.quantity;
        // 합쳐진 쪽 중 하나라도 수량을 안 적었으면 그날은 적어야 한다
        target.pending = target.pending || cur.pending;
        target.movedFrom.push(sd.date);
        addFlag(target, 'MERGED');
        addNotes(target, sd.publicNote, sd.internalMemo);
      } else {
        const moved = newDraft(sd.moveTo, cur.quantity, 'moved');
        moved.pending = cur.pending;
        moved.movedFrom.push(sd.date);
        addNotes(moved, sd.publicNote, sd.internalMemo);
        plan.set(sd.moveTo, moved);
      }
    } else {
      cancelled.push({
        date: sd.date,
        reason: 'store_closed',
        quantity: cur.quantity,
        ...(sd.publicNote ? { publicNote: sd.publicNote } : {}),
      });
    }
  }

  // 3) 고객 날짜 예외 (설정 의미)
  const closedDates = new Set(allStoreDays.filter((s) => s.kind === 'closed').map((s) => s.date));
  const overrides = input.overrides.filter((o) => inRange(o.date)).sort(byDate);
  for (const o of overrides) {
    assertYmd(o.date);
    const cur = plan.get(o.date);

    if (o.quantity !== undefined) {
      assertNonNegativeInteger(o.quantity, `override quantity ${o.date}`);
      if (o.quantity === 0) {
        if (cur) {
          plan.delete(o.date);
          // 매일 주문받는 날에 0을 적은 것은 '그날 주문 없음'이지 취소가 아니다
          if (cur.pending) continue;
          cancelled.push({
            date: o.date,
            reason: 'customer_skip',
            quantity: cur.quantity,
            ...(o.publicNote ? { publicNote: o.publicNote } : {}),
          });
        }
        continue;
      }
      const base = cur ?? newDraft(o.date, 0, 'override_added');
      base.quantity = o.quantity;
      base.quantityOverridden = true;
      base.pending = false;
      if (closedDates.has(o.date)) {
        addFlag(base, 'CLOSED_BUT_OVERRIDDEN');
        // 휴무 취소 기록은 지운다: 결국 배달했으므로 영수증 각주에 "휴무"가 나가면 안 된다.
        const i = cancelled.findIndex((c) => c.date === o.date && c.reason === 'store_closed');
        if (i >= 0) cancelled.splice(i, 1);
      }
      plan.set(o.date, base);
    }

    const target = plan.get(o.date);
    if (!target) continue; // 배달 없는 날의 단가·메모 예외는 의미 없음
    if (o.unitPrice !== undefined) {
      assertNonNegativeInteger(o.unitPrice, `override unitPrice ${o.date}`);
      target.unitPriceOverride = o.unitPrice;
    }
    addNotes(target, o.publicNote, o.internalMemo);
  }

  // 4) 단가 부여 + 대상 월만 남김
  const inMonth = [...plan.values()].filter((x) => monthOf(x.date) === month).sort(byDate);
  // 안 적은 날은 배달일이 아니다(0으로 계산). 따로 알려 준다
  const unconfirmed: UnconfirmedDay[] = inMonth
    .filter((x) => x.pending)
    .map((x) => ({ date: x.date, usualQuantity: x.quantity, movedFrom: x.movedFrom }));
  const days: DeliveryDay[] = inMonth
    .filter((x) => !x.pending)
    .sort(byDate)
    .map((x) => ({
      date: x.date,
      quantity: x.quantity,
      unitPrice: x.unitPriceOverride ?? unitPriceAt(customer, store, x.date),
      source: x.source,
      movedFrom: x.movedFrom,
      flags: x.flags,
      notes: x.notes,
      internalNotes: x.internalNotes,
      quantityOverridden: x.quantityOverridden,
      priceOverridden: x.unitPriceOverride !== null,
    }));

  const warnings: CalendarWarning[] = days.flatMap((d) =>
    d.flags.map((code) => ({ code, date: d.date })),
  );

  return {
    month,
    days,
    cancelled: cancelled.filter((c) => monthOf(c.date) === month).sort(byDate),
    warnings,
    unconfirmed,
  };
}
