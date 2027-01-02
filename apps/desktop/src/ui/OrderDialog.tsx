/**
 * 인원 입력 창: 그날 인원을 입력해야 하는 곳을 한 줄씩. 숫자 → Enter로 다음 줄.
 * 비워 둔 줄은 그대로 '미입력'으로 남는다. 주문이 없던 곳은 0을 입력한다.
 * 여러 날이 밀려 있으면 오래된 날부터 차례로 넘어간다.
 */
import type { Command } from '@siwon/commands';
import { useEffect, useMemo, useRef, useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { entryCommand, missingEntries, orderSlotsOn } from '../lib/daily';
import { dayLabel, shortDay } from '../lib/format';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { DataTable, TableScroll, Td, Th } from '../components/ui/data-table';
import { cn } from '../lib/cn';
import { useApply } from './apply';
import { DateField } from './DateField';
import { Modal, ModalFooter } from './Modal';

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
    <Modal title="인원 입력" subtitle={dayLabel(date)} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="입력할 날짜">
        {shown.map(([d, n]) => (
          <button
            key={d}
            type="button"
            className={cn(
              'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-[15px] font-medium whitespace-nowrap',
              d === date
                ? 'border-zinc-950 bg-zinc-950 text-zinc-50 hover:bg-zinc-950'
                : 'border-zinc-200 bg-white text-zinc-950 hover:bg-zinc-100',
            )}
            aria-pressed={d === date}
            onClick={() => setDate(d)}
          >
            {d === today ? '오늘' : shortDay(d)}
            {n > 0 && (
              <span className={d === date ? 'text-zinc-300' : 'font-semibold text-alert'}>
                {n}곳
              </span>
            )}
          </button>
        ))}
        <DateField value={date} onChange={setDate} max={today} label="다른 날짜 선택" />
        {hidden > 0 && <span className="text-sm text-zinc-600">미입력 {hidden}일 더 있음</span>}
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
      ? `${one.customer.name} ${dayLabel(date, false)} 인원 ${Number(values[one.customer.id])}명`
      : `${dayLabel(date, false)} 인원 ${changed.length}곳 입력`;
    if (await apply(commands, summary)) onSaved(left > 0 ? [date] : otherMissingDates);
  };

  if (slots.length === 0) {
    return (
      <>
        <p className="m-0 text-zinc-600">{dayLabel(date)}에는 인원을 입력할 곳이 없어요.</p>
        <ModalFooter>
          <Button onClick={onClose}>닫기</Button>
        </ModalFooter>
      </>
    );
  }

  return (
    <>
      <p className="m-0 text-[15px] text-zinc-600">
        주문 인원을 입력하고 Enter를 누르면 다음 줄로 이동해요. 주문이 없던 곳은 0을 입력해 주세요.
      </p>
      <TableScroll maxHeight={380} className="rounded-lg border border-zinc-200">
        <DataTable>
          <thead>
            <tr>
              <Th className="w-[34%]">고객</Th>
              <Th className="w-[20%] text-right">이전 인원</Th>
              <Th className="w-[22%] text-right">주문 인원</Th>
              <Th className="w-[24%]" aria-label="빠른 입력" />
            </tr>
          </thead>
          <tbody>
            {slots.map((s, i) => {
              const id = s.customer.id;
              const ref = s.last ?? s.usualQuantity;
              const empty = (values[id] ?? '') === '';
              return (
                <tr key={id}>
                  <Td className="font-semibold">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {s.customer.name}
                      {empty && <Badge alert>미입력</Badge>}
                    </span>
                  </Td>
                  <Td className="text-right text-zinc-600">
                    {s.last === null ? `기본 ${s.usualQuantity}` : s.last}명
                  </Td>
                  <Td className="text-right">
                    <input
                      ref={(el) => {
                        if (el) inputs.current.set(i, el);
                        else inputs.current.delete(i);
                      }}
                      {...(i === 0 && { 'data-autofocus': true })}
                      className={cn(
                        'h-11 w-24 rounded-lg border border-solid bg-white px-3 text-right text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-950',
                        empty ? 'border-alert' : 'border-zinc-200',
                      )}
                      inputMode="numeric"
                      value={values[id] ?? ''}
                      placeholder="미입력"
                      aria-label={`${s.customer.name} 주문 인원`}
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
                  </Td>
                  <Td className="text-right">
                    <Button
                      size="sm"
                      onClick={() => setValues((v) => ({ ...v, [id]: String(ref) }))}
                      title={`${ref}명 입력`}
                    >
                      {s.last === null ? '기본 인원 적용' : '이전 인원 적용'}
                    </Button>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      </TableScroll>
      <ModalFooter>
        <Button
          variant="primary"
          ref={saveRef}
          disabled={changed.length === 0}
          onClick={() => void save()}
        >
          {changed.length > 0 ? `${changed.length}곳 적용` : '적용'}
        </Button>
        <Button onClick={onClose}>닫기</Button>
        <span className="mr-auto text-sm text-zinc-600">
          {slots.length}곳 중 {slots.length - left}곳 입력{left > 0 ? ` · 미입력 ${left}곳` : ''}
        </span>
      </ModalFooter>
    </>
  );
}
