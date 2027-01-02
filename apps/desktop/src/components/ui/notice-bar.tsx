import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface Props {
  icon?: ReactNode;
  children: ReactNode;
  /** 오른쪽 단추 */
  action?: ReactNode;
  className?: string;
}

/** 안내 줄: 방금 일어난 일이나 알아 둘 것 한 줄 */
export function NoticeBar({ icon, children, action, className }: Props) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3',
        className,
      )}
    >
      {icon && <span className="inline-flex shrink-0">{icon}</span>}
      <span className="min-w-0 flex-1 basis-60 text-[15px] font-medium">{children}</span>
      {action}
    </div>
  );
}
