import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

interface Props extends HTMLAttributes<HTMLSpanElement> {
  /** 미입력·미수금처럼 꼭 봐야 하는 것에만 */
  alert?: boolean;
}

export function Badge({ alert, className, ...props }: Props) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center rounded-full px-2 text-[13px] font-semibold whitespace-nowrap',
        alert ? 'bg-alert-soft text-alert' : 'bg-zinc-100 text-zinc-700',
        className,
      )}
      {...props}
    />
  );
}
