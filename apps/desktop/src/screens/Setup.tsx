/** 첫 실행: 가게 정보 + 기준 가격 (고객은 기준 가격 중 하나를 고른다, BILLING_LOGIC §4) */
import { formatPhone, type Command } from '@siwon/commands';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApply } from '../ui/apply';

interface Row {
  name: string;
  price: string;
}

const DEFAULT_ROWS: Row[] = [
  { name: '가정 주3회', price: '' },
  { name: '가정 주2회', price: '' },
  { name: '회사 주3회', price: '' },
  { name: '회사 주2회', price: '' },
];

export function Setup() {
  const { apply } = useApply();
  const [name, setName] = useState('시원국반찬');
  const [phone, setPhone] = useState('');
  const [rows, setRows] = useState<Row[]>(DEFAULT_ROWS);
  const filled = rows.filter((r) => r.name.trim() && r.price.trim());
  const names = filled.map((r) => r.name.trim());
  const duplicate = names.length !== new Set(names).size;
  const ready = name.trim() !== '' && filled.length > 0 && !duplicate;

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = () =>
    apply(
      [
        { type: 'settings.update', key: 'store_name', value: name },
        ...(phone.trim()
          ? [{ type: 'settings.update', key: 'store_phone', value: phone } as Command]
          : []),
        // 처음 정하는 가격은 '예전부터' 적용 (지난달 데이터도 입력할 수 있게, HISTORY D46)
        ...filled.map((r, i): Command => ({
          type: 'plan.create',
          name: r.name,
          unitPrice: Number(r.price),
          effectiveFrom: '2000-01-01',
          sortOrder: i + 1,
        })),
      ],
      '처음 설정',
    );

  return (
    <section className="page setup">
      <h2>처음 오셨네요. 가게 정보와 가격만 알려 주세요.</h2>
      <div className="form-grid">
        <label>
          가게 이름 (영수증에 나와요)
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          가게 전화번호 (없으면 비워 두세요)
          <input
            value={phone}
            inputMode="tel"
            onChange={(e) => setPhone(formatPhone(e.target.value))}
          />
        </label>
      </div>

      <h3>기준 가격 (1회·1인분 가격)</h3>
      <p className="muted">
        주 몇 회 받는지, 가정인지 회사인지에 따라 다른 가격을 적어 주세요. 고객을 등록할 때 이
        중에서 고르면 돼요. 안 쓰는 줄은 비워 두세요.
      </p>
      <div className="plan-rows">
        {rows.map((r, i) => (
          <div key={i} className="plan-row">
            <input
              value={r.name}
              placeholder="이름 (예: 가정 주3회)"
              aria-label={`${i + 1}번째 기준 가격 이름`}
              onChange={(e) => setRow(i, { name: e.target.value })}
            />
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={r.price}
              placeholder="1회 가격(원)"
              aria-label={`${r.name || `${i + 1}번째`} 1회 가격`}
              onChange={(e) => setRow(i, { price: e.target.value })}
            />
            <button
              className="icon-btn"
              aria-label={`${r.name || `${i + 1}번째`} 줄 지우기`}
              onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
            >
              <Trash2 size={18} aria-hidden />
            </button>
          </div>
        ))}
        <button onClick={() => setRows((rs) => [...rs, { name: '', price: '' }])}>
          <Plus size={18} aria-hidden /> 기준 가격 추가
        </button>
        {duplicate && <p className="warn">같은 이름이 두 번 있어요. 이름을 다르게 적어 주세요.</p>}
      </div>
      <div className="actions">
        <button className="primary" disabled={!ready} onClick={() => void submit()}>
          시작하기
        </button>
      </div>
    </section>
  );
}
