/**
 * DB 상태 → 엔진 입력. 화면·발행·미리보기 모두 이 함수로 계산한다(금액을 따로 계산하지 않는다).
 */
import {
  buildCalendar,
  buildChargeLines,
  buildInvoiceDraft,
  dates,
  type Adjustment,
  type CalendarResult,
  type ChargeLine,
  type CustomerPriceVersion,
  type CustomerRules,
  type DayOverride,
  type InvoiceDraft,
  type IssuedInvoiceRecord,
  type PatternVersion,
  type PaymentRecord,
  type RoundingUnit,
  type StoreDay,
  type StoreDayException,
  type StoreRules,
  type Weekday,
  type YM,
  type YMD,
} from '@siwon/engine';
import type { DbState } from './schema';
import type { SettingKey } from './types';

const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const SETTING_DEFAULTS: Record<SettingKey, string> = {
  store_name: '시원국반찬',
  store_phone: '',
  store_account: '',
  store_biz_no: '',
  same_day_cutoff: '09:00',
  rounding_unit: '0',
  auto_lock: '1',
  backup_dir: '',
  dismissed_holidays: '',
  side_price: '4000',
};

export function getSetting(state: DbState, key: SettingKey): string {
  return state.settings.find((s) => s.key === key)?.value ?? SETTING_DEFAULTS[key];
}

export function roundingUnitOf(state: DbState): RoundingUnit {
  return Number(getSetting(state, 'rounding_unit')) as RoundingUnit;
}

/** 잠금 기준일 (BILLING_LOGIC §9). 자동 잠금이면 어제까지, 끄면 잠금 없음 */
export function lockedThroughOf(state: DbState, today: YMD): YMD | null {
  return getSetting(state, 'auto_lock') === '1' ? dates.addDays(today, -1) : null;
}

export function storeRules(state: DbState): StoreRules {
  const plans: Record<number, { effectiveFrom: YMD; unitPrice: number; createdSeq: number }[]> = {};
  for (const r of state.price_plan_versions) {
    (plans[r.plan_id] ??= []).push({
      effectiveFrom: r.effective_from,
      unitPrice: r.unit_price,
      createdSeq: r.created_seq,
    });
  }
  return {
    priceVersions: state.store_price_versions.map((r) => ({
      effectiveFrom: r.effective_from,
      unitPrice: r.unit_price,
      createdSeq: r.created_seq,
    })),
    plans,
  };
}

export function customerRules(state: DbState, customerId: number): CustomerRules {
  const patternVersions: PatternVersion[] = state.pattern_versions
    .filter((r) => r.customer_id === customerId)
    .map((r) => {
      const quantities: PatternVersion['quantities'] = {};
      for (const w of WEEKDAYS) if (r[w] > 0) quantities[w] = r[w];
      return {
        effectiveFrom: r.effective_from,
        createdSeq: r.created_seq,
        quantities,
        quantityMode: r.quantity_mode,
      };
    });
  const priceVersions: CustomerPriceVersion[] = state.customer_price_versions
    .filter((r) => r.customer_id === customerId)
    .map((r): CustomerPriceVersion => {
      const base = { effectiveFrom: r.effective_from, createdSeq: r.created_seq };
      if (r.mode === 'fixed' && r.unit_price !== null) {
        return { ...base, mode: 'fixed', unitPrice: r.unit_price };
      }
      if (r.mode === 'plan' && r.plan_id !== null)
        return { ...base, mode: 'plan', planId: r.plan_id };
      return { ...base, mode: 'inherit' };
    });
  return { patternVersions, priceVersions };
}

export function storeDaysOf(state: DbState): StoreDay[] {
  return state.store_days.map((r) => ({
    date: r.date,
    kind: r.kind,
    ...(r.move_to !== null && { moveTo: r.move_to }),
    ...(r.public_note !== null && { publicNote: r.public_note }),
    ...(r.internal_memo !== null && { internalMemo: r.internal_memo }),
  }));
}

export function storeDayExceptionsOf(state: DbState, customerId: number): StoreDayException[] {
  return state.store_day_exceptions
    .filter((e) => e.customer_id === customerId)
    .map((e) => ({
      date: e.date,
      action: e.action,
      ...(e.move_to !== null && { moveTo: e.move_to }),
    }));
}

export function overridesOf(state: DbState, customerId: number): DayOverride[] {
  return state.day_overrides
    .filter((r) => r.customer_id === customerId)
    .map((r) => ({
      date: r.date,
      ...(r.quantity !== null && { quantity: r.quantity }),
      ...(r.unit_price !== null && { unitPrice: r.unit_price }),
      ...(r.public_note !== null && { publicNote: r.public_note }),
      ...(r.internal_memo !== null && { internalMemo: r.internal_memo }),
    }));
}

export function adjustmentsOf(state: DbState, customerId: number, month: YM): Adjustment[] {
  return state.adjustments
    .filter((r) => r.customer_id === customerId && r.month === month)
    .map((r) => ({
      kind: r.kind,
      value: r.value,
      publicLabel: r.public_label,
      sortOrder: r.sort_order,
      ...(r.internal_memo !== null && { internalMemo: r.internal_memo }),
    }));
}

export function invoiceRecords(state: DbState, customerId: number): IssuedInvoiceRecord[] {
  return state.invoices
    .filter((r) => r.customer_id === customerId)
    .map((r) => ({
      id: r.id,
      month: r.month,
      version: r.version,
      status: r.status,
      total: r.total,
      issuedOn: r.issued_at.slice(0, 10),
    }));
}

export function paymentRecords(state: DbState, customerId: number): PaymentRecord[] {
  return state.payments
    .filter((r) => r.customer_id === customerId)
    .map((r) => ({ paidOn: r.paid_on, amount: r.amount }));
}

/** 청구서가 발행(issued)된 달 */
export function issuedMonthsOf(state: DbState, customerId: number): YM[] {
  return state.invoices
    .filter((r) => r.customer_id === customerId && r.status === 'issued')
    .map((r) => r.month);
}

export interface MonthResult {
  calendar: CalendarResult;
  lines: ChargeLine[];
  draft: InvoiceDraft;
}

/** 고객 한 명의 한 달 계산 (달력 → 청구 라인 → 조정·끝전) */
export function computeMonth(state: DbState, customerId: number, month: YM): MonthResult {
  const calendar = buildCalendar({
    month,
    customer: customerRules(state, customerId),
    store: storeRules(state),
    storeDays: storeDaysOf(state),
    overrides: overridesOf(state, customerId),
    storeDayExceptions: storeDayExceptionsOf(state, customerId),
  });
  const lines = buildChargeLines(calendar.days);
  const draft = buildInvoiceDraft({
    lines,
    adjustments: adjustmentsOf(state, customerId, month),
    roundingUnit: roundingUnitOf(state),
  });
  return { calendar, lines, draft };
}
