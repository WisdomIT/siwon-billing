/**
 * 수금 (UX.md): 고객별 잔액(미수금 큰 순) → 입금 기록(기본값 = 남은 금액, 오늘) → 청구서별 완납/일부/미납.
 * 잔액·상태는 엔진(FIFO)으로 계산한다. 입금 기록은 명령(payment.*)으로만 바꾼다.
 */
import type { Command, PaymentRow } from '@siwon/commands';
import { dates } from '@siwon/engine';
import { Pencil, Plus, Search, Trash2, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { matchesCustomer } from './Customers';
import { dayLabel, monthLabel, won } from '../lib/format';
import {
  PAY_METHODS,
  PAY_STATUS_TEXT,
  receivables,
  sortByOwed,
  summarizeReceivables,
  type ReceivableRow,
} from '../lib/receivables';
import { useApply } from '../ui/apply';
import { DateField } from '../ui/DateField';

type Filter = 'owed' | 'all';

function balanceText(balance: number): string {
  if (balance > 0) return `${won(balance)} 남음`;
  if (balance < 0) return `${won(-balance)} 미리 받음`;
  return '다 받음';
}

export function Payments() {
  const state = useData();
  const today = localClock().today;
  const rows = useMemo(() => sortByOwed(receivables(state, today)), [state, today]);
  const sum = summarizeReceivables(rows);
  const [filter, setFilter] = useState<Filter>('owed');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const visible = rows.filter(
    (r) => (filter === 'all' || r.balance.balance > 0) && matchesCustomer(r.customer, query),
  );
  const selected = rows.find((r) => r.customer.id === selectedId) ?? visible[0] ?? null;

  return (
    <section className="page wide payments">
      <div className="page-head">
        <h2>수금</h2>
        <p className="muted">
          {sum.unpaidCount > 0
            ? `아직 안 낸 분 ${sum.unpaidCount}명, 총 ${won(sum.unpaidTotal)}`
            : '모두 받았어요.'}
          {sum.prepaidCount > 0 && ` · 미리 낸 분 ${sum.prepaidCount}명`}
        </p>
      </div>

      <div className="closing-grid">
        <aside className="closing-list">
          <div className="segmented" role="group" aria-label="보기">
            <button className={filter === 'owed' ? 'on' : ''} onClick={() => setFilter('owed')}>
              안 낸 분 {sum.unpaidCount}
            </button>
            <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
              모두 {rows.length}
            </button>
          </div>
          <label className="search">
            <Search size={18} aria-hidden />
            <input
              value={query}
              placeholder="고객 찾기"
              aria-label="고객 찾기"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <ul>
            {visible.map((r) => (
              <li key={r.customer.id}>
                <button
                  className={r.customer.id === selected?.customer.id ? 'on' : ''}
                  onClick={() => setSelectedId(r.customer.id)}
                >
                  <span className="name">{r.customer.name}</span>
                  <span className={r.balance.balance > 0 ? 'amount owed' : 'amount'}>
                    {r.balance.balance === 0 ? '' : won(Math.abs(r.balance.balance))}
                  </span>
                  <span className="status">
                    {r.balance.balance > 0
                      ? r.unpaid
                          .map((i) => `${dates.parseYm(i.month).m}월 ${PAY_STATUS_TEXT[i.status]}`)
                          .join(' · ')
                      : balanceText(r.balance.balance)}
                  </span>
                </button>
              </li>
            ))}
            {visible.length === 0 && (
              <li className="muted">
                {filter === 'owed' && !query ? '아직 안 낸 분이 없어요.' : '찾는 고객이 없어요.'}
              </li>
            )}
          </ul>
        </aside>

        {selected ? (
          <Detail key={selected.customer.id} row={selected} today={today} />
        ) : (
          <p className="muted">
            청구서를 발행하면 여기서 받은 돈을 적을 수 있어요. [마감] 탭에서 발행해 주세요.
          </p>
        )}
      </div>
    </section>
  );
}

interface PayDraft {
  amount: string;
  paidOn: string;
  method: string;
  memo: string;
}

function Detail({ row, today }: { row: ReceivableRow; today: string }) {
  const { apply } = useApply();
  const c = row.customer;
  const owed = Math.max(0, row.balance.balance);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<PayDraft>({
    amount: '',
    paidOn: today,
    method: PAY_METHODS[0],
    memo: '',
  });
  const [problem, setProblem] = useState<string | null>(null);

  const open = (target: number | 'new', d: PayDraft) => {
    setEditing(target);
    setDraft(d);
    setProblem(null);
  };

  const save = async () => {
    const amount = Number(draft.amount.replace(/,/g, ''));
    if (!draft.amount.trim() || !Number.isInteger(amount) || amount <= 0) {
      return setProblem('받은 금액을 원 단위로 넣어 주세요.');
    }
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
        ? `${c.name} ${won(amount)} 받음 (${dayLabel(draft.paidOn, false)})`
        : `${c.name} 입금 기록 고침`;
    if (await apply([cmd], summary)) setEditing(null);
  };

  const del = (p: PaymentRow) =>
    void apply(
      [{ type: 'payment.remove', id: p.id }],
      `${c.name} ${dayLabel(p.paid_on, false)} ${won(p.amount)} 입금 기록 지움`,
    );

  return (
    <div className="closing-detail">
      <div className="detail-head">
        <h3>{c.name}</h3>
        <span className={row.balance.balance > 0 ? 'status st-ready' : 'status st-issued'}>
          {balanceText(row.balance.balance)}
        </span>
        <span className="spacer" />
        {editing === null && (
          <button
            className="primary"
            onClick={() =>
              open('new', {
                amount: owed > 0 ? String(owed) : '',
                paidOn: today,
                method: PAY_METHODS[0],
                memo: '',
              })
            }
          >
            <Wallet size={20} aria-hidden /> 입금 기록
          </button>
        )}
      </div>

      {editing !== null && (
        <div className="adj-form">
          <h4 className="form-title">{editing === 'new' ? '받은 돈 적기' : '입금 기록 고치기'}</h4>
          <div className="form-grid">
            <label>
              받은 금액 (원)
              <input
                inputMode="numeric"
                value={draft.amount}
                onChange={(e) =>
                  setDraft({ ...draft, amount: e.target.value.replace(/[^\d]/g, '') })
                }
              />
              {editing === 'new' && owed > 0 && (
                <small>남은 금액 {won(owed)}이 미리 들어가 있어요.</small>
              )}
            </label>
            <div className="field">
              <span>받은 날</span>
              <DateField
                label="받은 날"
                value={draft.paidOn}
                max={today}
                onChange={(d) => setDraft({ ...draft, paidOn: d })}
              />
            </div>
            <div className="field span2">
              <span>받은 방법</span>
              <div className="segmented" role="group" aria-label="받은 방법">
                {PAY_METHODS.map((m) => (
                  <button
                    key={m}
                    className={draft.method === m ? 'on' : ''}
                    onClick={() => setDraft({ ...draft, method: m })}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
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
          <div className="row-actions">
            <button className="primary" onClick={() => void save()}>
              {editing === 'new' ? '적기' : '고치기'}
            </button>
            <button onClick={() => setEditing(null)}>취소</button>
          </div>
        </div>
      )}

      <h4>청구서</h4>
      {row.balance.invoices.length === 0 ? (
        <p className="muted">발행한 청구서가 없어요.</p>
      ) : (
        <table className="list-table">
          <thead>
            <tr>
              <th>달</th>
              <th className="num">청구금액</th>
              <th className="num">받은 돈</th>
              <th className="num">남은 돈</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {[...row.balance.invoices].reverse().map((i) => (
              <tr key={String(i.id)}>
                <td>{monthLabel(i.month)}</td>
                <td className="num">{won(i.total)}</td>
                <td className="num">{won(i.allocated)}</td>
                <td className="num">{i.remaining > 0 ? won(i.remaining) : ''}</td>
                <td>
                  <span className={`pay-status ps-${i.status}`}>{PAY_STATUS_TEXT[i.status]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">받은 돈은 오래된 청구서부터 채워요.</p>

      <h4>받은 기록</h4>
      {row.payments.length === 0 ? (
        <p className="muted">아직 받은 기록이 없어요.</p>
      ) : (
        <ul className="adj-list">
          {row.payments.map((p) => (
            <li key={p.id}>
              <span className="adj-label">{dayLabel(p.paid_on)}</span>
              <span className="adj-amount">{won(p.amount)}</span>
              {p.method && <span className="adj-memo">{p.method}</span>}
              {p.memo && <span className="adj-memo">메모: {p.memo}</span>}
              {p.paid_on > today && <span className="adj-memo">(아직 안 온 날짜)</span>}
              <span className="adj-actions">
                <button
                  className="small-btn"
                  onClick={() =>
                    open(p.id, {
                      amount: String(p.amount),
                      paidOn: p.paid_on,
                      method: p.method ?? '',
                      memo: p.memo ?? '',
                    })
                  }
                >
                  <Pencil size={16} aria-hidden /> 고치기
                </button>
                <button className="small-btn" onClick={() => del(p)}>
                  <Trash2 size={16} aria-hidden /> 지우기
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing === null && row.payments.length > 0 && (
        <button
          className="add-more"
          onClick={() =>
            open('new', {
              amount: owed > 0 ? String(owed) : '',
              paidOn: today,
              method: PAY_METHODS[0],
              memo: '',
            })
          }
        >
          <Plus size={18} aria-hidden /> 받은 돈 더 적기
        </button>
      )}
    </div>
  );
}
