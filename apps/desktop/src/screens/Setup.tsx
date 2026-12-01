import { useState } from 'react';
import { useApply } from '../ui/apply';

/** 첫 실행: 가게 이름과 기본 단가 (기본 단가가 있어야 고객을 등록할 수 있다, HISTORY D39) */
export function Setup() {
  const { apply } = useApply();
  const [name, setName] = useState('시원국반찬');
  const [phone, setPhone] = useState('');
  const [price, setPrice] = useState('');
  const ready = name.trim() !== '' && price.trim() !== '' && Number(price) > 0;

  const submit = () =>
    apply(
      [
        { type: 'settings.update', key: 'store_name', value: name },
        ...(phone.trim()
          ? [{ type: 'settings.update' as const, key: 'store_phone' as const, value: phone }]
          : []),
        // 처음 정하는 기본 단가는 '예전부터' 적용 (지난 달 데이터도 입력할 수 있게)
        { type: 'price.addStoreVersion', effectiveFrom: '2000-01-01', unitPrice: Number(price) },
      ],
      '처음 설정',
    );

  return (
    <section className="page setup">
      <h2>처음 오셨네요. 두 가지만 알려 주세요.</h2>
      <div className="form-grid">
        <label className="span2">
          가게 이름 (영수증에 나와요)
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="span2">
          가게 전화번호 (영수증에 나와요, 없으면 비워 두세요)
          <input value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="span2">
          반찬 1회 기본 가격 (원)
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={price}
            placeholder="예: 4000"
            onChange={(e) => setPrice(e.target.value)}
          />
          <small>고객마다 다른 가격은 고객을 등록할 때 따로 정할 수 있어요.</small>
        </label>
      </div>
      <div className="actions">
        <button className="primary" disabled={!ready} onClick={() => void submit()}>
          시작하기
        </button>
      </div>
    </section>
  );
}
