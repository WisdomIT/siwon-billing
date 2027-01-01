/**
 * 처음부터 들어 있는 가격표 (마이그레이션 0005와 같아야 한다, HISTORY D70).
 * 실제 DB는 마이그레이션 SQL이 넣고, 브라우저 미리보기·테스트의 메모리 저장소는 이 목록으로 만든다.
 */
import type { PricePlanRow, PricePlanVersionRow } from './schema';

export type PlanKind = 'household' | 'company';

export interface PlanComposition {
  kind: PlanKind | null;
  soupCount: number | null;
  sideCount: number | null;
  perWeek: number | null;
}

/** 구성으로 만든 이름: "국1 반찬4 · 주3회" (구성이 없으면 빈 문자열) */
export function compositionName(c: Omit<PlanComposition, 'kind'>): string {
  const dish = [
    c.soupCount === null ? '' : `국${c.soupCount}`,
    c.sideCount === null ? '' : `반찬${c.sideCount}`,
  ]
    .filter(Boolean)
    .join(' ');
  const week = c.perWeek === null ? '' : `주${c.perWeek}회`;
  return [dish, week].filter(Boolean).join(' · ');
}

interface DefaultPlan extends PlanComposition {
  name: string;
  unitPrice: number;
}

const household = (
  soup: number,
  side: number,
  perWeek: number,
  unitPrice: number,
): DefaultPlan => ({
  kind: 'household',
  soupCount: soup,
  sideCount: side,
  perWeek,
  unitPrice,
  name: compositionName({ soupCount: soup, sideCount: side, perWeek }),
});

export const DEFAULT_PLANS: readonly DefaultPlan[] = [
  household(2, 4, 1, 23_000),
  household(2, 5, 1, 27_000),
  household(1, 4, 2, 19_000),
  household(1, 5, 2, 23_000),
  household(1, 4, 3, 18_000),
  household(1, 5, 3, 22_000),
  household(1, 4, 4, 18_000),
  household(1, 5, 4, 22_000),
  household(1, 4, 5, 17_500),
  household(1, 5, 5, 21_500),
  {
    name: '회사 기본',
    kind: 'company',
    soupCount: null,
    sideCount: null,
    perWeek: null,
    unitPrice: 6_500,
  },
];

/** 새 저장소에 들어 있는 기준 가격 행 (id 1부터) */
export function defaultPlanRows(now: string): {
  price_plans: PricePlanRow[];
  price_plan_versions: PricePlanVersionRow[];
} {
  return {
    price_plans: DEFAULT_PLANS.map((p, i) => ({
      id: i + 1,
      name: p.name,
      sort_order: i + 1,
      archived_at: null,
      created_at: now,
      kind: p.kind,
      soup_count: p.soupCount,
      side_count: p.sideCount,
      per_week: p.perWeek,
    })),
    price_plan_versions: DEFAULT_PLANS.map((p, i) => ({
      id: i + 1,
      plan_id: i + 1,
      effective_from: '2000-01-01',
      unit_price: p.unitPrice,
      created_seq: 0,
      created_at: now,
    })),
  };
}
