// docs/TEST_CASES.md "공통 전제"
import { buildCalendar } from './calendar';
import { buildChargeLines } from './charge';
import type {
  CalendarResult,
  CustomerPriceVersion,
  CustomerRules,
  DayOverride,
  PatternVersion,
  QuantityMode,
  StorePriceVersion,
  StoreDay,
  StoreDayException,
  StoreRules,
} from './types';

let seq = 1000;
const nextSeq = () => ++seq;

export const pattern = (
  effectiveFrom: string,
  quantities: PatternVersion['quantities'],
  createdSeq = nextSeq(),
  quantityMode?: QuantityMode,
): PatternVersion => ({
  effectiveFrom,
  quantities,
  createdSeq,
  ...(quantityMode && { quantityMode }),
});

export const storePrice = (
  effectiveFrom: string,
  unitPrice: number,
  createdSeq = nextSeq(),
): StorePriceVersion => ({ effectiveFrom, unitPrice, createdSeq });

export const fixedPrice = (
  effectiveFrom: string,
  unitPrice: number,
  createdSeq = nextSeq(),
): CustomerPriceVersion => ({ effectiveFrom, mode: 'fixed', unitPrice, createdSeq });

/** 가게 기본 단가: 4,000원 (from 2026-01-01) */
export const STORE: StoreRules = { priceVersions: [storePrice('2026-01-01', 4000, 1)] };

/**
 * 김씨네(가정): 월1·수1·금1 from 2026-03-01, 단가 inherit.
 * "단가 inherit" = 고객 단가 버전 없음 (BILLING_LOGIC §4). 명시적 inherit 버전을 2026-03-01에 두면
 * TC12의 fixed(2026-01-01부터)를 덮어써서 시나리오가 달라진다.
 */
export const KIM: CustomerRules = {
  patternVersions: [pattern('2026-03-01', { mon: 1, wed: 1, fri: 1 }, 2)],
  priceVersions: [],
};

/** 박씨네(가정): 화1·목1 from 2026-03-01, 단가 inherit */
export const PARK: CustomerRules = {
  patternVersions: [pattern('2026-03-01', { tue: 1, thu: 1 }, 4)],
  priceVersions: [],
};

/** A회사(인분): 월30·수30·금20 from 2026-11-01, 단가 fixed 6,000 from 2026-11-01 */
export const ACOMPANY: CustomerRules = {
  patternVersions: [pattern('2026-11-01', { mon: 30, wed: 30, fri: 20 }, 5)],
  priceVersions: [fixedPrice('2026-11-01', 6000, 6)],
};

/** B회사(인분, 매일 주문받음): 월~금 보통 30 from 2026-12-01, 단가 fixed 6,500 */
export const BCOMPANY: CustomerRules = {
  patternVersions: [
    pattern('2026-12-01', { mon: 30, tue: 30, wed: 30, thu: 30, fri: 30 }, 7, 'daily'),
  ],
  priceVersions: [fixedPrice('2026-12-01', 6500, 8)],
};

export function withRules(
  base: CustomerRules,
  extra: { patterns?: PatternVersion[]; prices?: CustomerPriceVersion[] },
): CustomerRules {
  return {
    patternVersions: [...base.patternVersions, ...(extra.patterns ?? [])],
    priceVersions: [...base.priceVersions, ...(extra.prices ?? [])],
  };
}

export function calendar(
  customer: CustomerRules,
  opts: {
    month?: string;
    store?: StoreRules;
    storeDays?: StoreDay[];
    overrides?: DayOverride[];
    storeDayExceptions?: StoreDayException[];
  } = {},
): CalendarResult {
  return buildCalendar({
    month: opts.month ?? '2026-12',
    customer,
    store: opts.store ?? STORE,
    storeDays: opts.storeDays ?? [],
    overrides: opts.overrides ?? [],
    storeDayExceptions: opts.storeDayExceptions ?? [],
  });
}

/** 배달일을 '일' 숫자로 */
export const dayNums = (r: CalendarResult) => r.days.map((d) => Number(d.date.slice(8)));
/** 안 적은 날을 '일' 숫자로 */
export const unconfirmedNums = (r: CalendarResult) =>
  r.unconfirmed.map((d) => Number(d.date.slice(8)));
export const totalQty = (r: CalendarResult) => r.days.reduce((s, d) => s + d.quantity, 0);
/** [단가, 수량, 금액] 목록 */
export const lineTuples = (r: CalendarResult) =>
  buildChargeLines(r.days).map((l) => [l.unitPrice, l.quantity, l.amount]);
export const subtotal = (r: CalendarResult) =>
  buildChargeLines(r.days).reduce((s, l) => s + l.amount, 0);
export const day = (r: CalendarResult, d: number) =>
  r.days.find((x) => x.date === `2026-12-${String(d).padStart(2, '0')}`);
