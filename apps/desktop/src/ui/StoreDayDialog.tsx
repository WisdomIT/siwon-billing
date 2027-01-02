/**
 * 가게 휴무 (날짜 머리 클릭 / 확인 필요의 [쉬어요]) — BILLING_LOGIC §5
 * 1) 이날 쉬나요? 쉬어요 / 배달해요
 * 2) 쉬는 날 배달: 모든 고객 한꺼번에 [배달하지 않음][전날][다음날][다른 날]
 * 3) 이 고객만 다르게: 기본은 접혀 있고, 펼치면 검색·분류와 고정 높이 목록이 나온다
 * 모두와 다른 고객만 예외로 저장된다(StoreDayException).
 */
import {
  computeMonth,
  getSetting,
  type Command,
  type CustomerRow,
  type DbState,
  type StoreDayExceptionInput,
} from '@siwon/commands';
import { dates } from '@siwon/engine';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Segmented } from '../components/ui/segmented';
import { cn } from '../lib/cn';
import { dataStore } from '../data/dataStore';
import { useData } from '../data/useData';
import { unitText } from '../lib/cells';
import { dayLabel, shortDay, WEEKDAY_KO } from '../lib/format';
import { impactLines } from '../lib/impact';
import { matchesCustomer } from '../screens/Customers';
import { useApply } from './apply';
import { DateField } from './DateField';
import { Modal } from './Modal';
import { Notice } from './Notice';

type Base = 'closed' | 'move' | 'normal';
type Choice = { kind: 'default' } | { kind: 'skip' } | { kind: 'move'; to: string };

interface Props {
  date: string;
  /** 처음 고를 선택지 (할 일의 [쉬어요] → 'closed', [배달해요] → 'normal') */
  initialMode?: 'closed' | 'normal';
  onClose: () => void;
}

/** 이 날짜의 가게 일정·예외를 뺀 상태 = "원래 배달" */
function withoutStoreDay(state: DbState, date: string): DbState {
  return {
    ...state,
    store_days: state.store_days.filter((s) => s.date !== date),
    store_day_exceptions: state.store_day_exceptions.filter((e) => e.date !== date),
  };
}

function qtyOn(state: DbState, customerId: number, d: string): number {
  try {
    return (
      computeMonth(state, customerId, dates.monthOf(d)).calendar.days.find((x) => x.date === d)
        ?.quantity ?? 0
    );
  } catch {
    return 0;
  }
}

function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'h-9 cursor-pointer rounded-md border px-3 text-sm font-medium whitespace-nowrap',
        on
          ? 'border-zinc-950 bg-zinc-950 text-zinc-50 hover:bg-zinc-950'
          : 'border-zinc-200 bg-white text-zinc-950 hover:bg-zinc-100',
      )}
    >
      {children}
    </button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-[15px] font-semibold">{label}</span>
      {children}
    </div>
  );
}

const dayShort = (d: string) => `${shortDay(d)}(${WEEKDAY_KO[dates.weekdayOf(d)]})`;

