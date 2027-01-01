import {
  customerRules,
  storeRules,
  type CustomerType,
  type DbState,
  type PricePlanRow,
} from '@siwon/commands';
import { resolveVersion, unitPriceAt, type YMD } from '@siwon/engine';
import { won } from './format';

/** 그날 단가 (고객을 주면 고객 단가 우선). 정해지지 않았으면 null */
export function priceOn(state: DbState, date: YMD, customerId?: number): number | null {
  const rules =
    customerId === undefined
      ? { patternVersions: [], priceVersions: [] }
      : customerRules(state, customerId);
  try {
    return unitPriceAt(rules, storeRules(state), date);
  } catch {
    return null;
  }
}

/** 기준 가격의 그날 단가 */
export function planPriceOn(state: DbState, planId: number, date: YMD): number | null {
  return resolveVersion(storeRules(state).plans?.[planId] ?? [], date)?.unitPrice ?? null;
}

/** 쓰는 중인 기준 가격 (순서대로) */
export function activePlans(state: DbState): PricePlanRow[] {
  return state.price_plans
    .filter((p) => !p.archived_at)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
}

export type PriceKind = 'plan' | 'fixed' | 'inherit' | 'none';

/** 고객의 그날 가격 설명: "가정 주3회 · 4,000원" / "이 고객만 4,500원" / "가게 기본 4,000원" */
export function customerPriceLabel(
  state: DbState,
  customerId: number,
  date: YMD,
): { kind: PriceKind; label: string; planId: number | null } {
  const v = resolveVersion(customerRules(state, customerId).priceVersions, date);
  const price = priceOn(state, date, customerId);
  const p = price === null ? '가격 없음' : won(price);
  if (v?.mode === 'plan') {
    const plan = state.price_plans.find((x) => x.id === v.planId);
    return { kind: 'plan', label: `${plan?.name ?? '기준 가격'} · ${p}`, planId: v.planId };
  }
  if (v?.mode === 'fixed') return { kind: 'fixed', label: `이 고객만 ${p}`, planId: null };
  if (price === null) return { kind: 'none', label: '가격 정해지지 않음', planId: null };
  return { kind: 'inherit', label: `가게 기본 ${p}`, planId: null };
}

/** 구성(국·반찬·주 횟수)이 모두 있는 가정용 기준 가격인지 */
export function isComposed(
  p: PricePlanRow,
): p is PricePlanRow & { soup_count: number; side_count: number; per_week: number } {
  return p.soup_count !== null && p.side_count !== null && p.per_week !== null;
}

/** 이 고객 종류가 고를 수 있는 기준 가격 (구분이 없는 것은 누구나) */
export function plansFor(state: DbState, type: CustomerType | undefined): PricePlanRow[] {
  return activePlans(state).filter((p) => !type || p.kind === null || p.kind === type);
}

/**
 * 요일 수(주 횟수)에 맞는 기준 가격을 골라 준다.
 * - 지금 고른 것이 구성이 있는 가격이면 같은 국·반찬의 그 횟수 가격으로 (없으면 그대로 둔다)
 * - 아직 고르지 않았거나 고객 종류와 맞지 않으면 그 종류의 첫 번째 가격
 * - 직접 정한 가격·가게 기본 단가는 건드리지 않는다
 */
export function planForCount(
  state: DbState,
  type: CustomerType,
  perWeek: number,
  currentPlanId: number | null,
): number | null {
  const plans = plansFor(state, type);
  const current = plans.find((p) => p.id === currentPlanId);
  if (current) {
    if (!isComposed(current) || current.per_week === perWeek) return current.id;
    const same = plans.find(
      (p) =>
        p.kind === current.kind &&
        p.soup_count === current.soup_count &&
        p.side_count === current.side_count &&
        p.per_week === perWeek,
    );
    return (same ?? current).id;
  }
  const own = plans.filter((p) => p.kind === type);
  return (
    (own.find((p) => p.per_week === perWeek) ?? own.find((p) => p.per_week === null))?.id ?? null
  );
}
