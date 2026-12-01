import { EngineError } from './errors';
import type { CustomerRules, StoreRules, Versioned, YMD } from './types';

/**
 * 날짜 d에 유효한 버전: effectiveFrom ≤ d 인 것 중 effectiveFrom이 가장 큰 것.
 * 같은 effectiveFrom이면 createdSeq가 큰 것. 첫 버전 이전이면 null. (BILLING_LOGIC §3)
 */
export function resolveVersion<T extends Versioned>(versions: readonly T[], d: YMD): T | null {
  let best: T | null = null;
  for (const v of versions) {
    if (v.effectiveFrom > d) continue;
    if (
      best === null ||
      v.effectiveFrom > best.effectiveFrom ||
      (v.effectiveFrom === best.effectiveFrom && v.createdSeq > best.createdSeq)
    ) {
      best = v;
    }
  }
  return best;
}

/**
 * 실제 배달 날짜 기준 단가 (BILLING_LOGIC §4)
 * 고객 fixed → 그 값, plan → 그날의 기준 가격, inherit/없음 → 가게 기본 단가
 */
export function unitPriceAt(customer: CustomerRules, store: StoreRules, d: YMD): number {
  const cv = resolveVersion(customer.priceVersions, d);
  if (cv && cv.mode === 'fixed') return cv.unitPrice;
  if (cv && cv.mode === 'plan') {
    const pv = resolveVersion(store.plans?.[cv.planId] ?? [], d);
    if (!pv) throw new EngineError('NO_PLAN_PRICE', `plan ${cv.planId} @ ${d}`);
    return pv.unitPrice;
  }
  const sv = resolveVersion(store.priceVersions, d);
  if (!sv) throw new EngineError('NO_STORE_PRICE', d);
  return sv.unitPrice;
}
