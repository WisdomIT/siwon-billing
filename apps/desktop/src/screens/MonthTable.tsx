/**
 * 월 표 (UX.md 메인 화면): 행 = 고객, 열 = 날짜. 금액은 엔진 결과만 쓴다.
 * 가정 칸: 클릭/Space로 켜기·끄기. 회사 칸: 클릭/숫자 키로 수량 입력.
 * 매일 주문받는 곳: 안 적은 칸을 강조한다. 칸을 눌러 들어갔다 나오면 그 값(0 포함)으로 적힌다.
 * 오른쪽 클릭: 이날만 단가·문구·메모. 날짜 머리 클릭: 가게 휴무.
 * 키보드: 방향키 이동, Space/Enter, 숫자, Ctrl+Z.
 */
import type { Command, CustomerRow } from '@siwon/commands';
import { dates, type YM } from '@siwon/engine';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { baseQuantityOn, cellText, monthView, unitText, type CellView } from '../lib/cells';
import { entryCommand } from '../lib/daily';
import { cn } from '../lib/cn';
import { WEEKDAY_KO, dayLabel, daysOfMonth, won } from '../lib/format';
import { useApply } from '../ui/apply';
import { matchesCustomer } from './Customers';
import { Search, UserPlus } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Segmented } from '../components/ui/segmented';
import { CellDialog } from '../ui/CellDialog';

interface Props {
  month: YM;
  onOpenStoreDay: (date: string) => void;
  onOpenCustomer: (id: number) => void;
  onNewCustomer: () => void;
  /** 이 칸을 바로 열어 둔다 (마감 화면의 [적으러 가기]). 바뀔 때마다 key를 바꿔 새로 그린다 */
  target?: { customerId: number; date: string } | undefined;
}

type KindFilter = 'all' | 'household' | 'company';

interface Editing {
  r: number;
  c: number;
  value: string;
  /** 클릭/Enter로 열면 기존 값 전체 선택(덮어쓰기), 숫자 키로 열면 이어 쓰기 */
  select: boolean;
}

export function activeCustomers(customers: readonly CustomerRow[]): CustomerRow[] {
  return customers
    .filter((c) => !c.archived_at)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
}

