/**
 * 변경 마법사 (UX.md): 무엇을 → 어떻게 → 언제부터 → 미리보기 → 적용.
 * "앞으로 계속" 바뀌는 것만 다룬다. 하루만 바꾸는 건 월 표에서.
 */
import {
  computeMonth,
  customerRules,
  type Command,
  type CustomerRow,
  type DbState,
  type Quantities,
} from '@siwon/commands';
import { dates, resolveVersion } from '@siwon/engine';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { priceOn } from '../lib/prices';
import { quantityText } from '../lib/cells';
import { WEEKDAYS, WEEKDAY_KO, dayLabel, monthLabel, won } from '../lib/format';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { PatternEditor, patternText } from '../ui/PatternEditor';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

type What = 'pattern' | 'price';

function qtyOn(state: DbState, customerId: number, date: string): number {
  try {
    return (
      computeMonth(state, customerId, dates.monthOf(date)).calendar.days.find(
        (d) => d.date === date,
      )?.quantity ?? 0
    );
  } catch {
    return 0;
  }
}

function monthSummary(state: DbState, c: CustomerRow, month: string): string {
  try {
    const r = computeMonth(state, c.id, month);
    const n = r.calendar.days.reduce((s, d) => s + d.quantity, 0);
    return `${n}${c.unit_label} ${won(r.draft.total)}`;
  } catch {
    return '계산 안 됨';
  }
}

export function ChangeWizard({
  customer,
  onClose,
}: {
  customer: CustomerRow;
  onClose: () => void;
}) {
  const state = useData();
  const { apply, preview } = useApply();
  const today = localClock().today;
  const rules = customerRules(state, customer.id);
  const currentPattern = resolveVersion(rules.patternVersions, today)?.quantities ?? {};
  const currentPrice = resolveVersion(rules.priceVersions, today);
  const [what, setWhat] = useState<What>('pattern');
  const [pattern, setPattern] = useState<Quantities>({ ...currentPattern });
  const [ownPrice, setOwnPrice] = useState(currentPrice?.mode === 'fixed');
  const [price, setPrice] = useState(
    currentPrice?.mode === 'fixed' ? String(currentPrice.unitPrice) : '',
  );
  const [start, setStart] = useState(() => defaultStartDate(state));

  const storePrice = priceOn(state, start);

  const cmd: Command =
    what === 'pattern'
      ? {
          type: 'pattern.addVersion',
          customerId: customer.id,
          effectiveFrom: start,
          quantities: pattern,
        }
      : ownPrice
        ? {
            type: 'price.addCustomerVersion',
            customerId: customer.id,
            effectiveFrom: start,
            mode: 'fixed',
            unitPrice: Number(price),
          }
        : {
            type: 'price.addCustomerVersion',
            customerId: customer.id,
            effectiveFrom: start,
            mode: 'inherit',
          };
  const summary =
    what === 'pattern'
      ? `${customer.name} ${dayLabel(start, false)}부터 ${patternText(pattern, customer.type, customer.unit_label)}`
      : `${customer.name} ${dayLabel(start, false)}부터 단가 ${ownPrice ? won(Number(price)) : '가게 기본'}`;
  const ready = what === 'pattern' || !ownPrice || price.trim() !== '';
  const result = ready ? preview([cmd], summary) : null;
  const after = result && 'prepared' in result ? result.prepared.nextState : null;

  // 시작일이 있는 주 (월~일)
  const wd = WEEKDAYS.indexOf(dates.weekdayOf(start));
  const week = WEEKDAYS.map((_, i) => dates.addDays(start, i - wd));
  const month = dates.monthOf(start);

  const submit = async () => {
    if (ready && (await apply([cmd], summary))) onClose();
  };

  return (
    <Modal
      title={`${customer.name} 바꾸기`}
      onClose={onClose}
      wide
      actions={
        <>
          <button className="primary" disabled={!after} onClick={() => void submit()}>
            적용
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <p className="muted">
        하루만 바꾸려면 월 표에서 그날 칸을 누르세요. 여기는 앞으로 계속 바뀌는 것이에요.
      </p>
      <fieldset className="choices">
        <legend>1. 무엇을 바꾸나요?</legend>
        <label className="choice">
          <input type="radio" checked={what === 'pattern'} onChange={() => setWhat('pattern')} />
          배달 요일{customer.type === 'company' ? '·인분' : ''}
        </label>
        <label className="choice">
          <input type="radio" checked={what === 'price'} onChange={() => setWhat('price')} />
          가격
        </label>
      </fieldset>

      <div className="step">
        <strong>2. 어떻게 바꾸나요?</strong>
        {what === 'pattern' ? (
          <>
            <p className="muted small">
              지금: {patternText(currentPattern, customer.type, customer.unit_label)}
            </p>
            <PatternEditor
              type={customer.type}
              unitLabel={customer.unit_label}
              value={pattern}
              onChange={setPattern}
            />
          </>
        ) : (
          <fieldset className="choices">
            <label className="choice">
              <input type="radio" checked={!ownPrice} onChange={() => setOwnPrice(false)} />
              가게 기본 단가 따르기{storePrice !== null && ` (${won(storePrice)})`}
            </label>
            <label className="choice">
              <input type="radio" checked={ownPrice} onChange={() => setOwnPrice(true)} />이 고객만
              따로
              {ownPrice && (
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={price}
                  placeholder="원"
                  aria-label="새 단가"
                  onChange={(e) => setPrice(e.target.value)}
                />
              )}
            </label>
          </fieldset>
        )}
      </div>

      <StartDatePicker value={start} onChange={setStart} label="3. 언제부터 바뀌나요?" />

      <div className="preview-box">
        <strong>4. 미리보기</strong>
        {result && 'message' in result ? (
          <p className="warn">{result.message}</p>
        ) : after ? (
          <>
            <table className="week-preview">
              <thead>
                <tr>
                  {week.map((d) => (
                    <th key={d} className={d === start ? 'start' : ''}>
                      {WEEKDAY_KO[dates.weekdayOf(d)]} {Number(d.slice(8))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {week.map((d) => {
                    const b = qtyOn(state, customer.id, d);
                    const a = qtyOn(after, customer.id, d);
                    const bt = quantityText(customer, b) || '–';
                    const at = quantityText(customer, a) || '–';
                    return (
                      <td key={d} className={b !== a ? 'changed' : ''}>
                        {b === a ? bt : `${bt}→${at}`}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
            <p>
              {monthLabel(month)} 합계: {monthSummary(state, customer, month)} →{' '}
              <strong>{monthSummary(after, customer, month)}</strong>
            </p>
          </>
        ) : (
          <p className="muted">단가를 넣으면 미리보기가 보여요.</p>
        )}
      </div>
    </Modal>
  );
}