export function StoreDayDialog({ date, initialMode, onClose }: Props) {
  const state = useData();
  const { apply, preview } = useApply();
  const current = state.store_days.find((s) => s.date === date);
  const holiday = state.holidays.find((h) => h.date === date);
  const prev = dates.addDays(date, -1);
  const next = dates.addDays(date, 1);

  const [base, setBase] = useState<Base>(current?.kind ?? initialMode ?? 'closed');
  const [baseTo, setBaseTo] = useState(current?.move_to ?? prev);
  const [choices, setChoices] = useState<Map<number, Choice>>(() => {
    const m = new Map<number, Choice>();
    for (const e of state.store_day_exceptions.filter((x) => x.date === date)) {
      m.set(
        e.customer_id,
        e.action === 'skip' ? { kind: 'skip' } : { kind: 'move', to: e.move_to ?? next },
      );
    }
    return m;
  });
  const [note, setNote] = useState(
    current?.public_note ?? (holiday ? `${holiday.name} 휴무` : '가게 휴무'),
  );
  const [memo, setMemo] = useState(current?.internal_memo ?? '');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | 'household' | 'company'>('all');
  // 이미 다르게 정한 고객이 있으면 펼쳐서 보여 준다
  const [open, setOpen] = useState(() => choices.size > 0);
  // 다르게 정한 고객을 위로. 누를 때마다 줄이 움직이지 않게 창을 열 때의 순서로 고정한다
  const [pinned] = useState(() => new Set(choices.keys()));

  // 그날 원래 배달이 있는 집 (가게 일정이 없었다면)
  const plain = useMemo(() => withoutStoreDay(state, date), [state, date]);
  const delivering = useMemo(
    () =>
      state.customers
        .filter((c) => !c.archived_at)
        .map((c) => ({ c, qty: qtyOn(plain, c.id, date) }))
        .filter((x) => x.qty > 0)
        .sort(
          (a, b) =>
            Number(pinned.has(b.c.id)) - Number(pinned.has(a.c.id)) ||
            a.c.name.localeCompare(b.c.name, 'ko'),
        ),
    [state.customers, plain, date, pinned],
  );

  const choiceOf = (id: number): Choice => choices.get(id) ?? { kind: 'default' };
  const setChoice = (id: number, c: Choice) =>
    setChoices((m) => {
      const n = new Map(m);
      if (c.kind === 'default') n.delete(id);
      else n.set(id, c);
      return n;
    });

  const label = dayLabel(date, false);
  const commands: Command[] = [];
  let summary = '';
  if (base === 'normal') {
    if (current) {
      commands.push({ type: 'storeDay.clear', date });
      summary = `${label} 가게 휴무 취소`;
    }
    // 공휴일이면 "쉬나요?" 질문도 함께 닫는다
    const dismissed = getSetting(state, 'dismissed_holidays').split(',').filter(Boolean);
    if (holiday && !dismissed.includes(date)) {
      commands.push({
        type: 'settings.update',
        key: 'dismissed_holidays',
        value: [...dismissed, date].join(','),
      });
      summary = `${label} ${holiday.name} 배달`;
    }
  } else {
    const exceptions: StoreDayExceptionInput[] = [];
    for (const [customerId, c] of choices) {
      if (c.kind === 'skip') exceptions.push({ customerId, action: 'skip' });
      if (c.kind === 'move') exceptions.push({ customerId, action: 'move', moveTo: c.to });
    }
    commands.push({
      type: 'storeDay.set',
      date,
      kind: base,
      ...(base === 'move' && { moveTo: baseTo }),
      ...(note.trim() && { publicNote: note }),
      ...(memo.trim() && { internalMemo: memo }),
      ...(exceptions.length && { exceptions }),
    });
    summary =
      (base === 'closed'
        ? `${label} 가게 휴무`
        : `${label} 배달을 ${dayLabel(baseTo, false)}로 옮김`) +
      (exceptions.length ? ` (고객별로 다르게 ${exceptions.length}곳)` : '');
  }

  const result = commands.length ? preview(commands, summary) : null;
  const lines = result && 'prepared' in result ? impactLines(dataStore.state, result.prepared) : [];

  const submit = async () => {
    if (!commands.length) return onClose();
    if (await apply(commands, summary)) onClose();
  };

  /** 이 집이 결국 어떻게 받는지 */
  const effective = (c: Choice): { kind: 'skip' } | { kind: 'move'; to: string } =>
    c.kind === 'default' ? (base === 'move' ? { kind: 'move', to: baseTo } : { kind: 'skip' }) : c;
  const defaultText = base === 'move' ? `모두와 같이 ${dayShort(baseTo)}` : '모두와 같이';
  /** 모든 집 한꺼번에: 안 받음 / 날짜로 옮김 */
  const setAll = (to: string | null) => {
    if (to === null) setBase('closed');
    else {
      setBase('move');
      setBaseTo(to);
    }
  };
  const allIs = (to: string | null) =>
    to === null ? base === 'closed' : base === 'move' && baseTo === to;

  const counts = { skip: 0, move: 0 };
  for (const { c } of delivering) counts[effective(choiceOf(c.id)).kind] += 1;
  const shown = delivering.filter(
    ({ c }) => (kind === 'all' || c.type === kind) && matchesCustomer(c, query),
  );
  const different = delivering.filter(({ c }) => choices.has(c.id));
  const baseText = base === 'move' ? dayShort(baseTo) : '배달하지 않음';

  const rowFor = (c: CustomerRow, qty: number) => {
    const ch = choiceOf(c.id);
    const eff = effective(ch);
    const existing = eff.kind === 'move' ? qtyOn(plain, c.id, eff.to) : 0;
    const isTo = (to: string) => ch.kind === 'move' && ch.to === to;
    return (
      <li
        key={c.id}
        className={cn(
          'flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-200 px-3 py-2.5 first:border-t-0',
          ch.kind !== 'default' && 'bg-zinc-50',
        )}
      >
        <div className="min-w-32 flex-1">
          <div className="font-semibold">{c.name}</div>
          <div className="text-sm text-zinc-600">
            {c.type === 'company' ? '회사' : '가정'} · {unitText(c, qty)}
          </div>
        </div>
        <div
          className="flex flex-wrap items-center justify-end gap-1.5"
          role="group"
          aria-label={`${c.name} 배달`}
        >
          <Pill on={ch.kind === 'default'} onClick={() => setChoice(c.id, { kind: 'default' })}>
            {defaultText}
          </Pill>
          {base !== 'closed' && (
            <Pill on={ch.kind === 'skip'} onClick={() => setChoice(c.id, { kind: 'skip' })}>
              안 받음
            </Pill>
          )}
          {!(base === 'move' && baseTo === prev) && (
            <Pill on={isTo(prev)} onClick={() => setChoice(c.id, { kind: 'move', to: prev })}>
              전날 {dayShort(prev)}
            </Pill>
          )}
          {!(base === 'move' && baseTo === next) && (
            <Pill on={isTo(next)} onClick={() => setChoice(c.id, { kind: 'move', to: next })}>
              다음날 {dayShort(next)}
            </Pill>
          )}
          <DateField
            value={ch.kind === 'move' && ch.to !== prev && ch.to !== next ? ch.to : ''}
            min={dates.addDays(date, -14)}
            max={dates.addDays(date, 14)}
            placeholder="다른 날 선택"
            label={`${c.name} 배달할 날짜`}
            onChange={(to) => setChoice(c.id, { kind: 'move', to })}
          />
        </div>
        {existing > 0 && eff.kind === 'move' && (
          <span className="basis-full text-sm text-zinc-700">
            {dayShort(eff.to)}에 원래 배달이 있어 합쳐져요 ({unitText(c, qty + existing)})
          </span>
        )}
      </li>
    );
  };

  return (
    <Modal
      title={`가게 휴무 · ${dayLabel(date)}${holiday ? ` ${holiday.name}` : ''}`}
      subtitle={`이날 배달이 있는 고객 ${delivering.length}곳`}
      onClose={onClose}
      wide
      actions={
        <>
          <Button
            variant="primary"
            onClick={() => void submit()}
            disabled={result !== null && 'message' in result}
          >
            적용
          </Button>
          <Button onClick={onClose}>취소</Button>
        </>
      }
    >
      <Group label="이날 쉬나요?">
        <Segmented
          label="이날 쉬나요?"
          className="self-start"
          value={base === 'normal' ? 'normal' : 'closed'}
          onChange={(v) => {
            if (v === 'normal') setBase('normal');
            else if (base === 'normal') setBase('closed');
          }}
          options={[
            { value: 'closed', label: '쉬어요' },
            { value: 'normal', label: '배달해요' },
          ]}
        />
      </Group>

      {base !== 'normal' && (
        <>
          <Group label="쉬는 날 배달 (모든 고객)">
            <div className="flex flex-wrap items-center gap-1.5">
              <Pill on={allIs(null)} onClick={() => setAll(null)}>
                배달하지 않음
              </Pill>
              <Pill on={allIs(prev)} onClick={() => setAll(prev)}>
                전날 {dayShort(prev)}
              </Pill>
              <Pill on={allIs(next)} onClick={() => setAll(next)}>
                다음날 {dayShort(next)}
              </Pill>
              <DateField
                value={base === 'move' && baseTo !== prev && baseTo !== next ? baseTo : ''}
                min={dates.addDays(date, -14)}
                max={dates.addDays(date, 14)}
                placeholder="다른 날 선택"
                label="모든 고객 배달할 날짜"
                onChange={(to) => setAll(to)}
              />
            </div>
          </Group>

          {delivering.length === 0 ? (
            <p className="m-0 text-zinc-600">이날 배달이 있는 고객이 없어요.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-zinc-200">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="flex min-h-12 w-full cursor-pointer flex-wrap items-center gap-2.5 rounded-none border-0 bg-white px-3.5 py-2 text-left text-[15px] hover:bg-zinc-50"
              >
                {open ? (
                  <ChevronDown size={18} aria-hidden />
                ) : (
                  <ChevronRight size={18} aria-hidden />
                )}
                <span className="font-semibold">이 고객만 다르게</span>
                <Badge>{different.length}곳</Badge>
                <span className="ml-auto text-sm text-zinc-600">
                  {different.length === 0
                    ? `${delivering.length}곳 모두 ${baseText}`
                    : `${different
                        .slice(0, 3)
                        .map(({ c }) => c.name)
                        .join(
                          ' · ',
                        )}${different.length > 3 ? ` 외 ${different.length - 3}곳` : ''}`}
                </span>
              </button>
              {open && (
                <>
                  <div className="flex flex-wrap items-center gap-2.5 border-t border-zinc-200 px-3 py-2.5">
                    <label className="flex h-10 min-w-48 flex-1 items-center gap-2 rounded-lg border border-solid border-zinc-200 px-3 text-zinc-500 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-zinc-950">
                      <Search size={18} aria-hidden />
                      <input
                        type="search"
                        className="w-full border-0 bg-transparent p-0 text-[15px] text-zinc-950 outline-none"
                        value={query}
                        placeholder="고객 검색"
                        aria-label="이날 배달이 있는 고객 검색"
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <Segmented
                      label="고객 종류"
                      value={kind}
                      onChange={setKind}
                      options={[
                        { value: 'all', label: `전체 ${delivering.length}` },
                        {
                          value: 'household',
                          label: `가정 ${delivering.filter(({ c }) => c.type === 'household').length}`,
                        },
                        {
                          value: 'company',
                          label: `회사 ${delivering.filter(({ c }) => c.type === 'company').length}`,
                        },
                      ]}
                    />
                  </div>
                  {shown.length === 0 ? (
                    <p className="m-0 border-t border-zinc-200 px-3 py-4 text-zinc-600">
                      여기에 맞는 고객이 없어요.
                    </p>
                  ) : (
                    <ul className="m-0 max-h-80 list-none overflow-y-auto border-t border-zinc-200 p-0">
                      {shown.map(({ c, qty }) => rowFor(c, qty))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
            영수증에 표시할 문구
            <Input value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
            메모
            <Input value={memo} onChange={(e) => setMemo(e.target.value)} />
            <small className="text-sm font-normal text-zinc-600">영수증에는 표시되지 않아요.</small>
          </label>
        </>
      )}
      {base === 'normal' && (
        <p className="m-0 text-zinc-600">
          한 고객만 이날 빼거나 넣으려면 월 표에서 그 고객의 칸을 누르세요.
        </p>
      )}

      <div className="rounded-lg bg-zinc-100 px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
          <strong>바뀌는 내용</strong>
          {base !== 'normal' && delivering.length > 0 && (
            <span className="text-zinc-700">
              다른 날로 {counts.move}곳 · 배달하지 않음 {counts.skip}곳
            </span>
          )}
        </div>
        {result && 'message' in result ? (
          <Notice>{result.message}</Notice>
        ) : lines.length ? (
          <ul className="m-0 mt-2 max-h-40 list-disc overflow-y-auto pl-5 text-[15px]">
            {lines.map((l) => (
              <li key={`${l.customerId}-${l.month}`}>{l.text}</li>
            ))}
          </ul>
        ) : (
          <p className="m-0 mt-1 text-[15px] text-zinc-600">바뀌는 배달이 없어요.</p>
        )}
      </div>
    </Modal>
  );
}
