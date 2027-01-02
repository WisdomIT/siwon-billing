/**
 * 모든 화면이 쓰는 '적용' 흐름: 준비(미리보기) → 필요하면 확인 창 → 저장 → 알림(+실행 취소).
 * 실행 취소·다시 하기, Ctrl+Z / Ctrl+Shift+Z(Ctrl+Y)도 여기서 처리한다.
 */
import { Button } from '../components/ui/button';
import { cn } from '../lib/cn';
import { CommandError, redoTarget, undoTarget, type Command, type Prepared } from '@siwon/commands';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { toBackendError } from '../data/backend';
import { dataStore } from '../data/dataStore';
import { useData } from '../data/useData';
import { impactLines, lockedDaysText } from '../lib/impact';
import { Modal } from './Modal';
import { Notice } from './Notice';

export interface ApplyOptions {
  /** 바뀌는 내용이 없어도 확인 창을 띄움 (되돌릴 수 없는 일 등) */
  confirm?: boolean;
  /** 확인 창 제목 */
  title?: string;
}

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error';
  undo: boolean;
}

interface Pending {
  prepared: Prepared;
  title: string;
  verb: string;
  resolve: (ok: boolean) => void;
}

interface ApplyApi {
  /** 적용. 성공하면 true. 검증 오류·취소면 false (오류는 알림으로 보여 준다) */
  apply: (commands: Command[], summary: string, options?: ApplyOptions) => Promise<boolean>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  /** 미리보기만 (저장 안 함). 오류면 message */
  preview: (commands: Command[], summary: string) => { prepared: Prepared } | { message: string };
  notify: (text: string, kind?: 'ok' | 'error') => void;
  undoLabel: string | null;
  redoLabel: string | null;
}

const Ctx = createContext<ApplyApi | null>(null);

export function useApply(): ApplyApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('ApplyProvider 밖');
  return api;
}

function messageOf(e: unknown): string {
  if (e instanceof CommandError) return e.message;
  if (e instanceof Error) return e.message;
  return toBackendError(e).message;
}

const needsConfirm = (p: Prepared) =>
  p.requires.retroactive || p.requires.issuedMonth || p.requires.moneyRecords;

