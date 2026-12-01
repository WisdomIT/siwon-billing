import { useCallback, useEffect, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { backupBeforeUpdate, toBackendError } from './data/backend';
import { dataStore } from './data/dataStore';
import { UpdateDialog } from './updater/UpdateDialog';
import { useAutoUpdate } from './updater/useAutoUpdate';

export default function App() {
  const [version, setVersion] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const isBusy = useCallback(() => dataStore.busy, []);
  const { state, install, dismiss, checkNow } = useAutoUpdate({
    isBusy,
    beforeInstall: backupBeforeUpdate,
  });

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
    dataStore.load().catch((e: unknown) => setDataError(toBackendError(e).message));
  }, []);

  return (
    <main>
      <h1>시원국반찬 빌링</h1>
      <p className="muted">월 회원 배달 정산·영수증·수금</p>
      {dataError && (
        <p className="error" role="alert">
          {dataError}
        </p>
      )}
      <div className="version-row">
        {version && <span className="muted">지금 버전 {version}</span>}
        <button onClick={checkNow} disabled={state.kind !== 'idle'}>
          업데이트 확인
        </button>
      </div>
      <UpdateDialog state={state} onInstall={install} onLater={dismiss} />
    </main>
  );
}
