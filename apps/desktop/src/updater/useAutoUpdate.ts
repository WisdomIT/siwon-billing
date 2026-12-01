import { useCallback, useEffect, useRef, useState } from 'react';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';

/** docs/RELEASE_UPDATE.md §5: 시작 30초 후, 이후 6시간마다 확인 */
const FIRST_CHECK_DELAY_MS = 30_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'uptodate' }
  | { kind: 'available'; update: Update }
  | { kind: 'installing'; percent: number | null }
  | { kind: 'error'; title: string; message: string };

interface Options {
  /** 마감·발행·복원·미리보기 중이면 true. 작업 중에는 끼어들지 않는다. */
  isBusy?: () => boolean;
  /** 설치 직전 실행. M2 이후 DB 백업(`backup_now`)을 여기서 호출한다. */
  beforeInstall?: (version: string) => Promise<void>;
}

export function useAutoUpdate({ isBusy, beforeInstall }: Options = {}) {
  const [state, setState] = useState<UpdateState>({ kind: 'idle' });
  const checking = useRef(false);

  /**
   * manual=false(자동): 새 버전이 있을 때만 안내하고, 오류는 조용히 넘긴다.
   * manual=true(버튼): "확인하는 중" → 결과(새 버전 / 최신 / 연결 안 됨)를 항상 보여 준다.
   */
  const runCheck = useCallback(
    async (manual = false) => {
      if (checking.current) return;
      checking.current = true;
      if (manual) setState({ kind: 'checking' });
      try {
        let update: Update | null;
        try {
          update = await check();
        } catch {
          if (manual) {
            setState({
              kind: 'error',
              title: '새 버전을 확인하지 못했어요',
              message: '업데이트를 확인하지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.',
            });
          }
          return;
        }
        if (!update) {
          if (manual) setState({ kind: 'uptodate' });
          return;
        }
        if (!manual && isBusy?.()) return; // 다음 주기에 다시 확인
        setState({ kind: 'available', update });
      } finally {
        checking.current = false;
      }
    },
    [isBusy],
  );

  useEffect(() => {
    const first = setTimeout(() => void runCheck(), FIRST_CHECK_DELAY_MS);
    const every = setInterval(() => void runCheck(), CHECK_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [runCheck]);

  const install = useCallback(async () => {
    if (state.kind !== 'available') return;
    const { update } = state;
    try {
      setState({ kind: 'installing', percent: null });
      await beforeInstall?.(update.version);
      let total = 0;
      let received = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') total = event.data.contentLength ?? 0;
        if (event.event === 'Progress') {
          received += event.data.chunkLength;
          setState({
            kind: 'installing',
            percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null,
          });
        }
      });
      await relaunch();
    } catch {
      setState({
        kind: 'error',
        title: '업데이트하지 못했어요',
        message:
          '업데이트를 설치하지 못했어요. 데이터는 그대로 안전합니다. 다음에 다시 시도할게요.',
      });
    }
  }, [state, beforeInstall]);

  const dismiss = useCallback(() => setState({ kind: 'idle' }), []);

  const checkNow = useCallback(() => runCheck(true), [runCheck]);

  return { state, install, dismiss, checkNow };
}
