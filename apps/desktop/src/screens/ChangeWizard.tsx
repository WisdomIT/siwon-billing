/**
 * 변경 마법사 (UX.md): 무엇을 → 어떻게 → 언제부터 → 미리보기 → 적용.
 * "앞으로 계속" 바뀌는 것만 다룬다. 하루만 바꾸는 건 월 표에서.
 * 요일을 바꿔 주 횟수가 달라지면 "기준 가격도 바꿀까요?"를 반드시 묻는다(BILLING_LOGIC §4 기준 가격).
 */
import {
  computeMonth,
  customerRules,
  type Command,
  type CustomerRow,
  type DbState,
  type Quantities,
} from '@siwon/commands';
import { dates, resolveVersion, type QuantityMode } from '@siwon/engine';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { quantityText } from '../lib/cells';
import { WEEKDAYS, WEEKDAY_KO, dayLabel, monthLabel, won } from '../lib/format';
import { customerPriceLabel, planForCount } from '../lib/prices';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { Notice } from '../ui/Notice';
import { PatternEditor, patternText, weeklyCount } from '../ui/PatternEditor';
import { choiceLabel, choiceToInput, PricePicker, type PriceChoice } from '../ui/PricePicker';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

type What = 'pattern' | 'price' | 'mode';

const MODE_TEXT: Record<QuantityMode, string> = {
  fixed: '고정 (요일별 인원)',
  daily: '당일 주문 (매일 인원 입력)',
};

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

/** 같은 구성(국·반찬)의 새 횟수 기준 가격을 먼저 골라 둔다. 지금 가격과 같으면 골라 두지 않는다 */
function suggestPlan(
  state: DbState,
  c: CustomerRow,
  count: number,
  current: PriceChoice | null,
): PriceChoice | null {
  if (current && current.kind !== 'plan') return null;
  const id = planForCount(state, c.type, count, current?.planId ?? null);
  return id === null || id === current?.planId ? null : { kind: 'plan', planId: id };
}

