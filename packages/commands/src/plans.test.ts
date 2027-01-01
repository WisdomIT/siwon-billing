import m0005 from '../../../apps/desktop/src-tauri/migrations/0005_plan_composition.sql?raw';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANS, defaultPlanRows } from './defaultPlans';
import { redoTarget, undoTarget } from './history';
import { formatBizNo, formatPhone } from './phone';
import { Session } from './test-session';

/** 기준 가격 2개 + 박씨네(화·목, 가정 주2회) */
function planSession() {
  const s = new Session();
  s.run([
    { type: 'plan.create', name: '가정 주3회', unitPrice: 4000, effectiveFrom: '2000-01-01' },
    { type: 'plan.create', name: '가정 주2회', unitPrice: 4500, effectiveFrom: '2000-01-01' },
  ]);
  s.run([
    {
      type: 'customer.create',
      customerType: 'household',
      name: '박씨네',
      initialPattern: { effectiveFrom: '2026-12-01', quantities: { tue: 1, thu: 1 } },
      initialPrice: { mode: 'plan', planId: 2 },
    },
  ]);
  return s;
}

describe('기준 가격 명령', () => {
  it('기준 가격을 고른 고객: TC37 4,500×10 = 45,000 (가게 기본 단가 없이도 계산)', () => {
    const s = planSession();
    expect(s.state.store_price_versions).toEqual([]);
    expect(s.month(1).draft.total).toBe(45_000);
  });

  it('기준 가격 단가 변경: TC38 라인 2개 48,000', () => {
    const s = planSession();
    s.run([{ type: 'plan.addVersion', planId: 2, effectiveFrom: '2026-12-15', unitPrice: 5000 }]);
    expect(s.month(1).lines.map((l) => [l.unitPrice, l.quantity])).toEqual([
      [4500, 4],
      [5000, 6],
    ]);
    expect(s.month(1).draft.total).toBe(48_000);
  });

  it('요일과 기준 가격을 같은 날부터 함께 바꾸기 (한 번에 적용, 한 번에 되돌리기)', () => {
    const s = planSession();
    s.run([
      {
        type: 'pattern.addVersion',
        customerId: 1,
        effectiveFrom: '2026-12-14',
        quantities: { mon: 1, wed: 1, fri: 1 },
      },
      {
        type: 'price.addCustomerVersion',
        customerId: 1,
        effectiveFrom: '2026-12-14',
        mode: 'plan',
        planId: 1,
      },
    ]);
    // 1,3,8,10 ×4,500 = 18,000 / 14,16,18,21,23,25,28,30 ×4,000 = 32,000
    expect(s.month(1).draft.total).toBe(50_000);
    s.undo();
    expect(s.month(1).draft.total).toBe(45_000);
  });

  it('이름이 같은 기준 가격은 만들 수 없고, 보관한 기준 가격은 고를 수 없다', () => {
    const s = planSession();
    expect(() =>
      s.prepare([
        { type: 'plan.create', name: '가정 주2회', unitPrice: 1, effectiveFrom: '2000-01-01' },
      ]),
    ).toThrow(/이미 있어요/);
    s.run([{ type: 'plan.archive', id: 1 }]);
    expect(() =>
      s.prepare([
        {
          type: 'price.addCustomerVersion',
          customerId: 1,
          effectiveFrom: '2026-12-14',
          mode: 'plan',
          planId: 1,
        },
      ]),
    ).toThrow(/쓰지 않는 기준 가격/);
    // 이미 고른 고객의 계산은 그대로
    expect(s.month(1).draft.total).toBe(45_000);
    s.run([{ type: 'plan.restore', id: 1 }]);
    expect(s.state.price_plans.find((p) => p.id === 1)?.archived_at).toBeNull();
  });

  it('기준 가격 이름·순서 바꾸기, 없는 기준 가격은 거부', () => {
    const s = planSession();
    s.run([{ type: 'plan.update', id: 2, changes: { name: '가정 주 2회', sortOrder: 0 } }]);
    expect(s.state.price_plans.find((p) => p.id === 2)).toMatchObject({
      name: '가정 주 2회',
      sort_order: 0,
    });
    expect(() =>
      s.prepare([
        {
          type: 'price.addCustomerVersion',
          customerId: 1,
          effectiveFrom: '2026-12-14',
          mode: 'plan',
          planId: 9,
        },
      ]),
    ).toThrow(/기준 가격을 골라/);
  });

  it('기준 가격 단가 변경은 그 가격을 고른 고객 수만큼 미리보기에 나온다', () => {
    const s = planSession();
    const p = s.prepare([
      { type: 'plan.addVersion', planId: 1, effectiveFrom: '2026-12-15', unitPrice: 4200 },
    ]);
    expect(p.impact.items).toEqual([]); // 주3회 고객이 없음
  });
});

