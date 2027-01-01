import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dates } from '@siwon/engine';
import { getVersion } from '@tauri-apps/api/app';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ReceiptText,
  Redo2,
  Settings as SettingsIcon,
  Undo2,
  Users,
  Wallet,
} from 'lucide-react';
import { backupBeforeUpdate, toBackendError } from './data/backend';
import { dataStore, localClock } from './data/dataStore';
import { useData } from './data/useData';
import { addMonths, monthLabel } from './lib/format';
import { Closing } from './screens/Closing';
import { CustomerDetail } from './screens/CustomerDetail';
import { Customers } from './screens/Customers';
import { CustomerNew } from './screens/CustomerNew';
import { MonthTable } from './screens/MonthTable';
import { Payments } from './screens/Payments';
import { Settings } from './screens/Settings';
import { Setup } from './screens/Setup';
import { Sidebar } from './screens/Sidebar';
import { ApplyProvider, useApply } from './ui/apply';
import { OrderDialog } from './ui/OrderDialog';
import { StoreDayDialog } from './ui/StoreDayDialog';
import { UpdateContext } from './updater/context';
import { UpdateDialog } from './updater/UpdateDialog';
import { useAutoUpdate } from './updater/useAutoUpdate';

type Tab = 'month' | 'customers' | 'closing' | 'payments' | 'settings';
type View =
  | { kind: 'month' }
  | { kind: 'customers' }
  | { kind: 'customer'; id: number; back: Tab }
  | { kind: 'newCustomer'; back: Tab }
  | { kind: 'closing' }
  | { kind: 'payments' }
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
  const [storeDay, setStoreDay] = useState<{ date: string; mode?: 'closed' | 'normal' } | null>(
    null,
  );
  const [orderDate, setOrderDate] = useState<string | null>(null);
  /** 월 표에서 바로 열어 둘 칸 (마감 화면의 [적으러 가기]) */
  const [target, setTarget] = useState<{ customerId: number; date: string; n: number } | null>(
    null,
  );
  const goToCell = (customerId: number, date: string) => {
    setMonth(dates.monthOf(date));
    setTarget((t) => ({ customerId, date, n: (t?.n ?? 0) + 1 }));
    setView({ kind: 'month' });
  };
  const openStoreDay = (date: string, mode?: 'closed' | 'normal') =>
    setStoreDay(mode ? { date, mode } : { date });

  // 아무것도 한 적이 없으면 처음 설정부터 (기준 가격은 가격표가 처음부터 들어 있다)
  if (state.command_log.length === 0) {
    return (
      <main className="center">
        <h1>시원국반찬 빌링</h1>
        <Setup />
      </main>
    );
  }

  const tab: Tab =
    view.kind === 'customer' || view.kind === 'newCustomer'
      ? view.back
      : view.kind === 'customers'
        ? 'customers'
        : view.kind;
  const go = (t: Tab) => setView({ kind: t } as View);
  const openCustomer = (id: number) => setView({ kind: 'customer', id, back: tab });
  const newCustomer = () => setView({ kind: 'newCustomer', back: tab });

  return (
    <div className="app">
      <header className="topbar">
        <div className="month-nav">
          <button
            className="icon-btn"
            aria-label="지난달"
            onClick={() => setMonth((m) => addMonths(m, -1))}
          >
            <ChevronLeft size={22} aria-hidden />
          </button>
          <strong className="month-title">{monthLabel(month)}</strong>
          <button
            className="icon-btn"
            aria-label="다음 달"
            onClick={() => setMonth((m) => addMonths(m, 1))}
          >
            <ChevronRight size={22} aria-hidden />
          </button>
          <button onClick={() => setMonth(dates.monthOf(localClock().today))}>이번 달</button>
        </div>
        <nav className="tabs">
          <button className={tab === 'month' ? 'tab on' : 'tab'} onClick={() => go('month')}>
            <CalendarDays size={20} aria-hidden /> 월 표
          </button>
          <button
            className={tab === 'customers' ? 'tab on' : 'tab'}
            onClick={() => go('customers')}
          >
            <Users size={20} aria-hidden /> 고객 관리
          </button>
          <button className={tab === 'closing' ? 'tab on' : 'tab'} onClick={() => go('closing')}>
            <ReceiptText size={20} aria-hidden /> 마감
          </button>
          <button className={tab === 'payments' ? 'tab on' : 'tab'} onClick={() => go('payments')}>
            <Wallet size={20} aria-hidden /> 수금
          </button>
          <button className={tab === 'settings' ? 'tab on' : 'tab'} onClick={() => go('settings')}>
            <SettingsIcon size={20} aria-hidden /> 설정
          </button>
        </nav>
        <div className="undo-group">
          <button
            onClick={() => void undo()}
            disabled={!undoLabel}
            title={undoLabel ? `되돌리기: ${undoLabel} (Ctrl+Z)` : ''}
          >
            <Undo2 size={20} aria-hidden /> 실행 취소
          </button>
          <button
            onClick={() => void redo()}
            disabled={!redoLabel}
            title={redoLabel ? `다시 하기: ${redoLabel}` : ''}
          >
            <Redo2 size={20} aria-hidden /> 다시 하기
          </button>
        </div>
      </header>
      <div className="body">
        <Sidebar
          month={month}
          onOpenStoreDay={openStoreDay}
          onOpenPayments={() => go('payments')}
          onOpenOrders={setOrderDate}
        />
        <main className="main">
          {view.kind === 'month' && (
            <MonthTable
              key={target?.n ?? 0}
              target={target ?? undefined}
              month={month}
              onOpenStoreDay={openStoreDay}
              onOpenCustomer={openCustomer}
              onNewCustomer={newCustomer}
            />
          )}
          {view.kind === 'customers' && (
            <Customers month={month} onOpenCustomer={openCustomer} onNewCustomer={newCustomer} />
          )}
          {view.kind === 'customer' && (
            <CustomerDetail
              customerId={view.id}
              backLabel={view.back === 'month' ? '월 표로' : '고객 목록으로'}
              onBack={() => go(view.back)}
            />
          )}
          {view.kind === 'newCustomer' && <CustomerNew onDone={() => go(view.back)} />}
          {view.kind === 'closing' && <Closing month={month} onGoToCell={goToCell} />}
          {view.kind === 'payments' && <Payments />}
          {view.kind === 'settings' && <Settings />}
        </main>
      </div>
      {orderDate && <OrderDialog initialDate={orderDate} onClose={() => setOrderDate(null)} />}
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
