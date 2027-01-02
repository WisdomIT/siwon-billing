import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dates } from '@siwon/engine';
import { getVersion } from '@tauri-apps/api/app';
import { backupBeforeUpdate, toBackendError } from './data/backend';
import { dataStore, localClock } from './data/dataStore';
import { useData } from './data/useData';
import { Closing } from './screens/Closing';
import { CustomerDetail } from './screens/CustomerDetail';
import { Customers } from './screens/Customers';
import { CustomerNew } from './screens/CustomerNew';
import { History } from './screens/History';
import { MonthTable } from './screens/MonthTable';
import { Payments } from './screens/Payments';
import { Settings } from './screens/Settings';
import { Setup } from './screens/Setup';
import { TodoCard } from './screens/TodoCard';
import { AppNav, type Tab } from './shell/AppNav';
import { TopBar } from './shell/TopBar';
import { ApplyProvider } from './ui/apply';
import { OrderDialog } from './ui/OrderDialog';
import { StoreDayDialog } from './ui/StoreDayDialog';
import { UpdateContext } from './updater/context';
import { UpdateDialog } from './updater/UpdateDialog';
import { useAutoUpdate } from './updater/useAutoUpdate';

type View =
  | { kind: 'month' }
  | { kind: 'customers' }
  | { kind: 'customer'; id: number; back: Tab }
  | { kind: 'newCustomer'; back: Tab }
  | { kind: 'closing' }
  | { kind: 'payments' }
  | { kind: 'settings' }
  | { kind: 'history' };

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

  const tab: Tab | null =
    view.kind === 'customer' || view.kind === 'newCustomer'
      ? view.back
      : view.kind === 'history'
        ? null
        : view.kind;
  const go = (t: Tab) => setView({ kind: t } as View);
  const openCustomer = (id: number) => setView({ kind: 'customer', id, back: tab ?? 'month' });
  const newCustomer = () => setView({ kind: 'newCustomer', back: tab ?? 'month' });

  return (
    <div className="flex h-screen bg-zinc-50 text-zinc-950">
      <AppNav tab={tab} onGo={go} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          month={month}
          onMonth={setMonth}
          onOpenHistory={() => setView({ kind: 'history' })}
        />
        <main className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-6 pt-5 pb-10">
          {view.kind === 'month' && (
            <>
              <TodoCard
                month={month}
                onOpenStoreDay={openStoreDay}
                onOpenClosing={(m) => {
                  setMonth(m);
                  go('closing');
                }}
                onOpenOrders={setOrderDate}
              />
              <MonthTable
                key={target?.n ?? 0}
                target={target ?? undefined}
                month={month}
                onOpenStoreDay={openStoreDay}
                onOpenCustomer={openCustomer}
                onNewCustomer={newCustomer}
              />
            </>
          )}
          {view.kind === 'customers' && (
            <Customers month={month} onOpenCustomer={openCustomer} onNewCustomer={newCustomer} />
          )}
          {view.kind === 'customer' && (
            <CustomerDetail
              customerId={view.id}
              backLabel={view.back === 'month' ? '월 표' : '고객'}
              onBack={() => go(view.back)}
            />
          )}
          {view.kind === 'newCustomer' && <CustomerNew onDone={() => go(view.back)} />}
          {view.kind === 'closing' && (
            <Closing month={month} onGoToCell={goToCell} onGoPayments={() => go('payments')} />
          )}
          {view.kind === 'payments' && <Payments month={month} />}
          {view.kind === 'settings' && <Settings />}
          {view.kind === 'history' && <History />}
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
