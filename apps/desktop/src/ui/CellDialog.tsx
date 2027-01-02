import type { Command, CustomerRow } from '@siwon/commands';
import { dates } from '@siwon/engine';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { ChangeSummary } from '../components/ui/change-summary';
import { Input } from '../components/ui/input';
import { useData } from '../data/useData';
import { baseQuantityOn } from '../lib/cells';
import { dayLabel, monthLabel, won } from '../lib/format';
import { useApply } from './apply';
import { Modal } from './Modal';

interface Props {
  customer: CustomerRow;
  date: string;
  onClose: () => void;
}

const toNumber = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-[15px] font-semibold">
      {label}
      {children}
      {hint && <small className="text-sm font-normal text-zinc-600">{hint}</small>}
    </label>
  );
}

/** 칸 오른쪽 클릭: 이날만 수량·단가·문구·메모 (UX.md 월 표) */
export function CellDialog({ customer, date, onClose }: Props) {
  const state = useData();
  const { apply, preview } = useApply();
  const o = state.day_overrides.find((r) => r.customer_id === customer.id && r.date === date);
  const base = baseQuantityOn(state, customer.id, date);
  const [qty, setQty] = useState(o?.quantity?.toString() ?? '');
  const [price, setPrice] = useState(o?.unit_price?.toString() ?? '');
  const [note, setNote] = useState(o?.public_note ?? '');
  const [memo, setMemo] = useState(o?.internal_memo ?? '');
  const label = `${customer.name} ${dayLabel(date, false)}`;

  /** 지금 입력한 값으로 만들 명령. 바꿀 것이 없으면 null */
  const draft = useMemo((): { cmd: Command; summary: string } | null => {
    const quantity = toNumber(qty);
    const unitPrice = toNumber(price);
    if (quantity === undefined && unitPrice === undefined) {
      if (!o) return null;
      return {
        cmd: { type: 'dayOverride.clear', customerId: customer.id, date },
        summary: `${label} 원래대로`,
      };
    }
    return {
      cmd: {
        type: 'dayOverride.set',
        customerId: customer.id,
        date,
        ...(quantity !== undefined && { quantity }),
        ...(unitPrice !== undefined && { unitPrice }),
        ...(note.trim() && { publicNote: note }),
        ...(memo.trim() && { internalMemo: memo }),
      },
      summary: `${label} 이날만 바꾸기`,
    };
  }, [qty, price, note, memo, o, customer.id, date, label]);

  // 지금 → 바뀐 뒤: 금액은 명령 미리보기(엔진 결과)에서만 가져온다
  const month = dates.monthOf(date);
  const change = useMemo(() => {
    if (!draft) return null;
    const res = preview([draft.cmd], draft.summary);
    if (!('prepared' in res)) return null;
    const item = res.prepared.impact.items.find(
      (i) => i.customerId === customer.id && i.month === month,
    );
    if (!item || item.totalBefore === null || item.totalAfter === null) return null;
    return { from: item.totalBefore, to: item.totalAfter };
  }, [draft, preview, customer.id, month]);

  const submit = async () => {
    if (!draft) return onClose();
    if (await apply([draft.cmd], draft.summary)) onClose();
  };

  const reset = async () => {
    if (
      await apply(
        [{ type: 'dayOverride.clear', customerId: customer.id, date }],
        `${label} 원래대로`,
      )
    ) {
      onClose();
    }
  };

  return (
    <Modal
      title="이날만 바꾸기"
      subtitle={`${customer.name} · ${dayLabel(date)}`}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" onClick={() => void submit()}>
            적용
          </Button>
          <Button onClick={onClose}>취소</Button>
          {o && (
            <Button variant="ghost" className="mr-auto" onClick={() => void reset()}>
              원래대로
            </Button>
          )}
        </>
      }
    >
      <p className="m-0 text-[15px] text-zinc-600">
        비워 두면 기본 값으로 계산돼요. 이날만 바뀌고 다른 날에는 영향이 없어요.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={`이날 수량 (${customer.unit_label})`}
          hint="0을 입력하면 이날은 배달하지 않아요."
        >
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={qty}
            placeholder={`기본 ${base}`}
            onChange={(e) => setQty(e.target.value)}
          />
        </Field>
        <Field label="이날 단가 (원)" hint="0원이면 무료로 제공한 날이에요.">
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={price}
            placeholder="기본 단가"
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
      </div>
      <Field label="영수증에 표시할 문구">
        <Input
          value={note}
          maxLength={100}
          placeholder="예: 추가 반찬"
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <Field label="메모" hint="영수증에는 표시되지 않아요.">
        <Input value={memo} onChange={(e) => setMemo(e.target.value)} />
      </Field>
      {change && (
        <ChangeSummary
          label={`${monthLabel(month)} 청구금액`}
          from={won(change.from)}
          to={won(change.to)}
        />
      )}
    </Modal>
  );
}
