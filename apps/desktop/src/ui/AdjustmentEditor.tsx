/** 추가금·할인 (BILLING_LOGIC §8): 이 달 이 집만. 영수증 문구는 꼭, 메모는 화면에만 */
import type { AdjustmentRow, Command, CustomerRow } from '@siwon/commands';
import type { YM } from '@siwon/engine';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useData } from '../data/useData';
import { monthLabel, won } from '../lib/format';
import { useApply } from './apply';

type Kind = 'plus' | 'minus' | 'percent';

interface Draft {
  kind: Kind;
  value: string;
  label: string;
  memo: string;
}

const EMPTY: Draft = { kind: 'minus', value: '', label: '', memo: '' };

function toDraft(a: AdjustmentRow): Draft {
  if (a.kind === 'percent') {
    return {
      kind: 'percent',
      value: String(Math.abs(a.value) / 100),
      label: a.public_label,
      memo: a.internal_memo ?? '',
    };
  }
  return {
    kind: a.value < 0 ? 'minus' : 'plus',
    value: String(Math.abs(a.value)),
    label: a.public_label,
    memo: a.internal_memo ?? '',
  };
}

/** 화면 값 → 명령 값. 정률은 % → 베이시스포인트(1% = 100), 할인이라 음수 */
function toValue(d: Draft): { kind: 'percent' | 'amount'; value: number } | string {
  const n = Number(d.value.replace(/,/g, ''));
  if (!d.value.trim() || !Number.isFinite(n) || n <= 0) return '0보다 큰 숫자를 넣어 주세요.';
  if (d.kind === 'percent') {
    const bp = Math.round(n * 100);
    if (Math.abs(n * 100 - bp) > 1e-9) return '비율은 소수점 둘째 자리까지 넣을 수 있어요.';
    if (bp > 10_000) return '할인 비율은 100%를 넘을 수 없어요.';
    return { kind: 'percent', value: -bp };
  }
  if (!Number.isInteger(n)) return '금액은 원 단위로 넣어 주세요.';
  return { kind: 'amount', value: d.kind === 'minus' ? -n : n };
}

export function adjustmentText(a: AdjustmentRow): string {
  return a.kind === 'percent'
    ? `${Math.abs(a.value) / 100}% 할인`
    : `${a.value > 0 ? '+' : '−'}${won(Math.abs(a.value))}`;
}

export function AdjustmentEditor({
  customer,
  month,
  locked,
}: {
  customer: CustomerRow;
  month: YM;
  /** 발행한 달: 고치면 '발행 뒤 바뀜'이 된다는 안내 */
  locked: boolean;
}) {
  const state = useData();
  const { apply } = useApply();
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);

  const items = state.adjustments
    .filter((a) => a.customer_id === customer.id && a.month === month)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);

  const open = (target: number | 'new', d: Draft) => {
    setEditing(target);
    setDraft(d);
    setProblem(null);
  };

  const save = async () => {
    const v = toValue(draft);
    if (typeof v === 'string') return setProblem(v);
    if (!draft.label.trim()) return setProblem('영수증에 보일 문구를 넣어 주세요. 예: 추가 반찬');
    const memo = draft.memo.trim();
    const cmd: Command =
      editing === 'new'
        ? {
            type: 'adjustment.add',
            customerId: customer.id,
            month,
            kind: v.kind,
            value: v.value,
            publicLabel: draft.label,
            ...(memo && { internalMemo: memo }),
            sortOrder: items.length,
          }
        : {
            type: 'adjustment.update',
            id: editing as number,
            changes: {
              kind: v.kind,
              value: v.value,
              publicLabel: draft.label,
              internalMemo: memo || null,
            },
          };
    const verb = editing === 'new' ? '넣음' : '고침';
    if (await apply([cmd], `${customer.name} ${monthLabel(month)} ${draft.label.trim()} ${verb}`)) {
      setEditing(null);
    }
  };

  const del = (a: AdjustmentRow) =>
    void apply(
      [{ type: 'adjustment.remove', id: a.id }],
      `${customer.name} ${monthLabel(month)} ${a.public_label} 지움`,
    );

  return (
    <div className="adjustments">
      {items.length === 0 && editing === null && (
        <p className="muted">이 달에 붙은 추가금·할인이 없어요.</p>
      )}
      {items.length > 0 && (
        <ul className="adj-list">
          {items.map((a) => (
            <li key={a.id}>
              <span className="adj-label">{a.public_label}</span>
              <span className={a.value < 0 ? 'adj-amount minus' : 'adj-amount'}>
                {adjustmentText(a)}
              </span>
              {a.internal_memo && <span className="adj-memo">메모: {a.internal_memo}</span>}
              <span className="adj-actions">
                <button className="small-btn" onClick={() => open(a.id, toDraft(a))}>
                  <Pencil size={16} aria-hidden /> 고치기
                </button>
                <button className="small-btn" onClick={() => del(a)}>
                  <Trash2 size={16} aria-hidden /> 지우기
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing === null ? (
        <button onClick={() => open('new', EMPTY)}>
          <Plus size={18} aria-hidden /> 추가금·할인 넣기
        </button>
      ) : (
        <div className="adj-form">
          <div className="segmented" role="group" aria-label="종류">
            {(
              [
                ['minus', '할인 (원)'],
                ['percent', '할인 (%)'],
                ['plus', '추가금 (원)'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                className={draft.kind === k ? 'on' : ''}
                onClick={() => setDraft({ ...draft, kind: k })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <label>
              {draft.kind === 'percent' ? '비율 (%)' : '금액 (원)'}
              <input
                inputMode="decimal"
                value={draft.value}
                placeholder={draft.kind === 'percent' ? '예: 3' : '예: 5000'}
                onChange={(e) => setDraft({ ...draft, value: e.target.value })}
              />
              {draft.kind === 'percent' && <small>배달 금액(소계)에만 적용돼요.</small>}
            </label>
            <label>
              영수증에 보일 문구
              <input
                value={draft.label}
                maxLength={100}
                placeholder={draft.kind === 'plus' ? '예: 추가 반찬' : '예: 장기고객 할인'}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              />
            </label>
            <label className="span2">
              메모 (화면에만 보여요)
              <input
                value={draft.memo}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </label>
          </div>
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
          {locked && (
            <p className="muted small">
              이미 발행한 달이에요. 바꾸면 청구서를 다시 발행하거나 다음 달에 정정해야 해요.
            </p>
          )}
          <div className="row-actions">
            <button className="primary" onClick={() => void save()}>
              {editing === 'new' ? '넣기' : '고치기'}
            </button>
            <button onClick={() => setEditing(null)}>취소</button>
          </div>
        </div>
      )}
    </div>
  );
}
