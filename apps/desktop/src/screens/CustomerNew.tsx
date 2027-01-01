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
  let previewText: string | null = null;
  if (result && 'prepared' in result && created) {
    const month = dates.monthOf(start);
    try {
      const r = computeMonth(result.prepared.nextState, created.id, month);
      const count = r.calendar.days.reduce((s, d) => s + d.quantity, 0);
      previewText = daily
        ? `${dayLabel(start, false)}부터 입력한 인원으로 계산돼요. (${monthLabel(month)} 입력일 ${r.calendar.unconfirmed.length}일)`
        : `${monthLabel(month)}: ${count}${unitLabel} ${won(r.draft.total)} (${dayLabel(start, false)}부터)`;
    } catch {
      previewText = null;
    }
  }

  // 같은 상태에서 준비하므로 미리보기의 새 번호 = 실제로 저장될 번호
  const submit = async () => {
    if (ready && (await apply([cmd], summary))) onDone(created?.id ?? null);
  };

  const n = weeklyCount(quantities);

  return (
    <section className="page">
      <h2>새 고객 등록</h2>
      <div className="form-grid">
        <fieldset className="choices span2">
          <legend>어떤 고객인가요?</legend>
          <label className="choice">
            <input
              type="radio"
              checked={type === 'household'}
              onChange={() => setType('household')}
            />
            가정 (1회씩 배달)
          </label>
          <label className="choice">
            <input type="radio" checked={type === 'company'} onChange={() => setType('company')} />
            회사 (인분 수로 배달)
          </label>
        </fieldset>
        <label>
          이름 (영수증에 나와요)
          <input
            value={name}
            maxLength={100}
            placeholder={type === 'company' ? '예: (주)시원상사' : '예: 김OO 님 댁'}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          전화번호
          <input
            value={phone}
            inputMode="tel"
            placeholder="숫자만 눌러도 돼요"
            onChange={(e) => setPhone(formatPhone(e.target.value))}
          />
        </label>
        <label className="span2">
          주소
          <input value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        {type === 'company' && (
          <>
            <label>
              사업자번호
              <input
                value={bizNo}
                inputMode="numeric"
                onChange={(e) => setBizNo(formatBizNo(e.target.value))}
              />
            </label>
            <label>
              담당자
              <input value={contact} onChange={(e) => setContact(e.target.value)} />
            </label>
          </>
        )}
      </div>

      <h3>
        배달 요일{type === 'company' ? '과 인분' : ''}
        {n > 0 && <span className="muted small"> · 주 {n}회</span>}
      </h3>
      {type === 'company' && (
        <fieldset className="choices">
          <legend>인원 방식</legend>
          <label className="choice">
            <input type="radio" checked={mode === 'fixed'} onChange={() => setMode('fixed')} />
            고정 (요일별 인원)
          </label>
          <label className="choice">
            <input type="radio" checked={mode === 'daily'} onChange={() => setMode('daily')} />
            당일 주문 (매일 인원 입력)
          </label>
        </fieldset>
      )}
      {daily ? (
        <>
          <PatternEditor
            type="household"
            unitLabel={unitLabel}
            value={dailyDays}
            onChange={setDailyDays}
          />
          <label className="inline-field">
            기본 인원 (선택)
            <input
              inputMode="numeric"
              value={usual}
              placeholder="예: 30"
              onChange={(e) => setUsual(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            />
          </label>
          <p className="muted small">
            선택한 요일마다 주문 인원을 입력해야 해요. 미입력일은 0으로 계산되고, 모두 입력해야
            영수증을 발행할 수 있어요.
          </p>
        </>
      ) : (
        <PatternEditor type={type} unitLabel={unitLabel} value={pattern} onChange={setPattern} />
      )}

      <h3>기준 가격</h3>
      <PricePicker
        state={state}
        date={start}
        value={price}
        onChange={setPrice}
        name="new-price"
        customerType={type}
        perWeek={perWeek}
      />

      <StartDatePicker value={start} onChange={setStart} label="언제부터 배달하나요?" />

      <div className="preview-box">
        <strong>미리보기</strong>
        {!ready ? (
          <p className="muted">이름과 가격을 넣으면 이번 달 금액이 보여요.</p>
        ) : result && 'message' in result ? (
          <Notice>{result.message}</Notice>
        ) : (
          <p>{previewText ?? '이번 달 배달이 없어요.'}</p>
        )}
      </div>

      <div className="actions">
        <button
          className="primary"
          disabled={!ready || (result !== null && 'message' in result)}
          onClick={() => void submit()}
        >
          등록하기
        </button>
        <button onClick={() => onDone(null)}>취소</button>
      </div>
    </section>
  );
}
