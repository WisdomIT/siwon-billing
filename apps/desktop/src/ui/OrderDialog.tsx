/**
 * 인분 적기 창: 그날 인분을 받아 적어야 하는 곳을 한 줄씩. 숫자 → Enter로 다음 줄.
 * 비워 둔 줄은 그대로 '안 적음'으로 남는다. 주문이 없던 곳은 0을 적는다.
 */
import type { Command } from '@siwon/commands';
import { useEffect, useMemo, useRef, useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { entryCommand, missingEntries, orderSlotsOn } from '../lib/daily';
import { dayLabel, shortDay } from '../lib/format';
import { useApply } from './apply';
import { DateField } from './DateField';
import { Modal } from './Modal';

interface Props {
  initialDate: string;
  onClose: () => void;
}

export function OrderDialog({ initialDate, onClose }: Props) {
  const state = useData();
  const today = localClock().today;
  const [date, setDate] = useState(initialDate);
  const missing = useMemo(() => missingEntries(state, today), [state, today]);
  // 빠뜨린 날짜(오래된 순) + 오늘
  const chips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of missing) counts.set(m.date, (counts.get(m.date) ?? 0) + 1);
    if (!counts.has(today)) counts.set(today, 0);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [missing, today]);
  // 오래된 날부터 차례로 적는다. 많으면 앞의 7일과 오늘만 보여 준다
  const MAX = 7;
  const past = chips.filter(([d]) => d !== today);
  const shown = [...past.slice(0, MAX), ...chips.filter(([d]) => d === today)];
  const hidden = past.length - Math.min(past.length, MAX);

  return (
    <Modal title="인분 적기" onClose={onClose} wide>
      <div className="order-dates" role="group" aria-label="적을 날짜">
        {shown.map(([d, n]) => (
          <button
            key={d}
            className={['chip', d === date ? 'on' : '', n > 0 ? 'miss' : ''].join(' ')}
            aria-pressed={d === date}
            onClick={() => setDate(d)}
          >
            {d === today ? '오늘' : shortDay(d)}
            {n > 0 ? ` · ${n}곳` : ''}
          </button>
        ))}
        <DateField value={date} onChange={setDate} max={today} label="다른 날짜 고르기" />
        {hidden > 0 && <span className="muted small">빠뜨린 날이 {hidden}일 더 있어요</span>}
      </div>
      <OrderForm
        key={date}
        date={date}
        onClose={onClose}
        onSaved={(left) => {
          // 이 날에 안 적은 곳이 남았으면 그대로 두고, 다 적었으면 빠뜨린 다른 날로. 없으면 닫는다
          if (left.includes(date)) return;
          const next = left[0];
          if (next) setDate(next);
          else onClose();
        }}
        otherMissingDates={[...new Set(missing.map((m) => m.date))].filter((d) => d !== date)}
      />
    </Modal>
  );
}

function OrderForm({
  date,
  onClose,
  onSaved,
  otherMissingDates,
}: {
  date: string;
  onClose: () => void;
  onSaved: (left: string[]) => void;
  otherMissingDates: string[];
}) {
  const state = useData();
  const { apply } = useApply();
  const slots = useMemo(() => orderSlotsOn(state, date), [state, date]);
  const [values, setValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      slots.map((s) => [s.customer.id, s.entered === null ? '' : String(s.entered)]),
    ),
  );
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const saveRef = useRef<HTMLButtonElement>(null);
  // 날짜를 바꾸면 첫 칸으로 (창이 처음 열릴 때는 Modal이 data-autofocus로 잡아 준다)
  useEffect(() => {
    inputs.current.get(0)?.focus();
  }, []);

  const changed = slots.filter((s) => {
    const v = values[s.customer.id] ?? '';
    return v !== '' && Number(v) !== s.entered;
  });
  const left = slots.filter((s) => (values[s.customer.id] ?? '') === '').length;

  const save = async () => {
    const commands: Command[] = changed.map((s) =>
      entryCommand(state, s.customer.id, date, Number(values[s.customer.id])),
    );
    if (!commands.length) return;
    const one = changed.length === 1 ? changed[0] : undefined;
    const summary = one
      ? `${one.customer.name} ${dayLabel(date, false)} ${Number(values[one.customer.id])}${one.customer.unit_label}`
      : `${dayLabel(date, false)} 인분 ${changed.length}곳 적음`;
    if (await apply(commands, summary)) onSaved(left > 0 ? [date] : otherMissingDates);
  };

  if (slots.length === 0) {
    return (
      <>
        <p className="muted">{dayLabel(date)}에는 인분을 적을 곳이 없어요.</p>
        <div className="actions">
          <button onClick={onClose}>닫기</button>
        </div>
      </>
    );
  }

  return (
    <>
      <p className="muted">
        {dayLabel(date)} · 받은 인분을 적고 Enter를 누르면 다음 줄로 가요. 주문이 없던 곳은 0을 적어
        주세요.
      </p>
      <table className="order-table">
        <thead>
          <tr>
            <th>고객</th>
            <th className="num">지난번</th>
            <th className="num">받은 인분</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {slots.map((s, i) => {
            const id = s.customer.id;
            const ref = s.last ?? s.usualQuantity;
            return (
              <tr key={id} className={(values[id] ?? '') === '' ? 'todo-row' : ''}>
                <th scope="row">{s.customer.name}</th>
                <td className="num muted">
                  {s.last === null ? `보통 ${s.usualQuantity}` : s.last}
                  {s.customer.unit_label}
                </td>
                <td className="num">
                  <input
                    ref={(el) => {
                      if (el) inputs.current.set(i, el);
                      else inputs.current.delete(i);
                    }}
                    {...(i === 0 && { 'data-autofocus': true })}
                    inputMode="numeric"
                    value={values[id] ?? ''}
                    placeholder="안 적음"
                    aria-label={`${s.customer.name} 받은 ${s.customer.unit_label}`}
                    onChange={(e) =>
                      setValues((v) => ({
                        ...v,
                        [id]: e.target.value.replace(/[^0-9]/g, '').slice(0, 5),
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      const next = inputs.current.get(i + 1);
                      if (next) {
                        next.focus();
                        next.select();
                      } else saveRef.current?.focus();
                    }}
                  />
                </td>
                <td>
                  <button
                    onClick={() => setValues((v) => ({ ...v, [id]: String(ref) }))}
                    title={`${ref}${s.customer.unit_label}으로 채우기`}
                  >
                    {s.last === null ? '보통대로' : '지난번과 같게'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="actions">
        <button
          className="primary"
          ref={saveRef}
          disabled={changed.length === 0}
          onClick={() => void save()}
        >
          {changed.length > 0 ? `${changed.length}곳 적기` : '적기'}
        </button>
        <button onClick={onClose}>닫기</button>
        {left > 0 && <span className="muted small">아직 안 적은 곳 {left}곳</span>}
      </div>
    </>
  );
}
