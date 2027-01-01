/**
 * 월 표 칸 하나의 표시 정보. 수량·단가는 엔진 결과(computeMonth)를 그대로 쓰고,
 * 여기서는 "왜 규칙과 다른지"를 설명하는 문장과 색 구분만 만든다.
 */
import {
  computeMonth,
  customerRules,
  type CustomerRow,
  type DbState,
  type MonthResult,
} from '@siwon/commands';
import { dates, resolveVersion, type YM, type YMD } from '@siwon/engine';
import { dailySlots } from './daily';
import { shortDay, won } from './format';

export interface CellView {
  date: YMD;
  /** 실제 배달 수량 (0 = 배달 없음) */
  quantity: number;
  unitPrice: number | null;
  /** 요일 규칙의 수량 */
  patternQuantity: number;
  /** 이날만 바꾸기가 있음 → 노란 배경 */
  overridden: boolean;
  /** 가게 쉬는 날이라 빠짐 → 회색 빗금 */
  closed: boolean;
  /** 다른 날에서 옮겨 옴 → 파란 테두리 */
  movedIn: boolean;
  /** 이 날 배달을 다른 날로 옮김 */
  movedOut: YMD | null;
  /** 합산·휴무일 배달 → 빨간 점 */
  warning: boolean;
  /** 매일 주문받는 곳의 '인분을 적는 날' (적었든 안 적었든) */
  dailySlot: boolean;
  /** 적는 날인데 아직 안 적음. 0으로 계산된다 */
  unconfirmed: boolean;
  /** 마우스를 올리면 보이는 설명 (화면 전용, 내부 메모 포함) */
  reasons: string[];
}

/** 월 표 칸 글자. 적는 날은 0도 보여 준다(주문 없음으로 적은 것 / 아직 안 적은 것) */
export function cellText(customer: CustomerRow, cell: CellView): string {
  if (cell.dailySlot && cell.quantity === 0) return '0';
  return quantityText(customer, cell.quantity);
}

export function quantityText(customer: CustomerRow, quantity: number): string {
  if (quantity <= 0) return '';
  if (customer.type === 'household' && quantity === 1) return '●';
  return String(quantity);
}

export function unitText(customer: CustomerRow, quantity: number): string {
  return quantity === 0 ? '배달 없음' : `${quantity}${customer.unit_label}`;
}

export function patternQuantityOn(state: DbState, customerId: number, date: YMD): number {
  const v = resolveVersion(customerRules(state, customerId).patternVersions, date);
  return v?.quantities[dates.weekdayOf(date)] ?? 0;
}

/** 이날만 바꾸기를 지웠을 때의 수량 ("원래대로"인지 판단용) */
export function baseQuantityOn(state: DbState, customerId: number, date: YMD): number {
  const without: DbState = {
    ...state,
    day_overrides: state.day_overrides.filter(
      (o) => !(o.customer_id === customerId && o.date === date),
    ),
  };
  try {
    const r = computeMonth(without, customerId, dates.monthOf(date));
    return r.calendar.days.find((d) => d.date === date)?.quantity ?? 0;
  } catch {
    return 0;
  }
}

export interface MonthView {
  result: MonthResult | null;
  cells: CellView[];
  error: string | null;
}

