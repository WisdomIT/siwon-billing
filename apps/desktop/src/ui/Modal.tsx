import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** 아래 버튼 줄 */
  actions?: ReactNode;
  wide?: boolean;
}

/** 창 하나. Esc로 닫고, 열리면 첫 입력칸(없으면 첫 버튼)에 초점 */
export function Modal({ title, onClose, children, actions, wide }: Props) {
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
    const onKey = (e: KeyboardEvent) => {
      // 날짜 달력이 열려 있으면 그것부터 닫는다(창은 그대로)
      if (e.key === 'Escape' && !document.querySelector('[data-popover-open]')) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={wide ? 'dialog wide' : 'dialog'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <h2>{title}</h2>
        {children}
        {actions && <div className="actions">{actions}</div>}
      </div>
    </div>
  );
}
