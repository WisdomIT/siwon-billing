import { customerRules, storeRules, type DbState, type PricePlanRow } from '@siwon/commands';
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
