import { computeMonth, type Command, type CustomerType, type Quantities } from '@siwon/commands';
import { dates } from '@siwon/engine';
import { useState } from 'react';
import { useData } from '../data/useData';
import { priceOn } from '../lib/prices';
import { monthLabel, dayLabel, won } from '../lib/format';
import { useApply } from '../ui/apply';
import { PatternEditor } from '../ui/PatternEditor';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

interface Props {
  onDone: (customerId: number | null) => void;
}

/** 새 고객 등록 (첫 요일·단가를 함께 만든다) */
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
  const [ownPrice, setOwnPrice] = useState(false);
  const [price, setPrice] = useState('');
  const [start, setStart] = useState(() => defaultStartDate(state));
  const unitLabel = type === 'company' ? '인분' : '회';

  const storePrice = priceOn(state, start);

  const cmd: Command = {
    type: 'customer.create',
    customerType: type,
    name,
    unitLabel,
    ...(phone.trim() && { phone }),
    ...(address.trim() && { address }),
    ...(type === 'company' && bizNo.trim() && { bizNo }),
    ...(type === 'company' && contact.trim() && { contactName: contact }),
    initialPattern: { effectiveFrom: start, quantities: pattern },
    ...(ownPrice && { initialPrice: { mode: 'fixed', unitPrice: Number(price) } }),
  };
  const summary = `${name.trim() || '새 고객'} 등록`;
  const ready = name.trim() !== '' && (!ownPrice || price.trim() !== '');
  const result = ready ? preview([cmd], summary) : null;
  let previewText: string | null = null;
  if (result && 'prepared' in result) {
    const created = result.prepared.nextState.customers.at(-1);
    if (created) {
      const month = dates.monthOf(start);
      try {
        const r = computeMonth(result.prepared.nextState, created.id, month);
        const count = r.calendar.days.reduce((s, d) => s + d.quantity, 0);
        previewText = `${monthLabel(month)}: ${count}${unitLabel} ${won(r.draft.total)} (${dayLabel(start, false)}부터)`;
      } catch {
        previewText = null;
      }
    }
  }

  // 같은 상태에서 준비하므로 미리보기의 새 번호 = 실제로 저장될 번호
  const createdId =
    result && 'prepared' in result
      ? (result.prepared.nextState.customers.at(-1)?.id ?? null)
      : null;

  const submit = async () => {
    if (ready && (await apply([cmd], summary))) onDone(createdId);
  };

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
          <input value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="span2">
          주소
          <input value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        {type === 'company' && (
          <>
            <label>
              사업자번호
              <input value={bizNo} onChange={(e) => setBizNo(e.target.value)} />
            </label>
            <label>
              담당자
              <input value={contact} onChange={(e) => setContact(e.target.value)} />
            </label>
          </>
        )}
      </div>

      <h3>배달 요일{type === 'company' ? '과 인분' : ''}</h3>
      <PatternEditor type={type} unitLabel={unitLabel} value={pattern} onChange={setPattern} />

      <h3>단가</h3>
      <fieldset className="choices">
        <label className="choice">
          <input type="radio" checked={!ownPrice} onChange={() => setOwnPrice(false)} />
          가게 기본 단가 따르기{storePrice !== null && ` (지금 ${won(storePrice)})`}
        </label>
        <label className="choice">
          <input type="radio" checked={ownPrice} onChange={() => setOwnPrice(true)} />이 고객만 따로
          {ownPrice && (
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={price}
              placeholder="원"
              aria-label="이 고객 단가"
              onChange={(e) => setPrice(e.target.value)}
            />
          )}
        </label>
      </fieldset>

      <StartDatePicker value={start} onChange={setStart} label="언제부터 배달하나요?" />

      <div className="preview-box">
        <strong>미리보기</strong>
        {!ready ? (
          <p className="muted">이름{ownPrice ? '과 단가' : ''}를 넣으면 이번 달 금액이 보여요.</p>
        ) : result && 'message' in result ? (
          <p className="warn">{result.message}</p>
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
