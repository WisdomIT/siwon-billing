import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface Props {
  /** 무엇이 바뀌는지 */
  label: ReactNode;
  from: ReactNode;
  to: ReactNode;
  className?: string;
}

/** "지금 → 바뀐 뒤" 요약. 값을 바꾸는 창의 맨 아래에 둔다. 값은 엔진·명령 결과를 그대로 받는다 */
export function ChangeSummary({ label, from, to, className }: Props) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-zinc-100 px-4 py-3 text-[15px]',
        className,
      )}
    >
      <span className="text-zinc-700">{label}</span>
      <span className="inline-flex items-center gap-2">
        <span className="text-zinc-600">{from}</span>
        <ArrowRight size={16} aria-label="바뀐 뒤" className="text-zinc-500" />
        <strong className="font-bold">{to}</strong>
      </span>
    </div>
  );
}
