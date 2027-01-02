import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '../lib/cn';

interface Props {
  title: string;
  /** 제목 아래 한 줄 (누구의 무엇인지) */
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 아래 단추 줄. 첫 단추(기본 단추)가 오른쪽 끝에 놓인다 */
  actions?: ReactNode;
  wide?: boolean;
}

/** 열려 있는 창들 (나중에 연 것이 뒤) */
const openModals: symbol[] = [];

/** 창 하나. Esc로 닫고, 열리면 첫 입력칸(없으면 첫 버튼)에 초점 */
export function Modal({ title, subtitle, onClose, children, actions, wide }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // 열릴 때 한 번만 초점을 준다 (다시 그려질 때마다 초점이 튀지 않게)
  useEffect(() => {
    // 표시해 둔 칸이 있으면 그것부터 (없으면 문서 순서로 첫 입력칸·버튼)
    const first =
      ref.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      ref.current?.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
    const id = Symbol('modal');
    openModals.push(id);
    const onKey = (e: KeyboardEvent) => {
      // 창이 겹쳐 있으면 맨 위 창만 닫는다
      if (openModals[openModals.length - 1] !== id) return;
      // 날짜 달력이 열려 있으면 그것부터 닫는다(창은 그대로)
      if (e.key === 'Escape' && !document.querySelector('[data-popover-open]')) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      const i = openModals.indexOf(id);
      if (i >= 0) openModals.splice(i, 1);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white text-zinc-950 shadow-xl',
          wide ? 'max-w-3xl' : 'max-w-xl',
        )}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <div className="px-6 pt-5 pb-1">
          <h2 className="m-0 text-xl font-bold">{title}</h2>
          {subtitle && <p className="m-0 mt-0.5 text-[15px] text-zinc-600">{subtitle}</p>}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4 *:shrink-0">
          {children}
        </div>
        {actions && <ModalFooter flush>{actions}</ModalFooter>}
      </div>
    </div>
  );
}

/**
 * 창 아래 단추 줄. 순서를 뒤집어 놓아서 첫 단추(기본 단추)가 오른쪽 끝에 온다.
 * 창 본문 안에서 직접 쓸 때는 flush 없이 쓴다(본문 여백을 넘어 창 끝까지 선이 닿는다).
 */
export function ModalFooter({ children, flush }: { children: ReactNode; flush?: boolean }) {
  return (
    <div
      className={cn(
        'flex flex-row-reverse flex-wrap items-center justify-start gap-2 border-t border-zinc-200 px-6 py-4',
        !flush && 'sticky bottom-0 -mx-6 -mb-4 bg-white',
      )}
    >
      {children}
    </div>
  );
}