export function ApplyProvider({ children }: { children: ReactNode }) {
  const state = useData();
  const [pending, setPending] = useState<Pending | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastId = useRef(0);

  const notify = useCallback((text: string, kind: 'ok' | 'error' = 'ok', undo = false) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, kind, undo });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  const ask = useCallback(
    (prepared: Prepared, title: string, verb: string) =>
      new Promise<boolean>((resolve) => setPending({ prepared, title, verb, resolve })),
    [],
  );

  const run = useCallback(
    async (
      prepared: Prepared,
      opts: { confirm: boolean; title: string; verb: string; done: string },
    ) => {
      if (opts.confirm || needsConfirm(prepared)) {
        const ok = await ask(prepared, opts.title, opts.verb);
        if (!ok) return false;
      }
      try {
        await dataStore.commit(prepared, {
          retroactive: true,
          issuedMonth: true,
          moneyRecords: true,
        });
        notify(opts.done, 'ok', prepared.kind !== 'undo');
        return true;
      } catch (e) {
        notify(messageOf(e), 'error');
        return false;
      }
    },
    [ask, notify],
  );

  const apply = useCallback<ApplyApi['apply']>(
    async (commands, summary, options = {}) => {
      let prepared: Prepared;
      try {
        prepared = dataStore.prepare({ id: crypto.randomUUID(), origin: 'ui', summary, commands });
      } catch (e) {
        notify(messageOf(e), 'error');
        return false;
      }
      return run(prepared, {
        confirm: options.confirm ?? false,
        title: options.title ?? summary,
        verb: '적용',
        done: `적용했어요: ${summary}`,
      });
    },
    [notify, run],
  );

  const preview = useCallback<ApplyApi['preview']>((commands, summary) => {
    try {
      return {
        prepared: dataStore.prepare({ id: 'preview', origin: 'ui', summary, commands }),
      };
    } catch (e) {
      return { message: messageOf(e) };
    }
  }, []);

  const undo = useCallback(async () => {
    let prepared: Prepared;
    try {
      prepared = dataStore.prepareUndo();
    } catch (e) {
      notify(messageOf(e), 'error');
      return;
    }
    await run(prepared, {
      confirm: false,
      title: `되돌리기: ${prepared.summary}`,
      verb: '되돌리기',
      done: `되돌렸어요: ${prepared.summary}`,
    });
  }, [notify, run]);

  const redo = useCallback(async () => {
    let prepared: Prepared;
    try {
      prepared = dataStore.prepareRedo();
    } catch (e) {
      notify(messageOf(e), 'error');
      return;
    }
    await run(prepared, {
      confirm: false,
      title: `다시 하기: ${prepared.summary}`,
      verb: '다시 하기',
      done: `다시 했어요: ${prepared.summary}`,
    });
  }, [notify, run]);

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (입력칸에서는 브라우저 기본 동작)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || pending) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        void undo();
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        void redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, pending]);

  const undoLabel = undoTarget(state)?.[0]?.summary ?? null;
  const redoLabel = redoTarget(state)?.[0]?.summary ?? null;
  const api = useMemo<ApplyApi>(
    () => ({
      apply,
      undo,
      redo,
      preview,
      notify: (text, kind) => notify(text, kind),
      undoLabel,
      redoLabel,
    }),
    [apply, undo, redo, preview, notify, undoLabel, redoLabel],
  );

  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      {pending && (
        <ConfirmDialog pending={pending} onOk={() => close(true)} onCancel={() => close(false)} />
      )}
      {toast && (
        <div
          className={cn(
            'fixed bottom-6 left-1/2 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl py-2 pr-2 pl-5 text-[15px] text-zinc-50 shadow-lg',
            toast.kind === 'error' ? 'bg-alert' : 'bg-zinc-900',
          )}
          role="status"
          key={toast.id}
        >
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              className="h-9 cursor-pointer rounded-md border border-solid border-zinc-600 bg-transparent px-3 text-sm font-semibold whitespace-nowrap text-zinc-50 hover:not-disabled:bg-zinc-700"
              onClick={() => {
                setToast(null);
                void undo();
              }}
            >
              실행 취소
            </button>
          )}
          <button
            type="button"
            className="grid size-9 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-zinc-300 hover:not-disabled:bg-zinc-700"
            aria-label="닫기"
            onClick={() => setToast(null)}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}
    </Ctx.Provider>
  );
}

function ConfirmDialog({
  pending,
  onOk,
  onCancel,
}: {
  pending: Pending;
  onOk: () => void;
  onCancel: () => void;
}) {
  const { prepared } = pending;
  const lines = impactLines(dataStore.state, prepared);
  const locked = lockedDaysText(prepared);
  return (
    <Modal
      title={pending.title}
      onClose={onCancel}
      actions={
        <>
          <Button variant="primary" onClick={onOk} data-autofocus>
            {pending.verb}
          </Button>
          <Button onClick={onCancel}>취소</Button>
        </>
      }
    >
      {lines.length > 0 ? (
        <>
          <p className="m-0">이렇게 바뀝니다.</p>
          <ul className="m-0 max-h-60 list-disc overflow-y-auto pl-5">
            {lines.map((l) => (
              <li key={`${l.customerId}-${l.month}`}>{l.text}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="m-0">배달 내역과 금액은 바뀌지 않아요.</p>
      )}
      {prepared.requires.retroactive && (
        <Notice>
          이미 지난 날짜({locked})의 배달 내역이 바뀝니다. 맞는지 한 번 더 확인해 주세요.
        </Notice>
      )}
      {prepared.requires.issuedMonth && (
        <Notice>
          이미 청구서를 발행한 달이 바뀝니다. 적용한 뒤 청구서를 다시 발행하거나 다음 달에 정정해
          주세요.
        </Notice>
      )}
      {prepared.requires.moneyRecords && <Notice>청구서 발행이나 입금 기록을 되돌립니다.</Notice>}
    </Modal>
  );
}