describe('전화번호·사업자번호 형식', () => {
  it.each([
    ['01012345678', '010-1234-5678'],
    ['010 1234 5678', '010-1234-5678'],
    ['010-1234-5678', '010-1234-5678'],
    ['0111234567', '011-123-4567'],
    ['021234567', '02-123-4567'],
    ['0212345678', '02-1234-5678'],
    ['0311234567', '031-123-4567'],
    ['03112345678', '031-1234-5678'],
    ['07012345678', '070-1234-5678'],
    ['050512345678', '0505-1234-5678'],
    ['15881234', '1588-1234'],
    ['010123', '010-123'],
    ['0101', '010-1'],
    ['', ''],
  ])('%s → %s', (input, expected) => {
    expect(formatPhone(input)).toBe(expected);
  });

  it('사업자번호', () => {
    expect(formatBizNo('1234567890')).toBe('123-45-67890');
    expect(formatBizNo('123-45-67890')).toBe('123-45-67890');
    expect(formatBizNo('1234')).toBe('123-4');
  });

  it('누가 어떻게 적든 같은 모양으로 저장된다', () => {
    const s = new Session();
    s.run([{ type: 'plan.create', name: '회사', unitPrice: 6000, effectiveFrom: '2000-01-01' }]);
    s.run([
      {
        type: 'customer.create',
        customerType: 'company',
        name: '(주)시원',
        phone: '010 1234 5678',
        bizNo: '1234567890',
        initialPattern: { effectiveFrom: '2026-12-01', quantities: { mon: 10 } },
        initialPrice: { mode: 'plan', planId: 1 },
      },
      { type: 'settings.update', key: 'store_phone', value: '0212345678' },
    ]);
    expect(s.state.customers[0]).toMatchObject({ phone: '010-1234-5678', biz_no: '123-45-67890' });
    expect(s.state.settings.find((r) => r.key === 'store_phone')?.value).toBe('02-1234-5678');
    s.run([{ type: 'customer.update', id: 1, changes: { phone: '01098765432' } }]);
    expect(s.state.customers[0]?.phone).toBe('010-9876-5432');
  });
});

describe('기준 가격의 구성 (#22)', () => {
  const soup1side4 = { kind: 'household', soupCount: 1, sideCount: 4 } as const;
  const create = (name: string, perWeek: number, unitPrice: number) =>
    ({
      type: 'plan.create',
      name,
      unitPrice,
      effectiveFrom: '2000-01-01',
      ...soup1side4,
      perWeek,
    }) as const;

  it('구성을 함께 저장한다. 구성이 없는 기준 가격도 만들 수 있다', () => {
    const s = new Session();
    s.run([
      create('국1 반찬4 · 주3회', 3, 18_000),
      { type: 'plan.create', name: '특별 구성', unitPrice: 25_000, effectiveFrom: '2000-01-01' },
    ]);
    expect(s.state.price_plans[0]).toMatchObject({
      kind: 'household',
      soup_count: 1,
      side_count: 4,
      per_week: 3,
    });
    expect(s.state.price_plans[1]).toMatchObject({
      kind: null,
      soup_count: null,
      side_count: null,
      per_week: null,
    });
  });

  it('같은 구성은 쓰는 것끼리 겹칠 수 없다. 구성이 없는 것끼리는 이름만 다르면 된다', () => {
    const s = new Session();
    s.run([create('국1 반찬4 · 주3회', 3, 18_000)]);
    expect(() => s.run([create('다른 이름', 3, 19_000)])).toThrow(/같은 구성/);
    s.run([
      { type: 'plan.create', name: '특별 1', unitPrice: 1000, effectiveFrom: '2000-01-01' },
      { type: 'plan.create', name: '특별 2', unitPrice: 2000, effectiveFrom: '2000-01-01' },
    ]);
    expect(s.state.price_plans).toHaveLength(3);
  });

  it('숫자에 제한이 없다(0 이상의 정수). 음수·소수는 거절', () => {
    const s = new Session();
    s.run([{ ...create('국3 반찬7 · 주6회', 6, 40_000), soupCount: 3, sideCount: 7 }]);
    s.run([{ ...create('국 없음', 2, 15_000), soupCount: 0 }]);
    expect(() => s.run([{ ...create('음수', 1, 1000), sideCount: -1 }])).toThrow();
    expect(() => s.run([{ ...create('소수', 1, 1000), sideCount: 4.5 }])).toThrow();
  });

  it('구성 바꾸기·비우기, 실행 취소', () => {
    const s = new Session();
    s.run([create('국1 반찬4 · 주3회', 3, 18_000), create('국1 반찬4 · 주2회', 2, 19_000)]);
    expect(() => s.run([{ type: 'plan.update', id: 2, changes: { perWeek: 3 } }])).toThrow(
      /같은 구성/,
    );
    s.run([{ type: 'plan.update', id: 2, changes: { sideCount: 5 } }]);
    expect(s.state.price_plans[1]).toMatchObject({ soup_count: 1, side_count: 5, per_week: 2 });
    s.run([
      {
        type: 'plan.update',
        id: 2,
        changes: { kind: null, soupCount: null, sideCount: null, perWeek: null },
      },
    ]);
    expect(s.state.price_plans[1]).toMatchObject({ kind: null, soup_count: null, per_week: null });
    s.undo();
    expect(s.state.price_plans[1]).toMatchObject({ kind: 'household', side_count: 5 });
  });

  it('쓰지 않는 기준 가격과는 구성이 겹쳐도 된다. 되살릴 때는 겹치면 거절', () => {
    const s = new Session();
    s.run([create('예전 주3회', 3, 18_000)]);
    s.run([{ type: 'plan.archive', id: 1 }]);
    s.run([create('국1 반찬4 · 주3회', 3, 20_000)]);
    expect(() => s.run([{ type: 'plan.restore', id: 1 }])).toThrow(/같은 구성/);
  });

  it('구성은 계산에 쓰이지 않는다: 요일 수와 달라도 고른 기준 가격의 금액 그대로', () => {
    const s = new Session();
    s.run([create('국1 반찬4 · 주3회', 3, 18_000)]);
    s.run([
      {
        type: 'customer.create',
        customerType: 'household',
        name: '박씨네',
        initialPattern: { effectiveFrom: '2026-12-01', quantities: { tue: 1, thu: 1 } },
        initialPrice: { mode: 'plan', planId: 1 },
      },
    ]);
    expect(s.month(1).draft.total).toBe(180_000); // 18,000 × 10
  });
});

