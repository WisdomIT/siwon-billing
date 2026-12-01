/** 왼쪽: 할 일(공휴일 "쉬나요?", 확인할 칸) · 최근 바꾼 것. 고객 목록은 [고객 관리] 탭에 */
import type { YM } from '@siwon/engine';
import { History, ListTodo, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, timeLabel } from '../lib/format';
import { holidaySuggestions, monthWarnings, recentChanges } from '../lib/suggest';

interface Props {
  month: YM;
  onOpenStoreDay: (date: string, mode?: 'closed' | 'normal') => void;
}

export function Sidebar({ month, onOpenStoreDay }: Props) {
  const state = useData();
  const today = localClock().today;
  const suggestions = useMemo(() => holidaySuggestions(state, month), [state, month]);
  const warnings = useMemo(() => monthWarnings(state, month), [state, month]);
  const recent = useMemo(() => recentChanges(state), [state]);

  return (
    <aside className="sidebar">
      <section>
        <h3>
          <ListTodo size={20} aria-hidden className="icon" /> 할 일
        </h3>
        {suggestions.length === 0 && warnings.length === 0 && (
          <p className="muted">확인할 것이 없어요.</p>
        )}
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
