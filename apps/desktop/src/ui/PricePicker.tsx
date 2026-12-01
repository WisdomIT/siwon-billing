/** 단가 고르기: 기준 가격 중 하나 / 이 고객만 따로 (가게 기본 단가가 있으면 그것도) */
import type { CustomerPriceInput, DbState } from '@siwon/commands';
import type { YMD } from '@siwon/engine';
import { activePlans, planPriceOn, priceOn } from '../lib/prices';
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
}

export function PricePicker({ state, date, value, onChange, name }: Props) {
  const plans = activePlans(state);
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
      {plans.length === 0 && (
        <p className="muted small">
          설정 &gt; 기준 가격에서 "가정 주3회" 같은 가격을 먼저 만들어 두면 고르기만 하면 돼요.
        </p>
      )}
    </fieldset>
  );
}
