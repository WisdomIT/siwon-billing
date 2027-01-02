import { cn } from '../../lib/cn';

interface Props<T extends string> {
  /** 무엇을 고르는지 (화면에는 안 보이고 읽어 주는 이름) */
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** 분류 단추: 몇 가지 중 하나를 고른다 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: Props<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('inline-flex flex-wrap gap-0.5 rounded-lg bg-zinc-100 p-1', className)}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'h-9 cursor-pointer rounded-md border-0 px-3.5 text-[15px] whitespace-nowrap',
              on
                ? 'bg-white font-semibold text-zinc-950 shadow-sm hover:bg-white'
                : 'bg-transparent font-medium text-zinc-600 hover:bg-zinc-200/60',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
