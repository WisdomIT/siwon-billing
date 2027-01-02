import type { CustomerType, Quantities } from '@siwon/commands';
import { cn } from '../lib/cn';
import { WEEKDAYS, WEEKDAY_KO } from '../lib/format';

interface Props {
  type: CustomerType;
  unitLabel: string;
  value: Quantities;
  onChange: (q: Quantities) => void;
}

/** 요일별 수량. 가정: 요일 켜기/끄기(1회), 회사: 요일마다 인분 숫자 */
export function PatternEditor({ type, unitLabel, value, onChange }: Props) {
  const set = (w: (typeof WEEKDAYS)[number], q: number) => {
    const next: Quantities = { ...value };
    if (q > 0) next[w] = q;
    else delete next[w];
    onChange(next);
  };

  if (type === 'household') {
    return (
      <div className="flex flex-wrap gap-2" role="group" aria-label="배달 요일">
        {WEEKDAYS.map((w) => {
          const on = (value[w] ?? 0) > 0;
          return (
            <button
              key={w}
              type="button"
              className={cn(
                'size-11 cursor-pointer rounded-full border p-0 text-base',
                on
                  ? 'border-zinc-950 bg-zinc-950 font-semibold text-zinc-50 hover:not-disabled:bg-zinc-950'
                  : 'border-zinc-200 bg-white font-medium text-zinc-950 hover:not-disabled:bg-zinc-100',
              )}
              aria-pressed={on}
              onClick={() => set(w, on ? 0 : 1)}
            >
              {WEEKDAY_KO[w]}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="요일별 수량">
      {WEEKDAYS.map((w) => (
        <label
          key={w}
          className="flex flex-col items-center gap-1 text-[15px] font-medium text-zinc-700"
        >
          {WEEKDAY_KO[w]}
          <input
            type="number"
            min={0}
            inputMode="numeric"
            className={cn(
              'h-11 w-[72px] rounded-lg border border-solid bg-white px-2 text-center text-base text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-950',
              (value[w] ?? 0) > 0 ? 'border-zinc-950 font-semibold' : 'border-zinc-200',
            )}
            value={value[w] ?? ''}
            placeholder="0"
            onChange={(e) => set(w, Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            aria-label={`${WEEKDAY_KO[w]}요일 ${unitLabel}`}
          />
        </label>
      ))}
    </div>
  );
}

export function patternText(q: Quantities, type: CustomerType, unitLabel: string): string {
  const parts = WEEKDAYS.filter((w) => (q[w] ?? 0) > 0).map((w) =>
    type === 'household' && q[w] === 1 ? WEEKDAY_KO[w] : `${WEEKDAY_KO[w]} ${q[w]}${unitLabel}`,
  );
  return parts.length ? parts.join(' · ') : '배달 없음';
}

/** 주 몇 회 배달하는지 (수량이 있는 요일 수) */
export function weeklyCount(q: Quantities): number {
  return WEEKDAYS.filter((w) => (q[w] ?? 0) > 0).length;
}
