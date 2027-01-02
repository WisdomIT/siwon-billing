/**
 * 수금 (UX.md): 보는 달의 고객별 청구 금액·입금액·미수금 → 입금 기록(기본값 = 미수금 전액, 오늘).
 * 잔액·상태는 엔진(FIFO)으로 계산한다. 입금 기록은 명령(payment.*)으로만 바꾼다.
 */
import { invoiceRecords, type Command, type PaymentRow } from '@siwon/commands';
import { computeBalance, type YM } from '@siwon/engine';
import { Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { ChangeSummary } from '../components/ui/change-summary';
import { DataTable, TableScroll, Td, Th, TotalTd } from '../components/ui/data-table';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { PageHead } from '../components/ui/page-head';
import { Segmented } from '../components/ui/segmented';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { cn } from '../lib/cn';
import { matchesCustomer } from './Customers';
import { dayLabel, monthLabel, won } from '../lib/format';
import {
  monthReceivables,
  PAY_METHODS,
  PAY_STATUS_TEXT,
  receivables,
  summarizeMonth,
  type ReceivableRow,
} from '../lib/receivables';
import { useApply } from '../ui/apply';
import { DateField } from '../ui/DateField';
import { Modal } from '../ui/Modal';

type Filter = 'all' | 'unpaid' | 'paid';

/** 고객 전체 잔액을 글로 (미수금 / 미리 받은 금액) */
function balanceText(balance: number): string {
  if (balance > 0) return `미수금 ${won(balance)}`;
  if (balance < 0) return `미리 받은 금액 ${won(-balance)}`;
  return '미수금 없음';
}

export function Payments({ month }: { month: YM }) {
  const state = useData();
  const today = localClock().today;
  const all = useMemo(() => receivables(state, today), [state, today]);
  const rows = useMemo(() => monthReceivables(all, month), [all, month]);
  const sum = summarizeMonth(rows);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<{ id: number; entry: boolean } | null>(null);

  const unpaid = rows.filter((r) => r.owed > 0);
  const visible = rows
    .filter((r) => (filter === 'all' ? true : filter === 'unpaid' ? r.owed > 0 : r.owed === 0))
    .filter((r) => matchesCustomer(r.row.customer, query));
  const firstUnpaid = visible.find((r) => r.owed > 0);
  const opened = open ? (all.find((r) => r.customer.id === open.id) ?? null) : null;

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <PageHead title="수금" meta={`${monthLabel(month)} 청구`} />

      <div className="flex flex-wrap gap-4">
        <Stat label="청구 금액" value={won(sum.billed)} />
        <Stat label="입금액" value={won(sum.paid)} />
        <Stat
          label={sum.unpaidCount > 0 ? `미수금 ${sum.unpaidCount}곳` : '미수금'}
          value={won(sum.unpaid)}
          alert={sum.unpaid > 0}
          {...(sum.earlier > 0 && { sub: `이전 달 미수금 ${won(sum.earlier)} 별도` })}
        />
      </div>

      <Card className="flex min-h-0 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3">
          <label className="flex h-11 min-w-48 flex-1 basis-56 items-center gap-2 rounded-lg border border-solid border-zinc-200 bg-white px-3 text-zinc-500 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-zinc-950 sm:max-w-72">
            <Search size={18} aria-hidden />
            <input
              type="search"
              className="w-full border-0 bg-transparent p-0 text-[15px] text-zinc-950 outline-none"
              value={query}
              placeholder="고객 검색"
              aria-label="고객 검색"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Segmented
            label="입금 상태"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `전체 ${rows.length}` },
              { value: 'unpaid', label: `미입금 ${unpaid.length}` },
              { value: 'paid', label: `입금 완료 ${rows.length - unpaid.length}` },
            ]}
          />
        </div>
        {visible.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-zinc-600">
            {rows.length === 0
              ? `${monthLabel(month)}에 발행한 영수증이 없어요. [마감]에서 영수증을 발행하면 여기에 표시돼요.`
              : query
                ? `'${query}'에 맞는 고객이 없어요.`
                : '여기에 맞는 고객이 없어요.'}
          </p>
        ) : (
          <TableScroll className="max-h-[58vh] min-h-0">
            <DataTable className="min-w-[760px]">
              <thead>
                <tr>
                  <Th>고객</Th>
                  <Th className="text-right">청구 금액</Th>
                  <Th className="text-right">입금액</Th>
                  <Th className="text-right">미수금</Th>
                  <Th>상태</Th>
                  <Th className="text-right">입금 기록</Th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const c = r.row.customer;
                  const remaining = r.invoice?.remaining ?? 0;
                  return (
                    <tr key={c.id}>
                      <Td>
                        <div className="font-semibold">{c.name}</div>
                        <div className="text-sm text-zinc-600">
                          {c.type === 'company' ? '회사' : '가정'}
                        </div>
                      </Td>
                      <Td className="text-right whitespace-nowrap">
                        {r.invoice ? won(r.invoice.total) : ''}
                      </Td>
                      <Td className="text-right whitespace-nowrap">
                        {r.invoice ? won(r.invoice.allocated) : ''}
                        {r.row.balance.balance < 0 && (
                          <div className="text-[13px] text-zinc-600">
                            미리 받은 금액 {won(-r.row.balance.balance)}
                          </div>
                        )}
                      </Td>
                      <Td className="text-right whitespace-nowrap">
                        {r.invoice && (
                          <span className={remaining > 0 ? 'font-bold text-alert' : ''}>
                            {won(remaining)}
                          </span>
                        )}
                        {r.earlier > 0 && (
                          <div className="text-[13px] font-medium text-alert">
                            이전 달 {won(r.earlier)}
                          </div>
                        )}
                      </Td>
                      <Td>
                        <Badge alert={r.owed > 0}>
                          {r.owed === 0
                            ? PAY_STATUS_TEXT.paid
                            : r.invoice?.status === 'partial'
                              ? PAY_STATUS_TEXT.partial
                              : PAY_STATUS_TEXT.unpaid}
                        </Badge>
                      </Td>
                      <Td className="text-right">
                        {r.owed > 0 ? (
                          <Button
                            size="sm"
                            variant={r === firstUnpaid ? 'primary' : 'outline'}
                            aria-label={`${c.name} 입금 기록`}
                            onClick={() => setOpen({ id: c.id, entry: true })}
                          >
                            입금 기록
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`${c.name} 입금 기록 보기`}
                            onClick={() => setOpen({ id: c.id, entry: false })}
                          >
                            보기
                          </Button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <TotalTd>합계</TotalTd>
                  <TotalTd className="text-right whitespace-nowrap">{won(sum.billed)}</TotalTd>
                  <TotalTd className="text-right whitespace-nowrap">{won(sum.paid)}</TotalTd>
                  <TotalTd className="text-right whitespace-nowrap">{won(sum.unpaid)}</TotalTd>
                  <TotalTd colSpan={2} />
                </tr>
              </tfoot>
            </DataTable>
          </TableScroll>
        )}
      </Card>

      {opened && open && (
        <PaymentDialog
          key={opened.customer.id}
          row={opened}
          today={today}
          entry={open.entry}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  alert,
}: {
  label: string;
  value: string;
  sub?: string;
  alert?: boolean;
}) {
  return (
    <Card className="min-w-44 flex-1 basis-52 px-4 py-3.5">
      <div className="text-[15px] text-zinc-600">{label}</div>
      <div className={cn('mt-0.5 text-2xl font-bold', alert && 'text-alert')}>{value}</div>
      {sub && <div className="mt-0.5 text-[13px] text-zinc-600">{sub}</div>}
    </Card>
  );
}

interface PayDraft {
  amount: string;
  paidOn: string;
  method: string;
  memo: string;
}

/** 입금 기록 창: 새 입금 입력, 영수증별 입금 상태, 입금 기록 수정·삭제 */
function PaymentDialog({
  row,
  today,
  entry,
  onClose,
}: {
  row: ReceivableRow;
  today: string;
  /** 열자마자 새 입금을 입력한다 */
  entry: boolean;
  onClose: () => void;
}) {
  const state = useData();
  const { apply } = useApply();
  const c = row.customer;
  const balance = row.balance.balance;
  const owed = Math.max(0, balance);
  const fresh = (): PayDraft => ({
    amount: owed > 0 ? String(owed) : '',
    paidOn: today,
    method: PAY_METHODS[0],
    memo: '',
  });
  const [editing, setEditing] = useState<number | 'new' | null>(entry ? 'new' : null);
  const [draft, setDraft] = useState<PayDraft>(fresh);
  const [problem, setProblem] = useState<string | null>(null);

  const start = (target: number | 'new', d: PayDraft) => {
    setEditing(target);
    setDraft(d);
    setProblem(null);
  };

  const amount = Number(draft.amount);
  const valid = draft.amount.trim() !== '' && Number.isInteger(amount) && amount > 0;

  // 입금 후 미수금: 지금 입력한 값을 넣어 엔진으로 다시 계산한다
  const after =
    editing !== null && valid
      ? computeBalance({
          invoices: invoiceRecords(state, c.id),
          payments: [
            ...state.payments
              .filter((p) => p.customer_id === c.id && p.id !== editing)
              .map((p) => ({ paidOn: p.paid_on, amount: p.amount })),
            { paidOn: draft.paidOn, amount },
          ],
          asOf: today,
        }).balance
      : null;

  const save = async () => {
    if (!valid) return setProblem('입금액을 원 단위로 입력해 주세요.');
    const memo = draft.memo.trim();
    const cmd: Command =
      editing === 'new'
        ? {
            type: 'payment.add',
            customerId: c.id,
            paidOn: draft.paidOn,
            amount,
            ...(draft.method && { method: draft.method }),
            ...(memo && { memo }),
          }
        : {
            type: 'payment.update',
            id: editing as number,
            changes: {
              paidOn: draft.paidOn,
              amount,
              method: draft.method || null,
              memo: memo || null,
            },
          };
    const summary =
      editing === 'new'
        ? `${c.name} ${won(amount)} 입금 (${dayLabel(draft.paidOn, false)})`
        : `${c.name} 입금 기록 수정`;
    if (await apply([cmd], summary)) setEditing(null);
  };

  const del = (p: PaymentRow) =>
    void apply(
      [{ type: 'payment.remove', id: p.id }],
      `${c.name} ${dayLabel(p.paid_on, false)} ${won(p.amount)} 입금 기록 삭제`,
    );

  return (
    <Modal
      title="입금 기록"
      subtitle={`${c.name} · ${balanceText(balance)}`}
      onClose={onClose}
      actions={<Button onClick={onClose}>닫기</Button>}
    >
      {editing === null ? (
        <Button className="self-start" onClick={() => start('new', fresh())}>
          <Plus size={18} aria-hidden /> 입금 기록 추가
        </Button>
      ) : (
        <Field label={editing === 'new' ? '새 입금' : '입금 기록 수정'} group>
          <div className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4">
            <div className="flex flex-wrap gap-4">
              <Field label="입금일" group>
                <DateField
                  label="입금일"
                  value={draft.paidOn}
                  max={today}
                  onChange={(d) => setDraft({ ...draft, paidOn: d })}
                />
              </Field>
              <Field label="입금액 (원)" group>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    inputMode="numeric"
                    aria-label="입금액 (원)"
                    className="w-40 text-right"
                    value={draft.amount ? Number(draft.amount).toLocaleString('ko-KR') : ''}
                    onChange={(e) =>
                      setDraft({ ...draft, amount: e.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                  {owed > 0 && editing === 'new' && (
                    <Button size="sm" onClick={() => setDraft({ ...draft, amount: String(owed) })}>
                      미수금 전액
                    </Button>
                  )}
                </div>
              </Field>
            </div>
            <Field label="입금 방법" group>
              <Segmented
                label="입금 방법"
                className="self-start"
                value={draft.method}
                onChange={(method) => setDraft({ ...draft, method })}
                options={PAY_METHODS.map((m) => ({ value: m as string, label: m }))}
              />
            </Field>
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
            {after !== null && (
              <ChangeSummary
                label={editing === 'new' ? '입금 후 미수금' : '수정 후 미수금'}
                from={balance < 0 ? balanceText(balance) : won(balance)}
                to={after < 0 ? balanceText(after) : won(after)}
              />
            )}
            <div className="flex flex-row-reverse flex-wrap gap-2">
              <Button variant="primary" onClick={() => void save()}>
                {editing === 'new' ? '적용' : '수정'}
              </Button>
              <Button onClick={() => setEditing(null)}>취소</Button>
            </div>
          </div>
        </Field>
      )}

      <Field label="영수증" hint="입금액은 오래된 영수증부터 채워요." group>
        {row.balance.invoices.length === 0 ? (
          <p className="m-0 text-[15px] text-zinc-600">발행한 영수증이 없어요.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-zinc-200">
            <TableScroll className="max-h-52">
              <DataTable>
                <thead>
                  <tr>
                    <Th>달</Th>
                    <Th className="text-right">청구 금액</Th>
                    <Th className="text-right">입금액</Th>
                    <Th className="text-right">미수금</Th>
                  </tr>
                </thead>
                <tbody>
                  {[...row.balance.invoices].reverse().map((i) => (
                    <tr key={String(i.id)}>
                      <Td className="whitespace-nowrap">{monthLabel(i.month)}</Td>
                      <Td className="text-right whitespace-nowrap">{won(i.total)}</Td>
                      <Td className="text-right whitespace-nowrap">{won(i.allocated)}</Td>
                      <Td
                        className={cn(
                          'text-right whitespace-nowrap',
                          i.remaining > 0 && 'font-bold text-alert',
                        )}
                      >
                        {won(i.remaining)}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </TableScroll>
          </div>
        )}
      </Field>

      <Field
        label={row.payments.length > 0 ? `입금 기록 ${row.payments.length}건` : '입금 기록'}
        group
      >
        {row.payments.length === 0 ? (
          <p className="m-0 text-[15px] text-zinc-600">입금 기록이 없어요.</p>
        ) : (
          <ul className="m-0 max-h-52 list-none overflow-y-auto rounded-lg border border-zinc-200 p-0">
            {row.payments.map((p) => (
              <li
                key={p.id}
                className={cn(
                  'flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-200 px-3.5 py-2.5 first:border-t-0',
                  editing === p.id && 'bg-zinc-50',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{dayLabel(p.paid_on)}</div>
                  <div className="text-sm text-zinc-600">
                    {[
                      p.method,
                      p.memo && `메모: ${p.memo}`,
                      p.paid_on > today && '미래 날짜라 아직 계산에 포함되지 않아요',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <strong className="whitespace-nowrap">{won(p.amount)}</strong>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${dayLabel(p.paid_on, false)} 입금 기록 수정`}
                    onClick={() =>
                      start(p.id, {
                        amount: String(p.amount),
                        paidOn: p.paid_on,
                        method: p.method ?? '',
                        memo: p.memo ?? '',
                      })
                    }
                  >
                    수정
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${dayLabel(p.paid_on, false)} 입금 기록 삭제`}
                    onClick={() => del(p)}
                  >
                    삭제
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Field>
    </Modal>
  );
}
