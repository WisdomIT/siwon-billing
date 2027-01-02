/** 추가금·할인 (BILLING_LOGIC §8): 이 달 이 고객만. 영수증에 표시할 이름은 필수, 메모는 화면에만 */
import type { AdjustmentRow, Command, CustomerRow } from '@siwon/commands';
import type { YM } from '@siwon/engine';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { ChangeSummary } from '../components/ui/change-summary';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { Segmented } from '../components/ui/segmented';
import { cn } from '../lib/cn';
import { useData } from '../data/useData';
import { monthLabel, won } from '../lib/format';
import { useApply } from './apply';
import { Notice } from './Notice';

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
  if (!d.value.trim() || !Number.isFinite(n) || n <= 0) return '0보다 큰 숫자를 입력해 주세요.';
  if (d.kind === 'percent') {
    const bp = Math.round(n * 100);
    if (Math.abs(n * 100 - bp) > 1e-9) return '비율은 소수점 둘째 자리까지 입력할 수 있어요.';
    if (bp > 10_000) return '할인 비율은 100%를 넘을 수 없어요.';
    return { kind: 'percent', value: -bp };
  }
  if (!Number.isInteger(n)) return '금액은 원 단위로 입력해 주세요.';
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
  const { apply, preview } = useApply();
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

  /** 지금 입력한 값으로 만들 명령. 아직 만들 수 없으면 무엇이 문제인지 */
  const build = (): { cmd: Command; summary: string } | string => {
    const v = toValue(draft);
    if (typeof v === 'string') return v;
    if (!draft.label.trim()) return '영수증에 표시할 이름을 입력해 주세요. 예: 추가 반찬';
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
    const verb = editing === 'new' ? '추가' : '수정';
    return {
      cmd,
      summary: `${customer.name} ${monthLabel(month)} ${draft.label.trim()} ${verb}`,
    };
  };

  // 지금 → 바뀐 뒤: 금액은 명령 미리보기(엔진 결과)에서만 가져온다
  const change = (() => {
    if (editing === null) return null;
    const built = build();
    if (typeof built === 'string') return null;
    const res = preview([built.cmd], built.summary);
    if (!('prepared' in res)) return null;
    const item = res.prepared.impact.items.find(
      (i) => i.customerId === customer.id && i.month === month,
    );
    if (!item || item.totalBefore === null || item.totalAfter === null) return null;
    return { from: item.totalBefore, to: item.totalAfter };
  })();

  const save = async () => {
    const built = build();
    if (typeof built === 'string') return setProblem(built);
    if (await apply([built.cmd], built.summary)) setEditing(null);
  };

  const del = (a: AdjustmentRow) =>
    void apply(
      [{ type: 'adjustment.remove', id: a.id }],
      `${customer.name} ${monthLabel(month)} ${a.public_label} 삭제`,
    );

  return (
    <div className="flex flex-col gap-4">
      <Field label={items.length > 0 ? `적용된 항목 ${items.length}건` : '적용된 항목'} group>
        {items.length === 0 ? (
          <p className="m-0 text-[15px] text-zinc-600">이 달에 적용된 추가금·할인이 없어요.</p>
        ) : (
          <ul className="m-0 max-h-60 list-none overflow-y-auto rounded-lg border border-zinc-200 p-0">
            {items.map((a) => (
              <li
                key={a.id}
                className={cn(
                  'flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-200 px-3.5 py-2.5 first:border-t-0',
                  editing === a.id && 'bg-zinc-50',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{a.public_label}</div>
                  {a.internal_memo && (
                    <div className="text-sm text-zinc-600">메모: {a.internal_memo}</div>
                  )}
                </div>
                <strong className="whitespace-nowrap">{adjustmentText(a)}</strong>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${a.public_label} 수정`}
                    onClick={() => open(a.id, toDraft(a))}
                  >
                    수정
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${a.public_label} 삭제`}
                    onClick={() => del(a)}
                  >
                    삭제
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Field>

      {editing === null ? (
        <Button className="self-start" onClick={() => open('new', EMPTY)}>
          <Plus size={18} aria-hidden /> 추가금·할인 추가
        </Button>
      ) : (
        <Field label={editing === 'new' ? '새 항목' : '항목 수정'} group>
          <div className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4">
            <Field label="종류" group>
              <Segmented<Kind>
                label="종류"
                className="self-start"
                value={draft.kind}
                onChange={(kind) => setDraft({ ...draft, kind })}
                options={[
                  { value: 'minus', label: '할인 (원)' },
                  { value: 'percent', label: '할인 (%)' },
                  { value: 'plus', label: '추가금 (원)' },
                ]}
              />
            </Field>
            <div className="flex flex-wrap gap-4">
              <Field
                label={draft.kind === 'percent' ? '비율 (%)' : '금액 (원)'}
                className="w-36"
                {...(draft.kind === 'percent' && { hint: '배달 금액(소계)에만 적용돼요.' })}
              >
                <Input
                  inputMode="decimal"
                  className="text-right"
                  value={draft.value}
                  placeholder={draft.kind === 'percent' ? '예: 3' : '예: 5000'}
                  onChange={(e) => setDraft({ ...draft, value: e.target.value })}
                />
              </Field>
              <Field label="영수증에 표시할 이름" className="min-w-52 flex-1">
                <Input
                  value={draft.label}
                  maxLength={100}
                  placeholder={draft.kind === 'plus' ? '예: 추가 반찬' : '예: 장기고객 할인'}
                  onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                />
              </Field>
            </div>
            <Field label="메모" hint="영수증에는 표시되지 않아요.">
              <Input
                value={draft.memo}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </Field>
            {problem && (
              <p className="m-0 text-[15px] font-medium text-alert" role="alert">
                {problem}
              </p>
            )}
            {locked && (
              <Notice>
                이미 영수증을 발행한 달이에요. 바꾸면 영수증을 다시 발행하거나 다음 달에 정정해야
                해요.
              </Notice>
            )}
            {change && (
              <ChangeSummary
                label={`${monthLabel(month)} 청구금액`}
                from={won(change.from)}
                to={won(change.to)}
              />
            )}
            <div className="flex flex-row-reverse flex-wrap gap-2">
              <Button variant="primary" onClick={() => void save()}>
                {editing === 'new' ? '추가' : '수정'}
              </Button>
              <Button onClick={() => setEditing(null)}>취소</Button>
            </div>
          </div>
        </Field>
      )}
    </div>
  );
}
