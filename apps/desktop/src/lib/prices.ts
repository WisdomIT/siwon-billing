import { customerRules, storeRules, type DbState } from '@siwon/commands';
import { unitPriceAt, type YMD } from '@siwon/engine';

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
