/** 새 고객 등록 (첫 요일·기준 가격을 함께 만든다) */
import {
  computeMonth,
  formatBizNo,
  formatPhone,
  type Command,
  type CustomerType,
  type Quantities,
} from '@siwon/commands';
import { dates, type QuantityMode } from '@siwon/engine';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { ChoiceList } from '../components/ui/choice-list';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { PageHead } from '../components/ui/page-head';
import { useData } from '../data/useData';
import { WEEKDAYS, dayLabel, monthLabel, won } from '../lib/format';
import { planForCount } from '../lib/prices';
import { useApply } from '../ui/apply';
import { Notice } from '../ui/Notice';
import { PatternEditor, weeklyCount } from '../ui/PatternEditor';
import { choiceToInput, PricePicker, type PriceChoice } from '../ui/PricePicker';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

interface Props {
  onDone: (customerId: number | null) => void;
}

export function CustomerNew({ onDone }: Props) {
  const state = useData();
  const { apply, preview } = useApply();
  const [type, setType] = useState<CustomerType>('household');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [bizNo, setBizNo] = useState('');
  const [contact, setContact] = useState('');
  const [pattern, setPattern] = useState<Quantities>({});
  // 회사: 인분이 늘 같은 곳 / 그날그날 문자로 받는 곳
  const [mode, setMode] = useState<QuantityMode>('fixed');
  // 매일 받는 곳은 기본으로 월~금에 들어간다
  const [dailyDays, setDailyDays] = useState<Quantities>({
    mon: 1,
    tue: 1,
    wed: 1,
    thu: 1,
    fri: 1,
  });
  const [usual, setUsual] = useState('');
  // 직접 고르기 전에는 고객 종류와 요일 수에 맞는 기준 가격을 골라 둔다.
  // 고른 뒤에도 요일 수가 바뀌면 같은 구성(국·반찬)의 그 횟수 가격으로 따라간다.
  const [picked, setPrice] = useState<PriceChoice | null>(null);
  const [start, setStart] = useState(() => defaultStartDate(state));
  const unitLabel = type === 'company' ? '인분' : '회';
  const daily = type === 'company' && mode === 'daily';
  // 매일 받는 곳의 요일별 수량 = 보통 인분(참고). 청구는 그날 적은 인분으로 한다
  const usualQty = Math.max(1, Math.floor(Number(usual) || 0));
  const quantities: Quantities = daily
    ? Object.fromEntries(WEEKDAYS.filter((w) => (dailyDays[w] ?? 0) > 0).map((w) => [w, usualQty]))
    : pattern;
  const perWeek = weeklyCount(quantities);
  const price: PriceChoice | null = (() => {
    if (picked && picked.kind !== 'plan') return picked;
    const id = planForCount(state, type, perWeek, picked?.planId ?? null);
    return id === null ? null : { kind: 'plan', planId: id };
  })();
  const priceInput = choiceToInput(price);

  const cmd: Command = {
    type: 'customer.create',
    customerType: type,
    name,
    unitLabel,
    ...(phone.trim() && { phone }),
    ...(address.trim() && { address }),
    ...(type === 'company' && bizNo.trim() && { bizNo }),
    ...(type === 'company' && contact.trim() && { contactName: contact }),
    initialPattern: {
      effectiveFrom: start,
      quantities,
      ...(daily && { quantityMode: 'daily' as const }),
    },
    ...(priceInput && { initialPrice: priceInput }),
  };
  const summary = `${name.trim() || '새 고객'} 등록`;
  const ready = name.trim() !== '' && priceInput !== null;
  const result = ready ? preview([cmd], summary) : null;
  const created =
    result && 'prepared' in result ? result.prepared.nextState.customers.at(-1) : undefined;
  // 미리보기: 시작하는 달의 배달 수와 금액 (엔진 결과)
  const month = dates.monthOf(start);
  let first: { count: number; total: number; entryDays: number } | null = null;
  if (result && 'prepared' in result && created) {
    try {
      const r = computeMonth(result.prepared.nextState, created.id, month);
      first = {
        count: r.calendar.days.reduce((s, d) => s + d.quantity, 0),
        total: r.draft.total,
        entryDays: r.calendar.unconfirmed.length,
      };
    } catch {
      first = null;
    }
  }

  // 같은 상태에서 준비하므로 미리보기의 새 번호 = 실제로 저장될 번호
  const submit = async () => {
    if (ready && (await apply([cmd], summary))) onDone(created?.id ?? null);
  };

  const n = weeklyCount(quantities);

  return (
    <div className="flex flex-col gap-5">
      <PageHead crumbs={[{ label: '고객', onClick: () => onDone(null) }]} title="새 고객 등록" />
      <div className="flex flex-wrap items-start gap-5">
        <Card className="flex min-w-0 flex-[2_1_560px] flex-col gap-5 p-5">
          <Field label="고객 종류" group>
            <ChoiceList
              label="고객 종류"
              name="new-type"
              row
              value={type}
              onChange={setType}
              options={[
                { value: 'household', label: '가정', sub: '1회씩 배달' },
                { value: 'company', label: '회사', sub: '인원 수로 배달' },
              ]}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="이름" hint="영수증에 표시돼요.">
              <Input
                value={name}
                maxLength={100}
                placeholder={type === 'company' ? '예: (주)시원상사' : '예: 김OO 님 댁'}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="전화번호">
              <Input
                value={phone}
                inputMode="tel"
                placeholder="숫자만 입력"
                onChange={(e) => setPhone(formatPhone(e.target.value))}
              />
            </Field>
          </div>
          <Field label="주소">
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          {type === 'company' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="사업자번호">
                <Input
                  value={bizNo}
                  inputMode="numeric"
                  onChange={(e) => setBizNo(formatBizNo(e.target.value))}
                />
              </Field>
              <Field label="담당자">
                <Input value={contact} onChange={(e) => setContact(e.target.value)} />
              </Field>
            </div>
          )}

          {type === 'company' && (
            <Field label="인원 방식" group>
              <ChoiceList
                label="인원 방식"
                name="new-mode"
                row
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'fixed', label: '고정', sub: '요일별 인원' },
                  { value: 'daily', label: '당일 주문', sub: '매일 인원 입력' },
                ]}
              />
            </Field>
          )}
          <Field
            label={
              <>
                {type === 'company' && !daily ? '배달 요일과 인원' : '배달 요일'}
                {n > 0 && <span className="font-normal text-zinc-600"> · 주 {n}회</span>}
              </>
            }
            group
            {...(daily && {
              hint: '선택한 요일마다 주문 인원을 입력해야 해요. 미입력일은 0으로 계산되고, 모두 입력해야 영수증을 발행할 수 있어요.',
            })}
          >
            {daily ? (
              <PatternEditor
                type="household"
                unitLabel={unitLabel}
                value={dailyDays}
                onChange={setDailyDays}
              />
            ) : (
              <PatternEditor
                type={type}
                unitLabel={unitLabel}
                value={pattern}
                onChange={setPattern}
              />
            )}
          </Field>
          {daily && (
            <Field label="기본 인원 (선택)" className="max-w-40">
              <Input
                inputMode="numeric"
                value={usual}
                placeholder="예: 30"
                onChange={(e) => setUsual(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
              />
            </Field>
          )}

          <Field label="기준 가격" group>
            <PricePicker
              state={state}
              date={start}
              value={price}
              onChange={setPrice}
              name="new-price"
              customerType={type}
              perWeek={perWeek}
            />
          </Field>

          <StartDatePicker value={start} onChange={setStart} label="배달 시작일" />
        </Card>

        <Card className="sticky top-0 min-w-0 flex-[1_1_280px]">
          <CardHeader title="미리보기" />
          <div className="flex flex-col gap-1 p-4">
            {!ready ? (
              <p className="m-0 text-[15px] text-zinc-600">
                이름과 기준 가격을 입력하면 첫 달 금액이 보여요.
              </p>
            ) : result && 'message' in result ? (
              <Notice>{result.message}</Notice>
            ) : !first ? (
              <p className="m-0 text-[15px] text-zinc-600">{monthLabel(month)} 배달이 없어요.</p>
            ) : daily ? (
              <>
                <span className="text-sm text-zinc-600">
                  {monthLabel(month)} 인원 입력일 {first.entryDays}일
                </span>
                <span className="text-[15px]">
                  {dayLabel(start, false)}부터 입력한 인원으로 계산돼요.
                </span>
              </>
            ) : (
              <>
                <span className="text-sm text-zinc-600">
                  {monthLabel(month)} 배달 {first.count}
                  {unitLabel}
                </span>
                <span className="text-2xl font-bold">{won(first.total)}</span>
                <span className="text-[13px] text-zinc-600">{dayLabel(start, false)}부터</span>
              </>
            )}
          </div>
          <div className="flex flex-col gap-2 px-4 pb-4">
            <Button
              variant="primary"
              className="justify-center"
              disabled={!ready || (result !== null && 'message' in result)}
              onClick={() => void submit()}
            >
              등록
            </Button>
            <Button className="justify-center" onClick={() => onDone(null)}>
              취소
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
