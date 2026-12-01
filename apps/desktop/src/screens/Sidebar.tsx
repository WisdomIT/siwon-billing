/** 왼쪽: 할 일(공휴일 "쉬나요?", 확인할 칸) · 최근 바꾼 것. 고객 목록은 [고객 관리] 탭에 */
import { getSetting } from '@siwon/commands';
import type { YM } from '@siwon/engine';
import { History, ListTodo, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, timeLabel } from '../lib/format';
import { holidaySuggestions, monthWarnings, recentChanges } from '../lib/suggest';
import { useApply } from '../ui/apply';

interface Props {
  month: YM;
  onOpenStoreDay: (date: string, mode?: 'move') => void;
}

export function Sidebar({ month, onOpenStoreDay }: Props) {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const suggestions = useMemo(() => holidaySuggestions(state, month), [state, month]);
  const warnings = useMemo(() => monthWarnings(state, month), [state, month]);
  const recent = useMemo(() => recentChanges(state), [state]);

  const closeOn = (date: string, name: string) =>
    apply(
      [{ type: 'storeDay.set', date, kind: 'closed', publicNote: `${name} 휴무` }],
      `${dayLabel(date, false)} ${name} 가게 쉼`,
    );
  const deliverOn = (date: string, name: string) => {
    const list = getSetting(state, 'dismissed_holidays').split(',').filter(Boolean);
    return apply(
      [{ type: 'settings.update', key: 'dismissed_holidays', value: [...list, date].join(',') }],
      `${dayLabel(date, false)} ${name} 평소대로 배달`,
    );
  };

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
              <button onClick={() => void closeOn(s.date, s.name)}>쉬어요</button>
              <button onClick={() => onOpenStoreDay(s.date, 'move')}>다른 날로</button>
              <button onClick={() => void deliverOn(s.date, s.name)}>배달해요</button>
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
