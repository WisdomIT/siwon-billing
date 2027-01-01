/** 왼쪽: 할 일(안 낸 분, 공휴일 "쉬나요?", 확인할 칸) · 최근 바꾼 것. 고객 목록은 [고객 관리] 탭에 */
import type { YM } from '@siwon/engine';
import { ClipboardPen, History, ListTodo, TriangleAlert, Wallet } from 'lucide-react';
import { useMemo } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { missingEntries } from '../lib/daily';
import { dayLabel, shortDay, timeLabel, won } from '../lib/format';
import { receivables, summarizeReceivables } from '../lib/receivables';
import { holidaySuggestions, monthWarnings, recentChanges } from '../lib/suggest';

interface Props {
  month: YM;
  onOpenStoreDay: (date: string, mode?: 'closed' | 'normal') => void;
  onOpenPayments: () => void;
  /** 인분 적기 창을 그 날짜로 연다 */
  onOpenOrders: (date: string) => void;
}

export function Sidebar({ month, onOpenStoreDay, onOpenPayments, onOpenOrders }: Props) {
  const state = useData();
  const today = localClock().today;
  const suggestions = useMemo(() => holidaySuggestions(state, month), [state, month]);
  const warnings = useMemo(() => monthWarnings(state, month), [state, month]);
  const recent = useMemo(() => recentChanges(state), [state]);
  const missing = useMemo(() => missingEntries(state, today), [state, today]);
  const dueToday = missing.filter((m) => m.date === today);
  const overdue = missing.filter((m) => m.date < today);
  const overdueDays = new Set(overdue.map((m) => m.date)).size;
  const owed = useMemo(() => summarizeReceivables(receivables(state, today)), [state, today]);

  return (
    <aside className="sidebar">
      <section>
        <h3>
          <ListTodo size={20} aria-hidden className="icon" /> 할 일
        </h3>
        {dueToday.length > 0 && (
          <button className="todo todo-link" onClick={() => onOpenOrders(today)}>
            <ClipboardPen size={18} aria-hidden className="icon" />
            <span>
              오늘 인분 안 적은 곳 <strong>{dueToday.length}곳</strong>
            </span>
          </button>
        )}
        {overdue[0] && (
          <button className="todo todo-link urgent" onClick={() => onOpenOrders(overdue[0]!.date)}>
            <TriangleAlert size={18} aria-hidden className="icon" />
            <span>
              인분을 빠뜨린 날 <strong>{overdueDays}일</strong>
              <span className="muted small"> ({shortDay(overdue[0].date)}부터)</span>
            </span>
          </button>
        )}
        {owed.unpaidCount > 0 && (
          <button className="todo todo-link" onClick={onOpenPayments}>
            <Wallet size={18} aria-hidden className="icon" />
            <span>
              아직 안 낸 분 <strong>{owed.unpaidCount}명</strong>
              <span className="muted small"> (총 {won(owed.unpaidTotal)})</span>
            </span>
          </button>
        )}
        {owed.unpaidCount === 0 &&
          missing.length === 0 &&
          suggestions.length === 0 &&
          warnings.length === 0 && <p className="muted">확인할 것이 없어요.</p>}
        {suggestions.map((s) => (
          <div key={s.date} className="todo">
            <p>
              <strong>{dayLabel(s.date)}</strong> {s.name}인데 쉬나요?
              <span className="muted small"> (배달 {s.customers}곳)</span>
            </p>
            <div className="todo-actions">
              <button onClick={() => onOpenStoreDay(s.date, 'closed')}>쉬어요</button>
              <button onClick={() => onOpenStoreDay(s.date, 'normal')}>배달해요</button>
            </div>
          </div>
        ))}
        {warnings.map((w) => (
          <p key={`${w.customerId}-${w.date}`} className="todo warn-line">
            <TriangleAlert size={16} aria-hidden className="icon" /> {w.name}{' '}
            {dayLabel(w.date, false)}: {w.text}
          </p>
        ))}
      </section>

      <section>
        <h3>
          <History size={20} aria-hidden className="icon" /> 최근 바꾼 것
        </h3>
        {recent.length === 0 ? (
          <p className="muted">아직 없어요.</p>
        ) : (
          <ol className="recent">
            {recent.map((r) => (
              <li key={r.batchId}>
                <span>{r.summary}</span>
                <span className="muted small">{timeLabel(r.at, today)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </aside>
  );
}