describe('처음부터 들어 있는 가격표', () => {
  it('마이그레이션 0005의 SQL과 DEFAULT_PLANS가 같다', () => {
    const rows = [
      ...m0005.matchAll(/\('([^']+)',\s*(\d+), NULL, strftime\([^)]*\), (.+)\)[,;]$/gm),
    ].map((m) => ({ name: m[1], sort: Number(m[2]), composition: m[3] }));
    const prices = new Map(
      [...m0005.matchAll(/\('([^']+)', (\d+)\)/g)].map((m) => [m[1], Number(m[2])]),
    );
    expect(rows).toHaveLength(DEFAULT_PLANS.length);
    const sql = (v: number | string | null) =>
      v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v}'`;
    DEFAULT_PLANS.forEach((p, i) => {
      expect(rows[i]).toEqual({
        name: p.name,
        sort: i + 1,
        composition: [p.kind, p.soupCount, p.sideCount, p.perWeek].map(sql).join(', '),
      });
      expect(prices.get(p.name)).toBe(p.unitPrice);
    });
  });

  it('가격표 10줄 + 회사 기본 6,500원, 이름은 구성에서 만든다', () => {
    expect(DEFAULT_PLANS).toHaveLength(11);
    expect(DEFAULT_PLANS.map((p) => [p.name, p.unitPrice])).toEqual([
      ['국2 반찬4 · 주1회', 23_000],
      ['국2 반찬5 · 주1회', 27_000],
      ['국1 반찬4 · 주2회', 19_000],
      ['국1 반찬5 · 주2회', 23_000],
      ['국1 반찬4 · 주3회', 18_000],
      ['국1 반찬5 · 주3회', 22_000],
      ['국1 반찬4 · 주4회', 18_000],
      ['국1 반찬5 · 주4회', 22_000],
      ['국1 반찬4 · 주5회', 17_500],
      ['국1 반찬5 · 주5회', 21_500],
      ['회사 기본', 6_500],
    ]);
    const rows = defaultPlanRows('2027-01-01T00:00:00Z');
    expect(rows.price_plans.map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(rows.price_plan_versions.every((v) => v.effective_from === '2000-01-01')).toBe(true);
  });
});

describe('실행 취소 하한 (마이그레이션 0005가 행을 지운 뒤)', () => {
  it('하한까지의 작업은 되돌리지도 다시 하지도 않는다. 그 뒤 작업은 그대로', () => {
    const s = planSession();
    const last = Math.max(...s.state.command_log.map((r) => r.seq));
    const withFloor = {
      ...s.state,
      meta: [...s.state.meta, { key: 'undo_floor_seq', value: String(last) }],
    };
    expect(undoTarget(s.state)).not.toBeNull();
    expect(undoTarget(withFloor)).toBeNull();
    expect(redoTarget(withFloor)).toBeNull();
    const lower = {
      ...s.state,
      meta: [...s.state.meta, { key: 'undo_floor_seq', value: String(last - 1) }],
    };
    expect(undoTarget(lower)?.[0]?.seq).toBe(last);
  });
});
