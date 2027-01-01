/** 단가 고르기: 기준 가격 중 하나 / 이 고객만 따로 (가게 기본 단가가 있으면 그것도) */
import type { CustomerPriceInput, CustomerType, DbState } from '@siwon/commands';
import type { YMD } from '@siwon/engine';
import { useState } from 'react';
import { isComposed, planPriceOn, plansFor, priceOn } from '../lib/prices';
import { won } from '../lib/format';

export type PriceChoice =
  { kind: 'plan'; planId: number } | { kind: 'fixed'; price: string } | { kind: 'inherit' };

export function choiceToInput(c: PriceChoice | null): CustomerPriceInput | null {
  if (!c) return null;
  if (c.kind === 'plan') return { mode: 'plan', planId: c.planId };
  if (c.kind === 'fixed')
    return c.price.trim() === '' ? null : { mode: 'fixed', unitPrice: Number(c.price) };
  return { mode: 'inherit' };
}

export function choiceLabel(state: DbState, c: PriceChoice): string {
  if (c.kind === 'plan')
    return state.price_plans.find((p) => p.id === c.planId)?.name ?? '기준 가격';
  if (c.kind === 'fixed') return `이 고객만 ${won(Number(c.price))}`;
  return '가게 기본 단가';
}

interface Props {
  state: DbState;
  /** 가격을 보여 줄 날짜 (시작일) */
  date: YMD;
  value: PriceChoice | null;
  onChange: (c: PriceChoice) => void;
  name: string;
  /** 고객 종류: 그 종류의 기준 가격만 보여 준다 */
  customerType?: CustomerType;
  /** 주 횟수(요일 수): 구성이 있는 가격은 이 횟수의 것만 먼저 보여 준다 */
  perWeek?: number;
}

export function PricePicker({ state, date, value, onChange, name, customerType, perWeek }: Props) {
  const [showAll, setShowAll] = useState(false);
  const all = plansFor(state, customerType);
  const selectedId = value?.kind === 'plan' ? value.planId : null;
  const fits = (p: (typeof all)[number]) =>
    perWeek === undefined || perWeek <= 0 || !isComposed(p) || p.per_week === perWeek;
  const plans = showAll ? all : all.filter((p) => fits(p) || p.id === selectedId);
  const hidden = all.length - plans.length;
  const noneForCount =
    perWeek !== undefined &&
    perWeek > 0 &&
    all.some(isComposed) &&
    !all.some((p) => isComposed(p) && p.per_week === perWeek);
  const store = state.store_price_versions.length ? priceOn(state, date) : null;
  return (
    <fieldset className="choices">
      {plans.map((p) => {
        const price = planPriceOn(state, p.id, date);
        return (
          <label key={p.id} className="choice">
            <input
              type="radio"
              name={name}
              checked={value?.kind === 'plan' && value.planId === p.id}
              onChange={() => onChange({ kind: 'plan', planId: p.id })}
            />
            <strong>{p.name}</strong>
            <span className="muted">{price === null ? '이날 가격 없음' : `1회 ${won(price)}`}</span>
          </label>
        );
      })}
      {noneForCount && (
        <p className="muted small">
          주 {perWeek}회에 맞는 기준 가격이 없어요. 설정 &gt; 기준 가격에서 만들 수 있어요.
        </p>
      )}
      {(hidden > 0 || showAll) && all.some((p) => !fits(p)) && (
        <button type="button" className="link small" onClick={() => setShowAll((v) => !v)}>
          {showAll ? `주 ${perWeek}회 가격만 보기` : `다른 횟수의 가격 ${hidden}개 보기`}
        </button>
      )}
      {store !== null && (
        <label className="choice">
          <input
            type="radio"
            name={name}
            checked={value?.kind === 'inherit'}
            onChange={() => onChange({ kind: 'inherit' })}
          />
          가게 기본 단가 <span className="muted">1회 {won(store)}</span>
        </label>
      )}
      <label className="choice">
        <input
          type="radio"
          name={name}
          checked={value?.kind === 'fixed'}
          onChange={() =>
            onChange({ kind: 'fixed', price: value?.kind === 'fixed' ? value.price : '' })
          }
        />
        이 고객만 따로
        {value?.kind === 'fixed' && (
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={value.price}
            placeholder="1회 가격(원)"
            aria-label="이 고객만 따로 정한 1회 가격"
            onChange={(e) => onChange({ kind: 'fixed', price: e.target.value })}
          />
        )}
      </label>
      {all.length === 0 && (
        <p className="muted small">
          설정 &gt; 기준 가격에서 가격을 먼저 만들어 두면 선택만 하면 돼요.
        </p>
      )}
    </fieldset>
  );
}