export function monthView(
  state: DbState,
  customer: CustomerRow,
  month: YM,
  days: readonly YMD[],
): MonthView {
  let result: MonthResult | null = null;
  let error: string | null = null;
  try {
    result = computeMonth(state, customer.id, month);
  } catch {
    error = '가게 기본 단가가 없는 날이 있어 계산하지 못했어요.';
  }
  const slots = days[0] ? dailySlots(state, customer.id, month) : new Map<YMD, number>();
  const pending = new Set(result?.calendar.unconfirmed.map((u) => u.date) ?? []);
  const delivered = new Map(result?.calendar.days.map((d) => [d.date, d]) ?? []);
  const cancelled = new Map(result?.calendar.cancelled.map((c) => [c.date, c]) ?? []);
  const storeDays = new Map(state.store_days.map((s) => [s.date, s]));
  const exceptions = new Map(
    state.store_day_exceptions.filter((e) => e.customer_id === customer.id).map((e) => [e.date, e]),
  );
  const overrides = new Map(
    state.day_overrides.filter((o) => o.customer_id === customer.id).map((o) => [o.date, o]),
  );

  const cells = days.map((date): CellView => {
    const d = delivered.get(date);
    const c = cancelled.get(date);
    const o = overrides.get(date);
    const sd = storeDays.get(date);
    const p = patternQuantityOn(state, customer.id, date);
    const usual = slots.get(date);
    const dailySlot = usual !== undefined;
    const unconfirmed = pending.has(date);
    const reasons: string[] = [
      dailySlot
        ? `그날그날 인분을 적는 날 (보통 ${usual}${customer.unit_label})`
        : `규칙: ${unitText(customer, p)}`,
    ];
    if (unconfirmed) {
      reasons.push('⚠ 아직 인분을 안 적었어요. 눌러서 적어 주세요. 주문이 없었으면 0.');
    }

    // 이 집만 다르게(가게 일정 예외)가 있으면 그것이 우선
    const ex = sd ? exceptions.get(date) : undefined;
    const kind = ex ? (ex.action === 'skip' ? 'closed' : 'move') : sd?.kind;
    const target = ex ? ex.move_to : (sd?.move_to ?? null);
    if (kind === 'closed' && sd) {
      reasons.push(
        ex
          ? `가게 일정: 이 집은 안 받음${sd.public_note ? ` (${sd.public_note})` : ''}`
          : `가게 쉬는 날${sd.public_note ? ` (${sd.public_note})` : ''}`,
      );
    }
    const movedOut = kind === 'move' && target ? target : null;
    if (movedOut && p > 0) reasons.push(`${shortDay(movedOut)}로 옮김${ex ? ' (이 집만)' : ''}`);
    if (d && d.movedFrom.length) {
      reasons.push(`${d.movedFrom.map(shortDay).join(', ')} 배달을 옮겨 옴`);
    }
    if (o) {
      if (o.quantity !== null) {
        reasons.push(
          dailySlot
            ? o.quantity === 0
              ? '주문 없음으로 적음'
              : `적은 인분: ${unitText(customer, o.quantity)}`
            : o.quantity === 0
              ? '이날만 빼기'
              : `이날만 ${unitText(customer, o.quantity)}`,
        );
      }
      if (o.unit_price !== null) reasons.push(`이날만 단가 ${won(o.unit_price)}`);
      if (o.public_note) reasons.push(`영수증 문구: ${o.public_note}`);
      if (o.internal_memo) reasons.push(`메모: ${o.internal_memo}`);
    }
    if (d?.flags.includes('MERGED'))
      reasons.push('⚠ 옮겨 온 배달과 겹쳐 수량을 합쳤어요. 맞는지 확인해 주세요.');
    if (d?.flags.includes('CLOSED_BUT_OVERRIDDEN'))
      reasons.push('⚠ 가게 쉬는 날이지만 이날만 배달해요.');
    if (d) reasons.push(`실제: ${unitText(customer, d.quantity)} × ${won(d.unitPrice)}`);
    else if (c) reasons.push('실제: 배달 없음');

    return {
      date,
      quantity: d?.quantity ?? 0,
      unitPrice: d?.unitPrice ?? null,
      patternQuantity: p,
      // 적는 날에 인분만 적은 것은 '이날만 바꾼 칸'이 아니다(원래 적는 것)
      overridden:
        o !== undefined &&
        !(dailySlot && o.unit_price === null && !o.public_note && !o.internal_memo),
      closed: c?.reason === 'store_closed',
      movedIn: d?.source === 'moved',
      movedOut: movedOut && p > 0 ? movedOut : null,
      warning: (d?.flags.length ?? 0) > 0,
      dailySlot,
      unconfirmed,
      reasons,
    };
  });
  return { result, cells, error };
}
