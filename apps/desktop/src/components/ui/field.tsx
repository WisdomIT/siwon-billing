import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface Props {
  label: ReactNode;
  /** 입력칸 아래 도움말 */
  hint?: ReactNode;
  /** 단추 묶음처럼 입력칸이 여러 개일 때: label 대신 묶음으로 그린다 */
  group?: boolean;
  className?: string;
  children: ReactNode;
}

/** 이름표 + 입력칸 + 도움말 */
export function Field({ label, hint, group, className, children }: Props) {
  const body = (
    <>
      <span className="text-[15px] font-semibold">{label}</span>
      {children}
      {hint && <span className="text-sm font-normal text-zinc-600">{hint}</span>}
    </>
  );
  const cls = cn('flex min-w-0 flex-col gap-1.5', className);
  return group ? (
    <div role="group" aria-label={typeof label === 'string' ? label : undefined} className={cls}>
      {body}
    </div>
  ) : (
    <label className={cls}>{body}</label>
  );
}
