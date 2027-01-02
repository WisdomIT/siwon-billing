import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface ChoiceOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** 이름 옆 보조 글씨 (가격, 날짜) */
  sub?: ReactNode;
  /** 선택했을 때만 옆에 보이는 입력칸 */
  extra?: ReactNode;
}

interface Props<T extends string | number> {
  /** 무엇을 고르는지 (읽어 주는 이름) */
  label: string;
  /** 같은 화면의 다른 묶음과 겹치지 않는 이름 */
  name: string;
  options: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** 가로로 나란히 */
  row?: boolean;
  className?: string;
}

/** 여러 개 중 하나 선택: 줄마다 상자, 선택한 줄은 테두리가 진하다 */
export function ChoiceList<T extends string | number>({
  label,
  name,
  options,
  value,
  onChange,
  row,
  className,
}: Props<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('flex gap-2', row ? 'flex-row flex-wrap' : 'flex-col', className)}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <label
            key={o.value}
            className={cn(
              'flex min-h-12 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border px-3.5 py-2 text-[15px]',
              row && 'min-w-40 flex-1',
              on ? 'border-zinc-950 bg-zinc-50' : 'border-zinc-200 bg-white hover:bg-zinc-50',
            )}
          >
            <input
              type="radio"
              name={name}
              className="m-0 size-[18px] shrink-0 accent-zinc-950"
              checked={on}
              onChange={() => onChange(o.value)}
            />
            <span className={on ? 'font-semibold' : 'font-medium'}>{o.label}</span>
            {o.sub && <span className="text-sm text-zinc-600">{o.sub}</span>}
            {on && o.extra}
          </label>
        );
      })}
    </div>
  );
}
