/**
 * 가게 일정 (날짜 머리 클릭 / 할 일 [다른 날로]) — BILLING_LOGIC §5
 * 1) 이날 쉬나요? 쉬어요 / 평소대로 배달해요
 * 2) 쉬는 날 배달: 모든 집 한꺼번에 [안 받음][전날][다음날][다른 날], 그 아래 집마다 다르게
 * 기본과 다른 집만 예외로 저장된다(StoreDayException).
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
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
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

  // 그날 원래 배달이 있는 집 (가게 일정이 없었다면)
  const plain = useMemo(() => withoutStoreDay(state, date), [state, date]);
  const delivering = useMemo(
    () =>
      state.customers
        .filter((c) => !c.archived_at)
        .map((c) => ({ c, qty: qtyOn(plain, c.id, date) }))
        .filter((x) => x.qty > 0)
        .sort((a, b) => a.c.name.localeCompare(b.c.name, 'ko')),
    [state.customers, plain, date],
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
      summary = `${label} 가게 일정 지우기`;
    }
    // 공휴일이면 "쉬나요?" 질문도 함께 닫는다
    const dismissed = getSetting(state, 'dismissed_holidays').split(',').filter(Boolean);
    if (holiday && !dismissed.includes(date)) {
      commands.push({
        type: 'settings.update',
        key: 'dismissed_holidays',
        value: [...dismissed, date].join(','),
      });
      summary = `${label} ${holiday.name} 평소대로 배달`;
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
        ? `${label} 가게 쉼`
        : `${label} 배달을 ${dayLabel(baseTo, false)}로 옮김`) +
      (exceptions.length ? ` (집마다 다르게 ${exceptions.length}곳)` : '');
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
  const defaultText = base === 'move' ? `모두와 같이 ${dayShort(baseTo)}` : '모두와 같이 (안 받음)';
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
  const shown = delivering.filter(({ c }) => matchesCustomer(c, query));

  const rowFor = (c: CustomerRow, qty: number) => {
    const ch = choiceOf(c.id);
    const eff = effective(ch);
    const existing = eff.kind === 'move' ? qtyOn(plain, c.id, eff.to) : 0;
    const isTo = (to: string) => ch.kind === 'move' && ch.to === to;
    return (
      <li key={c.id} className={ch.kind === 'default' ? 'sd-row' : 'sd-row changed'}>
        <div className="sd-who">
          <strong>{c.name}</strong>
          <span className="muted small">
            {c.type === 'company' ? '회사' : '가정'} · {unitText(c, qty)}
          </span>
        </div>
        <div className="segmented sd-choices" role="group" aria-label={`${c.name} 받는 날`}>
          <button
            className={ch.kind === 'default' ? 'on' : ''}
            aria-pressed={ch.kind === 'default'}
            onClick={() => setChoice(c.id, { kind: 'default' })}
          >
            {defaultText}
          </button>
          {base !== 'closed' && (
            <button
              className={ch.kind === 'skip' ? 'on' : ''}
              aria-pressed={ch.kind === 'skip'}
              onClick={() => setChoice(c.id, { kind: 'skip' })}
            >
              안 받음
            </button>
          )}
          {!(base === 'move' && baseTo === prev) && (
            <button
              className={isTo(prev) ? 'on' : ''}
              aria-pressed={isTo(prev)}
              onClick={() => setChoice(c.id, { kind: 'move', to: prev })}
            >
              전날 {dayShort(prev)}
            </button>
          )}
          {!(base === 'move' && baseTo === next) && (
            <button
              className={isTo(next) ? 'on' : ''}
              aria-pressed={isTo(next)}
              onClick={() => setChoice(c.id, { kind: 'move', to: next })}
            >
              다음날 {dayShort(next)}
            </button>
          )}
        </div>
        <DateField
          value={ch.kind === 'move' && ch.to !== prev && ch.to !== next ? ch.to : ''}
          min={dates.addDays(date, -14)}
          max={dates.addDays(date, 14)}
          placeholder="다른 날 고르기"
          label={`${c.name} 받을 날짜`}
          onChange={(to) => setChoice(c.id, { kind: 'move', to })}
        />
        {existing > 0 && eff.kind === 'move' && (
          <span className="small warn-text">
            {dayShort(eff.to)}에 원래 배달이 있어 합쳐져요 ({unitText(c, qty + existing)})
          </span>
        )}
      </li>
    );
  };

  return (
    <Modal
      title={`${dayLabel(date)} 가게 일정${holiday ? ` · ${holiday.name}` : ''}`}
      onClose={onClose}
      wide
      actions={
        <>
          <button
            className="primary"
            onClick={() => void submit()}
            disabled={result !== null && 'message' in result}
          >
            적용
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <div className="step">
        <strong>1. 이날 쉬나요?</strong>
        <div className="segmented big" role="group" aria-label="이날 쉬나요">
          <button
            className={base !== 'normal' ? 'on' : ''}
            aria-pressed={base !== 'normal'}
            onClick={() => base === 'normal' && setBase('closed')}
          >
            쉬어요
          </button>
          <button
            className={base === 'normal' ? 'on' : ''}
            aria-pressed={base === 'normal'}
            onClick={() => setBase('normal')}
          >
            평소대로 배달해요
          </button>
        </div>
      </div>

      {base !== 'normal' && (
        <>
          <div className="step">
            <strong>2. 쉬는 날 배달은 어떻게 할까요?</strong>
            <div className="all-row">
              <span className="muted">모든 집 한꺼번에</span>
              <div className="segmented sd-choices" role="group" aria-label="모든 집 받는 날">
                <button
                  className={allIs(null) ? 'on' : ''}
                  aria-pressed={allIs(null)}
                  onClick={() => setAll(null)}
                >
                  안 받음
                </button>
                <button
                  className={allIs(prev) ? 'on' : ''}
                  aria-pressed={allIs(prev)}
                  onClick={() => setAll(prev)}
                >
                  전날 {dayShort(prev)}
                </button>
                <button
                  className={allIs(next) ? 'on' : ''}
                  aria-pressed={allIs(next)}
                  onClick={() => setAll(next)}
                >
                  다음날 {dayShort(next)}
                </button>
              </div>
              <DateField
                value={base === 'move' && baseTo !== prev && baseTo !== next ? baseTo : ''}
                min={dates.addDays(date, -14)}
                max={dates.addDays(date, 14)}
                placeholder="다른 날 고르기"
                label="모든 집 받을 날짜"
                onChange={(to) => setAll(to)}
              />
            </div>
            <p className="muted small">아래에서 집마다 다르게 고를 수도 있어요.</p>
            <p className="muted small">
              이날 배달이 있는 {delivering.length}곳 · 안 받음 {counts.skip}곳 · 다른 날{' '}
              {counts.move}곳
            </p>
            {delivering.length > 8 && (
              <label className="search">
                <Search size={18} aria-hidden />
                <input
                  type="search"
                  value={query}
                  placeholder="집 찾기"
                  aria-label="이날 배달이 있는 집 찾기"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            {delivering.length === 0 ? (
              <p className="muted">이날 배달이 있는 집이 없어요.</p>
            ) : (
              <ul className="sd-list">{shown.map(({ c, qty }) => rowFor(c, qty))}</ul>
            )}
          </div>
          <div className="form-grid">
            <label className="span2">
              영수증에 보일 말
              <input value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} />
            </label>
            <label className="span2">
              메모 (화면에만 보여요)
              <input value={memo} onChange={(e) => setMemo(e.target.value)} />
            </label>
          </div>
        </>
      )}
      {base === 'normal' && (
        <p className="muted">한 집만 이날 빼거나 넣으려면 월 표에서 그 집의 칸을 누르세요.</p>
      )}

      <div className="preview-box">
        <strong>미리보기</strong>
        {result && 'message' in result ? (
          <Notice>{result.message}</Notice>
        ) : lines.length ? (
          <ul className="impact-list scroll">
            {lines.map((l) => (
              <li key={`${l.customerId}-${l.month}`}>{l.text}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">바뀌는 배달이 없어요.</p>
        )}
      </div>
    </Modal>
  );
}
