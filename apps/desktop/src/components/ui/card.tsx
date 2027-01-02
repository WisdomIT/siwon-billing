import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** 맥락이 같은 것을 묶는 상자 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <section
      className={cn('rounded-xl border border-zinc-200 bg-white text-zinc-950', className)}
      {...props}
    />
  );
}

interface HeaderProps {
  title: ReactNode;
  /** 제목 바로 옆(개수 배지 등) */
  meta?: ReactNode;
  /** 오른쪽 끝(단추 등) */
  action?: ReactNode;
  className?: string;
}

export function CardHeader({ title, meta, action, className }: HeaderProps) {
  return (
    <div
      className={cn(
        'flex min-h-13 flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-2',
        className,
      )}
    >
      <h2 className="m-0 text-base font-bold">{title}</h2>
      {meta}
      {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
    </div>
  );
}
