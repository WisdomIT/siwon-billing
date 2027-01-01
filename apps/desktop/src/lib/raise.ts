/**
 * 가격 한꺼번에 올리기 (#24, HISTORY D73).
 * 새 명령 종류는 없다. 기존 명령(plan.addVersion · price.addStoreVersion · price.addCustomerVersion)을
 * 한 묶음으로 만들어, 실행 취소 한 번으로 전부 되돌린다.
 * 가격을 덮어쓰지 않고 시작일 버전만 추가하므로 시작일 이전 배달과 발행한 영수증은 그대로다.
 */
import { customerRules, type Command, type DbState } from '@siwon/commands';
import { resolveVersion, type YMD } from '@siwon/engine';
import { activePlans, planPriceOn, priceOn } from './prices';

export type RoundUnit = 100 | 500 | 1000;

export type RaiseRule =
  | { kind: 'amount'; amount: number }
  /** bp = 1/100 % (5% = 500). unit 단위로 올림 또는 반올림 */
  | { kind: 'percent'; bp: number; unit: RoundUnit; rounding: 'ceil' | 'round' };

/** "5", "5.5", "12.25" → 500, 550, 1225 (소수 둘째 자리까지). 잘못된 값은 null */
export function parsePercent(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** 올린 가격. 정수만 쓴다: 가격 × (10000 + bp) ÷ 10000 을 정리 단위로 바로 정리 */
export function raisedPrice(price: number, rule: RaiseRule): number {
  if (rule.kind === 'amount') return price + rule.amount;
  const scaled = price * (10000 + rule.bp); // 1/10000원 단위
  const step = 10000 * rule.unit;
  const units =
    rule.rounding === 'ceil'
      ? Math.floor((scaled + step - 1) / step)
      : Math.floor((scaled * 2 + step) / (step * 2));
  return units * rule.unit;
}

export type RaiseTarget =
  { type: 'plan'; planId: number } | { type: 'store' } | { type: 'customer'; customerId: number };

export interface RaiseRow {
  key: string;
  target: RaiseTarget;
  label: string;
  /** 시작일에 적용되고 있을 가격 */
  current: number;
  /** 규칙대로 올린 가격 (줄마다 고치기 전) */
  suggested: number;
  /** 시작일이나 그 뒤에 이미 잡혀 있는 가격 변경 날짜. 시작일 것은 이번 것이 대신하고, 그 뒤 것은 그날부터 다시 그 가격이 된다 */
  scheduled: YMD[];
}

export const rowKey = (t: RaiseTarget): string =>
  t.type === 'plan'
    ? `plan:${t.planId}`
    : t.type === 'store'
      ? 'store'
      : `customer:${t.customerId}`;

/** 올릴 수 있는 줄 전부: 쓰는 기준 가격 · 가게 기본 단가 · 가격을 따로 정한 고객 */
export function raiseRows(state: DbState, from: YMD, rule: RaiseRule): RaiseRow[] {
  const rows: RaiseRow[] = [];
  const later = (dates: readonly YMD[]) => dates.filter((d) => d >= from).sort();
  for (const p of activePlans(state)) {
    const current = planPriceOn(state, p.id, from);
    if (current === null) continue;
    const target: RaiseTarget = { type: 'plan', planId: p.id };
    rows.push({
      key: rowKey(target),
      target,
      label: p.name,
      current,
      suggested: raisedPrice(current, rule),
      scheduled: later(
        state.price_plan_versions.filter((v) => v.plan_id === p.id).map((v) => v.effective_from),
      ),
    });
  }
  if (state.store_price_versions.length > 0) {
    const current = priceOn(state, from);
    if (current !== null) {
      rows.push({
        key: 'store',
        target: { type: 'store' },
        label: '가게 기본 단가',
        current,
        suggested: raisedPrice(current, rule),
        scheduled: later(state.store_price_versions.map((v) => v.effective_from)),
      });
    }
  }
  for (const c of state.customers) {
    if (c.archived_at) continue;
    const v = resolveVersion(customerRules(state, c.id).priceVersions, from);
    if (v?.mode !== 'fixed') continue;
    const target: RaiseTarget = { type: 'customer', customerId: c.id };
    rows.push({
      key: rowKey(target),
      target,
      label: c.name,
      current: v.unitPrice,
      suggested: raisedPrice(v.unitPrice, rule),
      scheduled: later(
        state.customer_price_versions
          .filter((r) => r.customer_id === c.id)
          .map((r) => r.effective_from),
      ),
    });
  }
  return rows;
}

/** 고른 줄 → 명령 묶음. 가격이 그대로인 줄은 명령을 만들지 않는다 */
export function raiseCommands(
  rows: readonly RaiseRow[],
  selected: ReadonlySet<string>,
  /** 줄마다 고친 새 가격 (없으면 suggested) */
  edited: Readonly<Record<string, number>>,
  from: YMD,
): Command[] {
  const out: Command[] = [];
  for (const r of rows) {
    if (!selected.has(r.key)) continue;
    const unitPrice = edited[r.key] ?? r.suggested;
    if (unitPrice === r.current) continue;
    const t = r.target;
    if (t.type === 'plan') {
      out.push({ type: 'plan.addVersion', planId: t.planId, effectiveFrom: from, unitPrice });
    } else if (t.type === 'store') {
      out.push({ type: 'price.addStoreVersion', effectiveFrom: from, unitPrice });
    } else {
      out.push({
        type: 'price.addCustomerVersion',
        customerId: t.customerId,
        effectiveFrom: from,
        mode: 'fixed',
        unitPrice,
      });
    }
  }
  return out;
}

/** 시작일에 이 줄들의 가격을 따르는 고객 수 (쓰는 고객만) */
export function affectedCustomers(
  state: DbState,
  selected: ReadonlySet<string>,
  from: YMD,
): number {
  return state.customers.filter((c) => {
    if (c.archived_at) return false;
    const v = resolveVersion(customerRules(state, c.id).priceVersions, from);
    if (v?.mode === 'plan') return selected.has(rowKey({ type: 'plan', planId: v.planId }));
    if (v?.mode === 'fixed') return selected.has(rowKey({ type: 'customer', customerId: c.id }));
    return selected.has('store') && state.store_price_versions.length > 0;
  }).length;
}
