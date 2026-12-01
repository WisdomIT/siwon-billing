import { describe, expect, it } from 'vitest';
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
