import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dates } from '@siwon/engine';
import { getVersion } from '@tauri-apps/api/app';
import { backupBeforeUpdate, toBackendError } from './data/backend';
import { dataStore, localClock } from './data/dataStore';
import { useData } from './data/useData';
import { addMonths, monthLabel } from './lib/format';
import { CustomerDetail } from './screens/CustomerDetail';
import { CustomerNew } from './screens/CustomerNew';
import { MonthTable } from './screens/MonthTable';
import { Settings } from './screens/Settings';
import { Setup } from './screens/Setup';
import { Sidebar } from './screens/Sidebar';
import { ApplyProvider, useApply } from './ui/apply';
import { StoreDayDialog } from './ui/StoreDayDialog';
import { UpdateContext } from './updater/context';
import { UpdateDialog } from './updater/UpdateDialog';
import { useAutoUpdate } from './updater/useAutoUpdate';

type View =
  | { kind: 'month' }
  | { kind: 'customer'; id: number }
  | { kind: 'newCustomer' }
  | { kind: 'settings' };

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    dataStore
      .load()
      .then(() => setLoaded(true))
      .catch((e: unknown) => setDataError(toBackendError(e).message));
  }, []);

  return (
    <ApplyProvider>
      <Updater>
        {dataError ? (
          <main className="center">
            <h1>시원국반찬 빌링</h1>
            <p className="error" role="alert">
              {dataError}
            </p>
          </main>
        ) : loaded ? (
          <Shell />
        ) : (
          <main className="center">
            <p className="muted">불러오는 중…</p>
          </main>
        )}
      </Updater>
    </ApplyProvider>
  );
}

function Updater({ children }: { children: ReactNode }) {
  const isBusy = useCallback(() => dataStore.busy, []);
  const { state, install, dismiss, checkNow } = useAutoUpdate({
    isBusy,
    beforeInstall: backupBeforeUpdate,
  });
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);
  const api = useMemo(
    () => ({ checkNow: () => void checkNow(), checking: state.kind !== 'idle', version }),
    [checkNow, state.kind, version],
  );
  return (
    <UpdateContext.Provider value={api}>
      {children}
      <UpdateDialog state={state} onInstall={install} onLater={dismiss} />
    </UpdateContext.Provider>
  );
}

function Shell() {
  const state = useData();
  const { undo, redo, undoLabel, redoLabel } = useApply();
  const [month, setMonth] = useState(() => dates.monthOf(localClock().today));
  const [view, setView] = useState<View>({ kind: 'month' });
  const [storeDay, setStoreDay] = useState<{ date: string; mode?: 'move' } | null>(null);
  const openStoreDay = (date: string, mode?: 'move') =>
    setStoreDay(mode ? { date, mode } : { date });

  if (state.store_price_versions.length === 0) {
    return (
      <main className="center">
        <h1>시원국반찬 빌링</h1>
        <Setup />
      </main>
    );
  }

  const openCustomer = (id: number) => setView({ kind: 'customer', id });

  return (
    <div className="app">
      <header className="topbar">
        <div className="month-nav">
          <button aria-label="지난달" onClick={() => setMonth((m) => addMonths(m, -1))}>
            ◀
          </button>
          <strong className="month-title">{monthLabel(month)}</strong>
          <button aria-label="다음 달" onClick={() => setMonth((m) => addMonths(m, 1))}>
            ▶
          </button>
          <button onClick={() => setMonth(dates.monthOf(localClock().today))}>이번 달</button>
        </div>
        <nav className="tabs">
          <button
            className={view.kind === 'month' ? 'tab on' : 'tab'}
            onClick={() => setView({ kind: 'month' })}
          >
            월 표
          </button>
          <button
            className={view.kind === 'settings' ? 'tab on' : 'tab'}
            onClick={() => setView({ kind: 'settings' })}
          >
            설정
          </button>
        </nav>
        <div className="undo-group">
          <button
            onClick={() => void undo()}
            disabled={!undoLabel}
            title={undoLabel ? `되돌리기: ${undoLabel} (Ctrl+Z)` : ''}
          >
            ↶ 실행 취소
          </button>
          <button
            onClick={() => void redo()}
            disabled={!redoLabel}
            title={redoLabel ? `다시 하기: ${redoLabel}` : ''}
          >
            ↷ 다시 하기
          </button>
        </div>
      </header>
      <div className="body">
        <Sidebar
          month={month}
          selectedCustomer={view.kind === 'customer' ? view.id : null}
          onOpenCustomer={openCustomer}
          onNewCustomer={() => setView({ kind: 'newCustomer' })}
          onOpenStoreDay={openStoreDay}
        />
        <main className="main">
          {view.kind === 'month' && (
            <MonthTable month={month} onOpenStoreDay={openStoreDay} onOpenCustomer={openCustomer} />
          )}
          {view.kind === 'customer' && (
            <CustomerDetail customerId={view.id} onBack={() => setView({ kind: 'month' })} />
          )}
          {view.kind === 'newCustomer' && <CustomerNew onDone={() => setView({ kind: 'month' })} />}
          {view.kind === 'settings' && <Settings />}
        </main>
      </div>
      {storeDay && (
        <StoreDayDialog
          date={storeDay.date}
          {...(storeDay.mode && { initialMode: storeDay.mode })}
          onClose={() => setStoreDay(null)}
        />
      )}
    </div>
  );
}
