import type { UpdateState } from './useAutoUpdate';

interface Props {
  state: UpdateState;
  onInstall: () => void;
  onLater: () => void;
}

export function UpdateDialog({ state, onInstall, onLater }: Props) {
  if (state.kind === 'idle') return null;

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true">
      <div className="dialog">
        {state.kind === 'available' && (
          <>
            <h2>새 버전({state.update.version})이 나왔어요.</h2>
            {state.update.body && <p className="notes">{state.update.body}</p>}
            <div className="actions">
              <button className="primary" onClick={onInstall}>
                지금 업데이트
              </button>
              <button onClick={onLater}>다음에</button>
            </div>
          </>
        )}
        {state.kind === 'installing' && (
          <>
            <h2>업데이트하는 중이에요</h2>
            <p>
              {state.percent === null ? '받는 중…' : `${state.percent}%`} 끝나면 자동으로 다시
              켜집니다.
            </p>
          </>
        )}
        {state.kind === 'error' && (
          <>
            <h2>업데이트하지 못했어요</h2>
            <p>{state.message}</p>
            <div className="actions">
              <button className="primary" onClick={onLater}>
                확인
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
