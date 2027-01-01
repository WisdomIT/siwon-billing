import { DEFAULT_PLANS } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import { sidePriceOf, similarPlans, suggestPlanPrice, type PricedPlan } from './planSuggest';

/** 사장님 가격표 (가정 10줄) */
const TABLE: PricedPlan[] = DEFAULT_PLANS.filter((p) => p.kind === 'household').map((p) => ({
  name: p.name,
  kind: p.kind,
  soupCount: p.soupCount as number,
  sideCount: p.sideCount as number,
  perWeek: p.perWeek as number,
  unitPrice: p.unitPrice,
}));
const hh = (soupCount: number, sideCount: number, perWeek: number) =>
  ({ kind: 'household', soupCount, sideCount, perWeek }) as const;
const plan = (soup: number, side: number, week: number, unitPrice: number): PricedPlan => ({
  name: `국${soup} 반찬${side} · 주${week}회`,
  ...hh(soup, side, week),
  unitPrice,
});

describe('새 기준 가격의 가격 제안 (#23)', () => {
  it('반찬 1개 값은 가격표에서 읽는다: 모든 줄에서 4,000원', () => {
    expect(sidePriceOf(TABLE, 9999)).toEqual({ price: 4000, fromTable: true });
  });

  it('반찬 추가: 국1 반찬6 주3회 = 국1 반찬5 주3회 22,000 + 4,000 = 26,000', () => {
    const s = suggestPlanPrice(TABLE, hh(1, 6, 3), 4000);
    expect(s).toMatchObject({ price: 26_000, sideDiff: 1, sidePrice: 4000 });
    expect(s?.base.name).toBe('국1 반찬5 · 주3회');
  });

  it('반찬 빼기: 국1 반찬3 주3회 = 국1 반찬4 주3회 18,000 − 4,000 = 14,000', () => {
    const s = suggestPlanPrice(TABLE, hh(1, 3, 3), 4000);
    expect(s).toMatchObject({ price: 14_000, sideDiff: -1 });
    expect(s?.base.name).toBe('국1 반찬4 · 주3회');
  });

  it('반찬이 두 개 이상 차이 나도 가장 가까운 줄에서 계산한다', () => {
    expect(suggestPlanPrice(TABLE, hh(1, 7, 5), 4000)?.price).toBe(29_500); // 21,500 + 2×4,000
    expect(suggestPlanPrice(TABLE, hh(2, 2, 1), 4000)?.price).toBe(15_000); // 23,000 − 2×4,000
  });

  it('같은 국 수·주 횟수의 줄이 없으면 제안하지 않는다 (국·횟수에는 기준이 없다)', () => {
    expect(suggestPlanPrice(TABLE, hh(2, 4, 3), 4000)).toBeNull(); // 국2는 주1회만 있다
    expect(suggestPlanPrice(TABLE, hh(1, 4, 6), 4000)).toBeNull(); // 주6회는 없다
    expect(suggestPlanPrice(TABLE, hh(3, 4, 1), 4000)).toBeNull();
  });

  it('구성이 비어 있거나, 같은 구성이 이미 있거나, 구분이 다르면 제안하지 않는다', () => {
    expect(suggestPlanPrice(TABLE, { ...hh(1, 6, 3), perWeek: null }, 4000)).toBeNull();
    expect(suggestPlanPrice(TABLE, hh(1, 4, 3), 4000)).toBeNull();
    expect(suggestPlanPrice(TABLE, { ...hh(1, 6, 3), kind: 'company' }, 4000)).toBeNull();
  });

  it('가격표에 반찬 수만 다른 쌍이 없으면 설정값을 쓴다', () => {
    const one = [plan(1, 4, 3, 18_000)];
    expect(sidePriceOf(one, 4000)).toEqual({ price: 4000, fromTable: false });
    expect(suggestPlanPrice(one, hh(1, 5, 3), 4000)).toMatchObject({
      price: 22_000,
      sidePriceFromTable: false,
    });
    expect(suggestPlanPrice(one, hh(1, 5, 3), 5000)?.price).toBe(23_000);
  });

  it('차이가 줄마다 다르면 가장 흔한 값, 같은 횟수로 갈리면 설정값과 같은 것 → 없으면 작은 것', () => {
    const mixed = [
      plan(1, 4, 2, 19_000),
      plan(1, 5, 2, 23_000), // 4,000
      plan(1, 4, 3, 18_000),
      plan(1, 5, 3, 22_000), // 4,000
      plan(1, 4, 5, 17_500),
      plan(1, 5, 5, 22_500), // 5,000
    ];
    expect(sidePriceOf(mixed, 9999).price).toBe(4000);
    const tie = mixed.slice(2);
    expect(sidePriceOf(tie, 5000).price).toBe(5000);
    expect(sidePriceOf(tie, 9999).price).toBe(4000);
  });

  it('반찬이 많은데 더 싸거나 차이가 나누어떨어지지 않는 쌍은 세지 않는다', () => {
    const odd = [
      plan(1, 4, 3, 18_000),
      plan(1, 5, 3, 17_000),
      plan(1, 4, 2, 10_000),
      plan(1, 6, 2, 15_001),
    ];
    expect(sidePriceOf(odd, 4000)).toEqual({ price: 4000, fromTable: false });
  });

  it('0원 아래로 내려가면 제안하지 않는다', () => {
    expect(suggestPlanPrice([plan(1, 4, 3, 6000)], hh(1, 2, 3), 4000)).toBeNull();
    expect(suggestPlanPrice([plan(1, 4, 3, 8000)], hh(1, 2, 3), 4000)?.price).toBe(0);
  });

  it('제안이 없을 때 참고할 줄: 같은 국·반찬의 다른 횟수, 가까운 횟수부터 3개', () => {
    expect(similarPlans(TABLE, hh(1, 4, 6)).map((p) => p.perWeek)).toEqual([5, 4, 3]);
    expect(similarPlans(TABLE, hh(2, 4, 3)).map((p) => p.name)).toEqual(['국2 반찬4 · 주1회']);
    expect(similarPlans(TABLE, hh(3, 4, 1))).toEqual([]);
  });
});