export function MonthTable({
  month,
  onOpenStoreDay,
  onOpenCustomer,
  onNewCustomer,
  target,
}: Props) {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const days = useMemo(() => daysOfMonth(month), [month]);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const allActive = useMemo(() => activeCustomers(state.customers), [state.customers]);
  const [onlyMissing, setOnlyMissing] = useState(false);
  /** 오늘까지 안 적은 날 수 */
  const missingCount = (v: { cells: CellView[] }) =>
    v.cells.filter((c) => c.unconfirmed && c.date <= today).length;
  const { customers, views, anyDaily, missingTotal } = useMemo(() => {
    const all = allActive.map((c) => ({ c, v: monthView(state, c, month, days) }));
    const count = (v: { cells: CellView[] }) =>
      v.cells.filter((c) => c.unconfirmed && c.date <= today).length;
    const shown = all.filter(
      ({ c, v }) =>
        (kind === 'all' || c.type === kind) &&
        matchesCustomer(c, query) &&
        (!onlyMissing || count(v) > 0),
    );
    return {
      customers: shown.map((x) => x.c),
      views: shown.map((x) => x.v),
      anyDaily: all.some(({ v }) => v.cells.some((c) => c.dailySlot)),
      missingTotal: all.reduce((n, { v }) => n + count(v), 0),
    };
  }, [allActive, state, month, days, kind, query, onlyMissing, today]);
  const holidays = useMemo(
    () => new Map(state.holidays.map((h) => [h.date, h.name])),
    [state.holidays],
  );
  const storeDays = useMemo(
    () => new Map(state.store_days.map((s) => [s.date, s])),
    [state.store_days],
  );

  // 처음 그릴 때는 거르기가 없으므로 줄 순서 = allActive 순서
  const targetCell = (() => {
    if (!target) return null;
    const r = allActive.findIndex((c) => c.id === target.customerId);
    const c = days.indexOf(target.date);
    return r >= 0 && c >= 0 ? { r, c } : null;
  })();
  const [focus, setFocus] = useState(
    () => targetCell ?? { r: 0, c: Math.max(0, days.indexOf(today)) },
  );
  const [editing, setEditing] = useState<Editing | null>(() => {
    if (!targetCell) return null;
    const cell = views[targetCell.r]?.cells[targetCell.c];
    return { ...targetCell, value: String(cell?.quantity ?? 0), select: true };
  });
  const [dialog, setDialog] = useState<{ customer: CustomerRow; date: string } | null>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const cancelEdit = useRef(false);
  // 입력칸이 닫힌 뒤(칸 버튼이 다시 그려진 뒤) 초점을 돌려줄 칸
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (editing || !refocus.current) return;
    cellRefs.current.get(refocus.current)?.focus();
    refocus.current = null;
  }, [editing, state]);

  const moveFocus = (r: number, c: number) => {
    const nr = Math.min(Math.max(r, 0), customers.length - 1);
    const nc = Math.min(Math.max(c, 0), days.length - 1);
    setFocus({ r: nr, c: nc });
    cellRefs.current.get(`${nr}-${nc}`)?.focus();
  };

  const setQuantity = async (customer: CustomerRow, date: string, q: number, daily = false) => {
    if (daily) {
      // 적는 날은 '원래대로'가 없다. 0도 그대로 적는다(주문 없음)
      const label = `${customer.name} ${dayLabel(date, false)}`;
      await apply(
        [entryCommand(state, customer.id, date, q)],
        q === 0 ? `${label} 주문 없음` : `${label} 인원 ${q}명`,
      );
      return;
    }
    const o = state.day_overrides.find((x) => x.customer_id === customer.id && x.date === date);
    const base = baseQuantityOn(state, customer.id, date);
    const label = `${customer.name} ${dayLabel(date, false)}`;
    let cmd: Command | null;
    let summary: string;
    if (q === base) {
      summary = `${label} 원래대로`;
      if (!o) cmd = null;
      else if (o.unit_price !== null) {
        // 단가·문구는 남기고 수량만 원래대로
        cmd = {
          type: 'dayOverride.set',
          customerId: customer.id,
          date,
          unitPrice: o.unit_price,
          ...(o.public_note && { publicNote: o.public_note }),
          ...(o.internal_memo && { internalMemo: o.internal_memo }),
        };
      } else cmd = { type: 'dayOverride.clear', customerId: customer.id, date };
    } else {
      summary =
        q === 0
          ? `${label} 빼기`
          : base === 0
            ? `${label} ${unitText(customer, q)} 추가`
            : `${label} ${unitText(customer, q)}`;
      cmd = {
        type: 'dayOverride.set',
        customerId: customer.id,
        date,
        quantity: q,
        ...(o?.unit_price != null && { unitPrice: o.unit_price }),
        ...(o?.public_note && { publicNote: o.public_note }),
        ...(o?.internal_memo && { internalMemo: o.internal_memo }),
      };
    }
    if (cmd) await apply([cmd], summary);
  };

  const toggle = (customer: CustomerRow, cell: CellView) =>
    setQuantity(customer, cell.date, cell.quantity > 0 ? 0 : Math.max(1, cell.patternQuantity));

  const activate = (r: number, c: number, initial?: string) => {
    const customer = customers[r];
    const cell = views[r]?.cells[c];
    if (!customer || !cell) return;
    if (customer.type === 'household' && initial === undefined) void toggle(customer, cell);
    else
      setEditing({
        r,
        c,
        value: initial ?? (cell.quantity || cell.dailySlot ? String(cell.quantity) : ''),
        select: initial === undefined,
      });
  };

  const commitEdit = async () => {
    if (!editing) return;
    const { r, c, value } = editing;
    refocus.current = `${r}-${c}`;
    setEditing(null);
    const customer = customers[r];
    const cell = views[r]?.cells[c];
    if (!customer || !cell) return;
    const q = value.trim() === '' ? 0 : Number(value);
    if (!Number.isInteger(q) || q < 0) return;
    // 안 적은 칸은 들어갔다 나오기만 해도 그 값(0 포함)으로 적는다
    if (q !== cell.quantity || cell.unconfirmed) {
      await setQuantity(customer, cell.date, q, cell.dailySlot);
    }
  };

  const onCellKey = (e: KeyboardEvent<HTMLButtonElement>, r: number, c: number) => {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const mv = moves[e.key];
    if (mv) {
      e.preventDefault();
      moveFocus(r + mv[0], c + mv[1]);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      activate(r, c);
    } else if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      activate(r, c, e.key);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      const customer = customers[r];
      const cell = views[r]?.cells[c];
      if (customer && cell && cell.quantity > 0) {
        void setQuantity(customer, cell.date, 0, cell.dailySlot);
      }
    }
  };

  if (allActive.length === 0) {
    return (
      <Card className="flex flex-col items-center gap-4 px-6 py-14 text-center">
        <p className="m-0 text-lg">아직 등록한 고객이 없어요.</p>
        <Button variant="primary" onClick={onNewCustomer}>
          <UserPlus size={20} aria-hidden /> 첫 고객 등록하기
        </Button>
      </Card>
    );
  }

  const grand = views.reduce((s, v) => s + (v.result?.draft.total ?? 0), 0);

  return (
    <Card className="month-view flex min-h-0 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3">
        <label className="flex h-11 min-w-64 flex-1 basis-64 items-center gap-2 rounded-lg border border-solid border-zinc-200 bg-white px-3 text-zinc-500 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-zinc-950 sm:max-w-80">
          <Search size={18} aria-hidden />
          <input
            type="search"
            className="w-full border-0 bg-transparent p-0 text-[15px] text-zinc-950 outline-none"
            value={query}
            placeholder="고객 검색 (이름 · 전화번호 · 주소)"
            aria-label="월 표에서 고객 검색"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Segmented
          label="고객 종류"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: `전체 ${allActive.length}` },
            {
              value: 'household',
              label: `가정 ${allActive.filter((c) => c.type === 'household').length}`,
            },
            {
              value: 'company',
              label: `회사 ${allActive.filter((c) => c.type === 'company').length}`,
            },
          ]}
        />
        {anyDaily && (
          <label
            className={cn(
              'flex min-h-11 items-center gap-2 text-[15px] font-medium',
              missingTotal === 0 && !onlyMissing && 'text-zinc-400',
            )}
          >
            <input
              type="checkbox"
              className="size-[18px] accent-zinc-950"
              checked={onlyMissing}
              disabled={missingTotal === 0 && !onlyMissing}
              onChange={(e) => setOnlyMissing(e.target.checked)}
            />
            인원 미입력만{missingTotal > 0 ? ` (${missingTotal}일)` : ''}
          </label>
        )}
        <Button className="ml-auto" onClick={onNewCustomer}>
          <UserPlus size={18} aria-hidden /> 새 고객
        </Button>
      </div>
      {customers.length === 0 ? (
        <p className="m-0 px-4 py-10 text-center text-zinc-600">
          {query ? `'${query}'에 맞는 고객이 없어요.` : '여기에 맞는 고객이 없어요.'}
        </p>
      ) : (
        <div className="max-h-[62vh] min-h-0 overflow-auto">
          <table className="month-table">
            <thead>
              <tr>
                <th className="name-col">고객</th>
                {days.map((d) => {
                  const wd = dates.weekdayOf(d);
                  const sd = storeDays.get(d);
                  const hol = holidays.get(d);
                  return (
                    <th
                      key={d}
                      className={[
                        'day-head',
                        wd === 'sat' || wd === 'sun' ? 'weekend' : '',
                        hol ? 'holiday' : '',
                        d === today ? 'today' : '',
                        sd ? `store-${sd.kind}` : '',
                      ].join(' ')}
                    >
                      <button
                        onClick={() => onOpenStoreDay(d)}
                        title={`${dayLabel(d)}${hol ? ` ${hol}` : ''} — 눌러서 이날 가게 휴무 정하기`}
                      >
                        <span className="day-num">{Number(d.slice(8))}</span>
                        <span className="day-wd">{WEEKDAY_KO[wd]}</span>
                        {sd && (
                          <span className="day-mark">{sd.kind === 'closed' ? '쉼' : '옮김'}</span>
                        )}
                        {!sd && hol && <span className="day-mark hol">휴</span>}
                      </button>
                    </th>
                  );
                })}
                <th className="total-col">합계</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer, r) => {
                const v = views[r];
                if (!v) return null;
                const count = v.cells.reduce((s, c) => s + c.quantity, 0);
                const missing = missingCount(v);
                const daily = v.cells.some((c) => c.dailySlot);
                return (
                  <tr key={customer.id}>
                    <th className="name-col">
                      <button className="link" onClick={() => onOpenCustomer(customer.id)}>
                        {customer.name}
                      </button>
                      <span className="kind">
                        {customer.type === 'company' ? '회사' : '가정'}
                        {daily ? ' · 당일 주문' : ''}
                      </span>
                      {missing > 0 && <span className="missing-badge">미입력 {missing}일</span>}
                    </th>
                    {v.cells.map((cell, c) => {
                      const isEditing = editing?.r === r && editing.c === c;
                      const cls = [
                        'cell',
                        cell.overridden ? 'overridden' : '',
                        cell.closed ? 'closed' : '',
                        cell.movedIn ? 'moved' : '',
                        cell.movedOut ? 'moved-out' : '',
                        cell.date === today ? 'today' : '',
                        cell.unconfirmed && cell.date < today ? 'missing' : '',
                        cell.unconfirmed && cell.date === today ? 'due' : '',
                        cell.unconfirmed && cell.date > today ? 'later' : '',
                      ].join(' ');
                      return (
                        <td key={cell.date} className={cls}>
                          {isEditing ? (
                            <input
                              className="cell-input"
                              autoFocus
                              onFocus={(e) => {
                                const el = e.currentTarget;
                                if (editing.select) el.select();
                                else el.setSelectionRange(el.value.length, el.value.length);
                              }}
                              inputMode="numeric"
                              value={editing.value}
                              aria-label={`${customer.name} ${dayLabel(cell.date)} 수량`}
                              onChange={(e) =>
                                setEditing({
                                  r,
                                  c,
                                  value: e.target.value.replace(/[^0-9]/g, ''),
                                  select: false,
                                })
                              }
                              onKeyDown={(e) => {
                                // 저장은 onBlur 한 곳에서만 (Enter 후 blur로 두 번 저장되지 않게)
                                // preventDefault: Enter가 포커스를 돌려받은 칸 버튼을 다시 누르지 않게
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.currentTarget.blur();
                                }
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelEdit.current = true;
                                  e.currentTarget.blur();
                                }
                              }}
                              onBlur={() => {
                                if (cancelEdit.current) {
                                  cancelEdit.current = false;
                                  refocus.current = `${r}-${c}`;
                                  setEditing(null);
                                } else void commitEdit();
                              }}
                            />
                          ) : (
                            <button
                              ref={(el) => {
                                if (el) cellRefs.current.set(`${r}-${c}`, el);
                                else cellRefs.current.delete(`${r}-${c}`);
                              }}
                              tabIndex={focus.r === r && focus.c === c ? 0 : -1}
                              title={cell.reasons.join('\n')}
                              aria-label={`${customer.name} ${dayLabel(cell.date)}: ${
                                cell.unconfirmed ? '인원 미입력' : unitText(customer, cell.quantity)
                              }`}
                              onFocus={() => setFocus({ r, c })}
                              onClick={() => activate(r, c)}
                              onKeyDown={(e) => onCellKey(e, r, c)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setDialog({ customer, date: cell.date });
                              }}
                            >
                              {cell.unconfirmed && cell.date > today
                                ? ''
                                : cellText(customer, cell)}
                              {cell.warning && <span className="dot" aria-hidden />}
                            </button>
                          )}
                        </td>
                      );
                    })}
                    <td className="total-col">
                      {v.error ? (
                        <span className="warn small">{v.error}</span>
                      ) : (
                        <>
                          <span className="small">
                            {count}
                            {customer.unit_label}
                          </span>
                          <strong>{won(v.result?.draft.total ?? 0)}</strong>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th className="name-col">
                  {customers.length === allActive.length ? '합계 금액' : '보이는 고객 합계'}
                </th>
                <td colSpan={days.length} />
                <td className="total-col">
                  <strong>{won(grand)}</strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-zinc-200 px-4 py-3">
        <ul className="legend">
          <li>
            <span className="sw overridden" /> 이날만 바꾼 칸
          </li>
          <li>
            <span className="sw closed" /> 가게 휴무로 빠진 칸
          </li>
          <li>
            <span className="sw moved" /> 다른 날에서 옮겨 온 칸
          </li>
          <li>
            <span className="sw warn-dot" /> 확인이 필요한 칸
          </li>
          {anyDaily && (
            <li>
              <span className="sw missing" /> 인원 미입력 칸
            </li>
          )}
        </ul>
        <span className="text-sm text-zinc-600">
          {customers.length === allActive.length
            ? `고객 ${allActive.length}곳`
            : `${allActive.length}곳 중 ${customers.length}곳 표시`}
          {' · '}칸을 오른쪽 클릭하면 이날만 바꿀 수 있어요.
        </span>
      </div>
      {dialog && (
        <CellDialog customer={dialog.customer} date={dialog.date} onClose={() => setDialog(null)} />
      )}
    </Card>
  );
}