function currentChoice(state: DbState, customerId: number, date: string): PriceChoice | null {
  const v = resolveVersion(customerRules(state, customerId).priceVersions, date);
  if (v?.mode === 'plan') return { kind: 'plan', planId: v.planId };
  if (v?.mode === 'fixed') return { kind: 'fixed', price: String(v.unitPrice) };
  return state.store_price_versions.length ? { kind: 'inherit' } : null;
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
  const currentVersion = resolveVersion(rules.patternVersions, today);
  const currentPattern = currentVersion?.quantities ?? {};
  const currentMode: QuantityMode = currentVersion?.quantityMode ?? 'fixed';
  const [mode, setMode] = useState<QuantityMode>(currentMode === 'daily' ? 'fixed' : 'daily');
  const [what, setWhat] = useState<What>('pattern');
  const [pattern, setPattern] = useState<Quantities>({ ...currentPattern });
  const [start, setStart] = useState(() => defaultStartDate(state));
  const [price, setPrice] = useState<PriceChoice | null>(() =>
    currentChoice(state, customer.id, today),
  );
  /** 주 횟수가 바뀔 때 가격도 바꿀지: null = 아직 안 고름 */
  const [alsoPrice, setAlsoPrice] = useState<'keep' | 'change' | null>(null);
  const [newPrice, setNewPrice] = useState<PriceChoice | null>(null);

  const beforeCount = weeklyCount(currentPattern);
  const afterCount = weeklyCount(pattern);
  const countChanged = what === 'pattern' && afterCount !== beforeCount && afterCount > 0;
  /** 바꾸는 날부터 인분을 그날그날 적는 곳인지 (미리보기 안내용) */
  const dailyAfter = what === 'mode' ? mode === 'daily' : currentMode === 'daily';
  const currentPriceText = customerPriceLabel(state, customer.id, start).label;

  const commands: Command[] = [];
  let summary = '';
  let ready = true;
  if (what === 'pattern') {
    commands.push({
      type: 'pattern.addVersion',
      customerId: customer.id,
      effectiveFrom: start,
      quantities: pattern,
    });
    summary = `${customer.name} ${dayLabel(start, false)}부터 ${patternText(pattern, customer.type, customer.unit_label)}`;
    if (countChanged) {
      if (alsoPrice === null) ready = false;
      if (alsoPrice === 'change') {
        const input = choiceToInput(newPrice);
        if (!input || !newPrice) ready = false;
        else {
          commands.push({
            type: 'price.addCustomerVersion',
            customerId: customer.id,
            effectiveFrom: start,
            ...input,
          });
          summary += `, ${choiceLabel(state, newPrice)}`;
        }
      }
    }
  } else if (what === 'mode') {
    // 요일·보통 인분은 그날 쓰던 그대로 두고 방식만 바꾼다
    const at = resolveVersion(rules.patternVersions, start);
    if (mode === (at?.quantityMode ?? 'fixed')) ready = false;
    commands.push({
      type: 'pattern.addVersion',
      customerId: customer.id,
      effectiveFrom: start,
      quantities: { ...(at?.quantities ?? {}) },
      quantityMode: mode,
    });
    summary = `${customer.name} ${dayLabel(start, false)}부터 인원 방식: ${mode === 'daily' ? '당일 주문' : '고정'}`;
  } else {
    const input = choiceToInput(price);
    if (!input || !price) ready = false;
    else {
      commands.push({
        type: 'price.addCustomerVersion',
        customerId: customer.id,
        effectiveFrom: start,
        ...input,
      });
      summary = `${customer.name} ${dayLabel(start, false)}부터 ${choiceLabel(state, price)}`;
    }
  }

  const result = ready ? preview(commands, summary) : null;
  const after = result && 'prepared' in result ? result.prepared.nextState : null;

  // 시작일이 있는 주 (월~일)
  const wd = WEEKDAYS.indexOf(dates.weekdayOf(start));
  const week = WEEKDAYS.map((_, i) => dates.addDays(start, i - wd));
  const month = dates.monthOf(start);

  const submit = async () => {
    if (ready && (await apply(commands, summary))) onClose();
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
          기준 가격
        </label>
        {customer.type === 'company' && (
          <label className="choice">
            <input type="radio" checked={what === 'mode'} onChange={() => setWhat('mode')} />
            인원 방식
          </label>
        )}
      </fieldset>

      <div className="step">
        <strong>2. 어떻게 바꾸나요?</strong>
        {what === 'pattern' ? (
          <>
            <p className="muted small">
              지금: {patternText(currentPattern, customer.type, customer.unit_label)} (주{' '}
              {beforeCount}회)
            </p>
            {currentMode === 'daily' && (
              <p className="muted small">
                당일 주문 고객이에요. 여기 숫자는 기본 인원(참고)이고, 선택한 요일이 인원
                입력일이에요.
              </p>
            )}
            <PatternEditor
              type={customer.type}
              unitLabel={customer.unit_label}
              value={pattern}
              onChange={(q) => {
                setPattern(q);
                // 횟수가 다시 바뀌면 가격 질문을 새로 받는다
                if (weeklyCount(q) !== afterCount) {
                  setAlsoPrice(null);
                  setNewPrice(
                    suggestPlan(
                      state,
                      customer,
                      weeklyCount(q),
                      currentChoice(state, customer.id, start),
                    ),
                  );
                }
              }}
            />
            {countChanged && (
              <div className="ask-box">
                <p>
                  <strong>
                    주 {beforeCount}회 → 주 {afterCount}회로 바뀌어요. 기준 가격도 바꿀까요?
                  </strong>
                  <br />
                  <span className="muted">지금 가격: {currentPriceText}</span>
                </p>
                <fieldset className="choices">
                  <label className="choice">
                    <input
                      type="radio"
                      name="also-price"
                      checked={alsoPrice === 'keep'}
                      onChange={() => setAlsoPrice('keep')}
                    />
                    가격은 그대로 둘게요
                  </label>
                  <label className="choice">
                    <input
                      type="radio"
                      name="also-price"
                      checked={alsoPrice === 'change'}
                      onChange={() => setAlsoPrice('change')}
                    />
                    가격도 같은 날부터 바꿀게요
                  </label>
                </fieldset>
                {alsoPrice === 'change' && (
                  <PricePicker
                    state={state}
                    date={start}
                    value={newPrice}
                    onChange={setNewPrice}
                    name="wizard-new-price"
                    customerType={customer.type}
                    perWeek={afterCount}
                  />
                )}
              </div>
            )}
          </>
        ) : what === 'mode' ? (
          <>
            <p className="muted small">지금: {MODE_TEXT[currentMode]}</p>
            <fieldset className="choices">
              {(['fixed', 'daily'] as const).map((m) => (
                <label key={m} className="choice">
                  <input
                    type="radio"
                    name="wizard-mode"
                    checked={mode === m}
                    onChange={() => setMode(m)}
                  />
                  {MODE_TEXT[m]}
                </label>
              ))}
            </fieldset>
            <p className="muted small">
              {mode === 'daily'
                ? '바꾼 날부터는 매일 주문 인원을 입력해야 해요. 미입력일은 0으로 계산돼요.'
                : '바꾼 날부터는 입력하지 않아도 요일별 인원으로 계산돼요.'}
            </p>
          </>
        ) : (
          <>
            <p className="muted small">지금: {currentPriceText}</p>
            <PricePicker
              state={state}
              date={start}
              value={price}
              onChange={setPrice}
              name="wizard-price"
              customerType={customer.type}
              perWeek={beforeCount}
            />
          </>
        )}
      </div>

      <StartDatePicker value={start} onChange={setStart} label="3. 언제부터 바뀌나요?" />

      <div className="preview-box">
        <strong>4. 미리보기</strong>
        {result && 'message' in result ? (
          <Notice>{result.message}</Notice>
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
            {dailyAfter && (
              <p className="muted small">
                {dayLabel(start, false)}부터는 인원을 입력한 날만 합계에 포함돼요.
              </p>
            )}
          </>
        ) : what === 'mode' ? (
          <p className="muted">지금과 다른 방식을 골라 주세요.</p>
        ) : countChanged && alsoPrice === null ? (
          <p className="muted">위에서 기준 가격을 어떻게 할지 골라 주세요.</p>
        ) : (
          <p className="muted">가격을 고르면 미리보기가 보여요.</p>
        )}
      </div>
    </Modal>
  );
}
