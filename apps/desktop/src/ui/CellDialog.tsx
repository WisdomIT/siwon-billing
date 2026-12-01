import type { Command, CustomerRow } from '@siwon/commands';
import { useState } from 'react';
import { useData } from '../data/useData';
import { baseQuantityOn } from '../lib/cells';
import { dayLabel } from '../lib/format';
import { useApply } from './apply';
import { Modal } from './Modal';

interface Props {
  customer: CustomerRow;
  date: string;
  onClose: () => void;
}

const toNumber = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));

/** 칸 오른쪽 클릭: 이날만 수량·단가·문구·메모 (UX.md 월 표) */
export function CellDialog({ customer, date, onClose }: Props) {
  const state = useData();
  const { apply } = useApply();
  const o = state.day_overrides.find((r) => r.customer_id === customer.id && r.date === date);
  const base = baseQuantityOn(state, customer.id, date);
  const [qty, setQty] = useState(o?.quantity?.toString() ?? '');
  const [price, setPrice] = useState(o?.unit_price?.toString() ?? '');
  const [note, setNote] = useState(o?.public_note ?? '');
  const [memo, setMemo] = useState(o?.internal_memo ?? '');
  const title = `${customer.name} · ${dayLabel(date)}`;

  const submit = async () => {
    const quantity = toNumber(qty);
    const unitPrice = toNumber(price);
    let cmd: Command;
    let summary: string;
    if (quantity === undefined && unitPrice === undefined) {
      if (!o) return onClose();
      cmd = { type: 'dayOverride.clear', customerId: customer.id, date };
      summary = `${customer.name} ${dayLabel(date, false)} 원래대로`;
    } else {
      cmd = {
        type: 'dayOverride.set',
        customerId: customer.id,
        date,
        ...(quantity !== undefined && { quantity }),
        ...(unitPrice !== undefined && { unitPrice }),
        ...(note.trim() && { publicNote: note }),
        ...(memo.trim() && { internalMemo: memo }),
      };
      summary = `${customer.name} ${dayLabel(date, false)} 이날만 바꾸기`;
    }
    if (await apply([cmd], summary)) onClose();
  };

  const reset = async () => {
    if (
      await apply(
        [{ type: 'dayOverride.clear', customerId: customer.id, date }],
        `${customer.name} ${dayLabel(date, false)} 원래대로`,
      )
    ) {
      onClose();
    }
  };

  return (
    <Modal
      title={title}
      onClose={onClose}
      actions={
        <>
          <button className="primary" onClick={() => void submit()}>
            적용
          </button>
          {o && <button onClick={() => void reset()}>원래대로</button>}
          <button onClick={onClose}>닫기</button>
        </>
      }
    >
      <p className="muted">비워 두면 평소대로예요. 이날만 바뀌고 다른 날에는 영향이 없어요.</p>
      <div className="form-grid">
        <label>
          이날 수량 ({customer.unit_label})
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={qty}
            placeholder={`평소 ${base}`}
            onChange={(e) => setQty(e.target.value)}
          />
          <small>0을 넣으면 이날은 배달하지 않아요.</small>
        </label>
        <label>
          이날 단가 (원)
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={price}
            placeholder="평소 단가"
            onChange={(e) => setPrice(e.target.value)}
          />
          <small>0원이면 무료로 드린 날이에요.</small>
        </label>
        <label className="span2">
          영수증에 보일 말
          <input
            value={note}
            maxLength={100}
            placeholder="예: 추가 반찬"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <label className="span2">
          메모 (화면에만 보여요)
          <input value={memo} onChange={(e) => setMemo(e.target.value)} />
        </label>
      </div>
    </Modal>
  );
}
