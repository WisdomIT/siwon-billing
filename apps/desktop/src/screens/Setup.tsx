/** 첫 실행: 가게 정보만 받는다. 기준 가격은 가격표가 처음부터 들어 있다(HISTORY D70) */
import { formatPhone, type Command } from '@siwon/commands';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { won } from '../lib/format';
import { activePlans, planPriceOn } from '../lib/prices';
import { useApply } from '../ui/apply';

export function Setup() {
  const state = useData();
  const { apply } = useApply();
  const [name, setName] = useState('시원국반찬');
  const [phone, setPhone] = useState('');
  const today = localClock().today;
  const plans = activePlans(state);

  const submit = () =>
    apply(
      [
        { type: 'settings.update', key: 'store_name', value: name },
        ...(phone.trim()
          ? [{ type: 'settings.update', key: 'store_phone', value: phone } as Command]
          : []),
      ],
      '처음 설정',
    );

  return (
    <section className="page setup">
      <h2>처음 오셨네요. 가게 정보를 입력해 주세요.</h2>
      <div className="form-grid">
        <label>
          가게 이름 (영수증에 표시)
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          가게 전화번호 (선택)
          <input
            value={phone}
            inputMode="tel"
            onChange={(e) => setPhone(formatPhone(e.target.value))}
          />
        </label>
      </div>

      <h3>기준 가격 (1회·1인분 가격)</h3>
      <p className="muted">
        아래 가격표가 기본으로 들어 있어요. 시작한 뒤 설정 &gt; 기준 가격에서 바꾸거나 추가할 수
        있어요.
      </p>
      <ul className="plan-preview">
        {plans.map((p) => {
          const price = planPriceOn(state, p.id, today);
          return (
            <li key={p.id}>
              <span>{p.name}</span>
              <strong>{price === null ? '—' : won(price)}</strong>
            </li>
          );
        })}
      </ul>
      <div className="actions">
        <button className="primary" disabled={name.trim() === ''} onClick={() => void submit()}>
          시작하기
        </button>
      </div>
    </section>
  );
}
