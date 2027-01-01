/**
 * 새 기준 가격의 가격 제안 (#23, HISTORY D72).
 * 규칙은 하나: 같은 구분·국 수·주 횟수에서 반찬 수만 다른 기준 가격 ± (반찬 차이 × 반찬 1개 값).
 * 국 수·주 횟수에는 정해진 기준이 없어서 그쪽으로는 계산하지 않는다.
 * 순수 함수다(DB·시계 접근 없음). 금액은 정수끼리 더하고 곱하기만 한다.
 */
import type { PlanKind } from '@siwon/commands';

/** 구성이 모두 있는 기준 가격과 그날 가격 */
export interface PricedPlan {
  name: string;
  kind: PlanKind | null;
  soupCount: number;
  sideCount: number;
  perWeek: number;
  unitPrice: number;
}

export interface PlanTarget {
  kind: PlanKind | null;
  soupCount: number | null;
  sideCount: number | null;
  perWeek: number | null;
}

export interface PlanSuggestion {
  price: number;
  /** 기준으로 삼은 기준 가격 */
  base: PricedPlan;
  /** 반찬 차이 (새 구성 − 기준). 음수면 반찬이 적다 */
  sideDiff: number;
  /** 반찬 1개 값 */
  sidePrice: number;
  /** 반찬 1개 값을 가격표에서 읽었는지(false면 설정값) */
  sidePriceFromTable: boolean;
}

const sameGroup = (
  a: PricedPlan,
  b: { kind: PlanKind | null; soupCount: number; perWeek: number },
) => a.kind === b.kind && a.soupCount === b.soupCount && a.perWeek === b.perWeek;

/**
 * 반찬 1개 값: 가격표에서 "반찬 수만 다른 쌍"의 (가격 차이 ÷ 반찬 차이) 중 가장 흔한 값.
 * 그런 쌍이 없으면 설정값. 가장 흔한 값이 여럿이면 설정값과 같은 것을, 없으면 작은 것을 쓴다.
 */
export function sidePriceOf(
  plans: readonly PricedPlan[],
  fallback: number,
): { price: number; fromTable: boolean } {
  const counts = new Map<number, number>();
  for (let i = 0; i < plans.length; i++) {
    for (let j = i + 1; j < plans.length; j++) {
      const a = plans[i] as PricedPlan;
      const b = plans[j] as PricedPlan;
      if (!sameGroup(a, b) || a.sideCount === b.sideCount) continue;
      const sides = Math.abs(a.sideCount - b.sideCount);
      const diff = (a.sideCount > b.sideCount ? 1 : -1) * (a.unitPrice - b.unitPrice);
      // 반찬이 많은 쪽이 더 비싸고, 차이가 반찬 수로 나누어떨어질 때만 센다
      if (diff <= 0 || diff % sides !== 0) continue;
      const each = diff / sides;
      counts.set(each, (counts.get(each) ?? 0) + 1);
    }
  }
  if (counts.size === 0) return { price: fallback, fromTable: false };
  const top = Math.max(...counts.values());
  const best = [...counts.entries()].filter(([, n]) => n === top).map(([v]) => v);
  return { price: best.includes(fallback) ? fallback : Math.min(...best), fromTable: true };
}

/** 가격 제안. 같은 국 수·주 횟수의 줄이 없거나 구성이 비어 있으면 null */
export function suggestPlanPrice(
  plans: readonly PricedPlan[],
  target: PlanTarget,
  fallbackSidePrice: number,
): PlanSuggestion | null {
  const { kind, soupCount, sideCount, perWeek } = target;
  if (soupCount === null || sideCount === null || perWeek === null) return null;
  const group = plans.filter((p) => sameGroup(p, { kind, soupCount, perWeek }));
  // 같은 구성이 이미 있으면 새로 만들 수 없다
  if (group.some((p) => p.sideCount === sideCount)) return null;
  // 가장 가까운 것. 거리가 같으면 반찬이 적은 쪽(더하는 쪽)
  const base = [...group].sort(
    (a, b) =>
      Math.abs(a.sideCount - sideCount) - Math.abs(b.sideCount - sideCount) ||
      a.sideCount - b.sideCount,
  )[0];
  if (!base) return null;
  const side = sidePriceOf(plans, fallbackSidePrice);
  const sideDiff = sideCount - base.sideCount;
  const price = base.unitPrice + sideDiff * side.price;
  if (price < 0) return null;
  return { price, base, sideDiff, sidePrice: side.price, sidePriceFromTable: side.fromTable };
}

/** 제안할 수 없을 때 참고로 보여 줄 줄: 같은 구분·국·반찬의 다른 횟수 (가까운 횟수부터 3개) */
export function similarPlans(plans: readonly PricedPlan[], target: PlanTarget): PricedPlan[] {
  const { kind, soupCount, sideCount, perWeek } = target;
  if (soupCount === null || sideCount === null) return [];
  return plans
    .filter(
      (p) =>
        p.kind === kind &&
        p.soupCount === soupCount &&
        p.sideCount === sideCount &&
        p.perWeek !== perWeek,
    )
    .sort(
      (a, b) =>
        (perWeek === null ? 0 : Math.abs(a.perWeek - perWeek) - Math.abs(b.perWeek - perWeek)) ||
        a.perWeek - b.perWeek,
    )
    .slice(0, 3);
}
