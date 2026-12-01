import { useSyncExternalStore } from 'react';
import type { DbState } from '@siwon/commands';
import { dataStore } from './dataStore';

/** 앱 데이터(DB 사본). 저장이 끝날 때마다 다시 그린다. */
export function useData(): DbState {
  return useSyncExternalStore(
    (fn) => dataStore.subscribe(fn),
    () => dataStore.state,
  );
}
