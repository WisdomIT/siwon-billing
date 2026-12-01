import { getSetting } from '@siwon/commands';
import type { YM } from '@siwon/engine';
import { useMemo, useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, timeLabel } from '../lib/format';
import { holidaySuggestions, monthWarnings, recentChanges } from '../lib/suggest';
import { useApply } from '../ui/apply';
import { activeCustomers } from './MonthTable';

interface Props {
  month: YM;
  selectedCustomer: number | null;
  onOpenCustomer: (id: number) => void;
  onNewCustomer: () => void;
  onOpenStoreDay: (date: string, mode?: 'move') => void;
}

export function Sidebar({
  month,
  selectedCustomer,
  onOpenCustomer,
  onNewCustomer,
  onOpenStoreDay,
}: Props) {
  const state = useData();
  const { apply } = useApply();
  const [showArchived, setShowArchived] = useState(false);
  const today = localClock().today;
  const suggestions = useMemo(() => holidaySuggestions(state, month), [state, month]);
  const warnings = useMemo(() => monthWarnings(state, month), [state, month]);
  const recent = useMemo(() => recentChanges(state), [state]);
  const customers = activeCustomers(state.customers);
  const archived = state.customers.filter((c) => c.archived_at);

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
        <h3>할 일</h3>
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
            ⚠ {w.name} {dayLabel(w.date, false)}: {w.text}
          </p>
        ))}
      </section>

      <section>
        <h3>고객 ({customers.length})</h3>
        <button className="primary block" onClick={onNewCustomer}>
          + 새 고객
        </button>
        <ul className="customer-list">
          {customers.map((c) => (
            <li key={c.id}>
              <button
                className={selectedCustomer === c.id ? 'link selected' : 'link'}
                onClick={() => onOpenCustomer(c.id)}
              >
                {c.name}
              </button>
            </li>
          ))}
        </ul>
        {archived.length > 0 && (
          <>
            <button className="link small" onClick={() => setShowArchived((v) => !v)}>
              보관한 고객 {archived.length}명 {showArchived ? '숨기기' : '보기'}
            </button>
            {showArchived && (
              <ul className="customer-list archived">
                {archived.map((c) => (
                  <li key={c.id}>
                    <button className="link" onClick={() => onOpenCustomer(c.id)}>
                      {c.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section>
        <h3>최근 바꾼 것</h3>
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
