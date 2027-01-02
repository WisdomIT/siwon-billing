/**
 * 배달·가격 변경 (UX.md): 무엇을 → 어떻게 → 언제부터 → 미리보기 → 적용. 한 번에 한 단계씩 보여 준다.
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
import { ArrowLeft, Check } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { ChangeSummary } from '../components/ui/change-summary';
import { ChoiceList } from '../components/ui/choice-list';
import { Field } from '../components/ui/field';
import { PageHead } from '../components/ui/page-head';
import { cn } from '../lib/cn';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { quantityText } from '../lib/cells';
import { WEEKDAYS, WEEKDAY_KO, dayLabel, monthLabel, won } from '../lib/format';
import { customerPriceLabel, planForCount } from '../lib/prices';
import { useApply } from '../ui/apply';
import { Notice } from '../ui/Notice';
import { PatternEditor, patternText, weeklyCount } from '../ui/PatternEditor';
import { choiceLabel, choiceToInput, PricePicker, type PriceChoice } from '../ui/PricePicker';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

type What = 'pattern' | 'price' | 'mode';

const MODE_TEXT: Record<QuantityMode, string> = { fixed: '고정', daily: '당일 주문' };
const MODE_SUB: Record<QuantityMode, string> = {
  fixed: '요일별 인원',
  daily: '매일 인원 입력',
};

type Step = 1 | 2 | 3 | 4;
const STEP_TITLE: Record<Step, string> = {
  1: '무엇을 바꾸나요?',
  2: '어떻게 바꾸나요?',
  3: '언제부터 바뀌나요?',
  4: '미리보기',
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
  const [step, setStep] = useState<Step>(1);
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

  const whatText: Record<What, string> = {
    pattern: customer.type === 'company' ? '배달 요일·인원' : '배달 요일',
    price: '기준 가격',
    mode: '인원 방식',
  };
  /** 왼쪽 단계 목록에 보이는 지금까지 정한 값 */
  const stepValue: Record<Step, string> = {
    1: whatText[what],
    2:
      what === 'pattern'
        ? `${patternText(currentPattern, customer.type, customer.unit_label)} → ${patternText(pattern, customer.type, customer.unit_label)}` +
          (countChanged && alsoPrice === 'change' && newPrice
            ? ` · 기준 가격 ${choiceLabel(state, newPrice)}`
            : '')
        : what === 'mode'
          ? `${MODE_TEXT[currentMode]} → ${MODE_TEXT[mode]}`
          : price
            ? choiceLabel(state, price)
            : '',
    3: `${dayLabel(start)}부터`,
    4: '',
  };
  /** 이 단계에서 다음으로 넘어갈 수 있는지 */
  const canNext =
    step !== 2 ||
    (what === 'pattern'
      ? !countChanged ||
        alsoPrice === 'keep' ||
        (alsoPrice === 'change' && choiceToInput(newPrice) !== null)
      : what === 'price'
        ? choiceToInput(price) !== null
        : true);

  const changeLine = after && (
    <ChangeSummary
      label={`${monthLabel(month)} 청구`}
      from={monthSummary(state, customer, month)}
      to={monthSummary(after, customer, month)}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        crumbs={[{ label: customer.name, onClick: onClose }]}
        title="배달·가격 변경"
        meta={customer.name}
      />
      <div className="flex flex-wrap items-start gap-5">
        <Card className="max-w-[340px] min-w-0 flex-[1_1_280px]">
          <ol className="m-0 flex list-none flex-col gap-0.5 p-2">
            {([1, 2, 3, 4] as const).map((n) => {
              const on = n === step;
              const done = n < step;
              return (
                <li key={n}>
                  <button
                    type="button"
                    disabled={!done}
                    aria-current={on ? 'step' : undefined}
                    onClick={() => setStep(n)}
                    className={cn(
                      'flex w-full items-start justify-start gap-3 rounded-lg border-0 px-3.5 py-3 text-left disabled:cursor-default disabled:opacity-100',
                      on ? 'bg-zinc-100' : 'bg-transparent',
                      done && 'cursor-pointer hover:not-disabled:bg-zinc-50',
                    )}
                  >
                    <span
                      className={cn(
                        'grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold',
                        on ? 'bg-zinc-950 text-zinc-50' : 'bg-zinc-100',
                        !on && (done ? 'text-zinc-950' : 'text-zinc-500'),
                      )}
                    >
                      {done ? <Check size={16} aria-hidden /> : n}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span
                        className={cn(
                          'text-[15px]',
                          on ? 'font-bold' : 'font-medium',
                          on || done ? 'text-zinc-950' : 'text-zinc-500',
                        )}
                      >
                        {STEP_TITLE[n]}
                      </span>
                      {done && stepValue[n] && (
                        <span className="text-[13px] text-zinc-600">{stepValue[n]}</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </Card>

        <Card className="min-w-0 flex-[2_1_520px]">
          <CardHeader title={`${step}. ${STEP_TITLE[step]}`} />
          <div className="flex flex-col gap-4 p-5">
            {step === 1 && (
              <>
                <ChoiceList<What>
                  label="무엇을 바꾸나요?"
                  name="wizard-what"
                  value={what}
                  onChange={setWhat}
                  options={[
                    {
                      value: 'pattern',
                      label: whatText.pattern,
                      sub: `지금: ${patternText(currentPattern, customer.type, customer.unit_label)}`,
                    },
                    {
                      value: 'price',
                      label: whatText.price,
                      sub: `지금: ${customerPriceLabel(state, customer.id, today).label}`,
                    },
                    ...(customer.type === 'company'
                      ? [
                          {
                            value: 'mode' as const,
                            label: whatText.mode,
                            sub: `지금: ${MODE_TEXT[currentMode]}`,
                          },
                        ]
                      : []),
                  ]}
                />
                <p className="m-0 text-sm text-zinc-600">
                  여기서는 앞으로 계속 바뀌는 것을 정해요. 하루만 바꾸려면 월 표에서 그날 칸을
                  누르세요.
                </p>
              </>
            )}

            {step === 2 && what === 'pattern' && (
              <>
                <p className="m-0 text-[15px] text-zinc-600">
                  지금: {patternText(currentPattern, customer.type, customer.unit_label)} (주{' '}
                  {beforeCount}회)
                </p>
                {currentMode === 'daily' && (
                  <p className="m-0 text-sm text-zinc-600">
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
                  <Field
                    label="기준 가격도 바꿀까요?"
                    hint={`주 ${beforeCount}회 → 주 ${afterCount}회로 바뀌어 맞는 기준 가격이 달라질 수 있어요.`}
                    group
                    className="mt-2"
                  >
                    <ChoiceList
                      label="기준 가격도 바꿀까요?"
                      name="wizard-also-price"
                      value={alsoPrice}
                      onChange={setAlsoPrice}
                      options={[
                        { value: 'keep', label: '그대로 유지', sub: currentPriceText },
                        { value: 'change', label: '같은 날부터 가격도 변경' },
                      ]}
                    />
                    {alsoPrice === 'change' && (
                      <div className="mt-1 border-l-2 border-zinc-200 pl-4">
                        <PricePicker
                          state={state}
                          date={start}
                          value={newPrice}
                          onChange={setNewPrice}
                          name="wizard-new-price"
                          customerType={customer.type}
                          perWeek={afterCount}
                        />
                      </div>
                    )}
                  </Field>
                )}
              </>
            )}

            {step === 2 && what === 'mode' && (
              <>
                <p className="m-0 text-[15px] text-zinc-600">지금: {MODE_TEXT[currentMode]}</p>
                <ChoiceList<QuantityMode>
                  label="인원 방식"
                  name="wizard-mode"
                  value={mode}
                  onChange={setMode}
                  options={(['fixed', 'daily'] as const).map((m) => ({
                    value: m,
                    label: MODE_TEXT[m],
                    sub: MODE_SUB[m],
                  }))}
                />
                <p className="m-0 text-sm text-zinc-600">
                  {mode === 'daily'
                    ? '바꾼 날부터는 매일 주문 인원을 입력해야 해요. 미입력일은 0으로 계산돼요.'
                    : '바꾼 날부터는 입력하지 않아도 요일별 인원으로 계산돼요.'}
                </p>
              </>
            )}

            {step === 2 && what === 'price' && (
              <>
                <p className="m-0 text-[15px] text-zinc-600">지금: {currentPriceText}</p>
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

            {step === 3 && (
              <>
                <StartDatePicker value={start} onChange={setStart} label="" />
                {result && 'message' in result ? <Notice>{result.message}</Notice> : changeLine}
                {!result && what === 'mode' && (
                  <p className="m-0 text-[15px] text-zinc-600">
                    이 날짜에는 이미 {MODE_TEXT[mode]} 방식이에요. 다른 날짜나 방식을 선택해 주세요.
                  </p>
                )}
              </>
            )}

            {step === 4 &&
              (result && 'message' in result ? (
                <Notice>{result.message}</Notice>
              ) : after ? (
                <>
                  <dl className="m-0 overflow-hidden rounded-lg border border-zinc-200">
                    {([1, 2, 3] as const).map((n) => (
                      <div
                        key={n}
                        className="flex items-baseline justify-between gap-6 border-t border-zinc-200 px-4 py-2.5 text-[15px] first:border-t-0"
                      >
                        <dt className="shrink-0 text-zinc-600">
                          {n === 1 ? '바꾸는 것' : n === 2 ? '바뀌는 내용' : '시작'}
                        </dt>
                        <dd className="m-0 text-right font-medium">{stepValue[n]}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[15px] font-semibold">바뀌는 첫 주</span>
                    <div className="overflow-x-auto rounded-lg border border-zinc-200">
                      <table className="w-full min-w-[480px] border-separate border-spacing-0 text-center text-[15px]">
                        <thead>
                          <tr>
                            {week.map((d) => (
                              <th
                                key={d}
                                scope="col"
                                className={cn(
                                  'border-0 border-b border-solid border-zinc-200 px-2 py-2 text-[13px] text-zinc-600',
                                  d === start ? 'font-bold text-zinc-950' : 'font-medium',
                                )}
                              >
                                {WEEKDAY_KO[dates.weekdayOf(d)]} {Number(d.slice(8))}
                                {d === start && <span className="block text-[11px]">시작</span>}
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
                                <td
                                  key={d}
                                  className={cn(
                                    'border-0 px-2 py-3 whitespace-nowrap',
                                    b !== a && 'bg-zinc-100 font-semibold',
                                  )}
                                >
                                  {b === a ? bt : `${bt} → ${at}`}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                  {changeLine}
                  {dailyAfter && (
                    <p className="m-0 text-sm text-zinc-600">
                      {dayLabel(start, false)}부터는 인원을 입력한 날만 합계에 포함돼요.
                    </p>
                  )}
                </>
              ) : (
                <p className="m-0 text-[15px] text-zinc-600">
                  {what === 'mode'
                    ? '지금과 다른 방식을 선택해 주세요.'
                    : '앞 단계에서 바꿀 내용을 선택하면 미리보기가 보여요.'}
                </p>
              ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-5 py-4">
            <Button disabled={step === 1} onClick={() => setStep((step - 1) as Step)}>
              <ArrowLeft size={18} aria-hidden /> 이전
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={onClose}>
                취소
              </Button>
              {step < 4 ? (
                <Button
                  variant="primary"
                  disabled={!canNext}
                  onClick={() => setStep((step + 1) as Step)}
                >
                  {step === 3 ? '미리보기' : '다음'}
                </Button>
              ) : (
                <Button variant="primary" disabled={!after} onClick={() => void submit()}>
                  적용
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
