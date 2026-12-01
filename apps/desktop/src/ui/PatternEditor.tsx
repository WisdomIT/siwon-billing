import type { CustomerType, Quantities } from '@siwon/commands';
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
      <div className="weekday-row" role="group" aria-label="배달 요일">
        {WEEKDAYS.map((w) => {
          const on = (value[w] ?? 0) > 0;
          return (
            <button
              key={w}
              type="button"
              className={on ? 'weekday on' : 'weekday'}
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
    <div className="weekday-row" role="group" aria-label="요일별 수량">
      {WEEKDAYS.map((w) => (
        <label key={w} className="weekday-num">
          {WEEKDAY_KO[w]}
          <input
            type="number"
            min={0}
            inputMode="numeric"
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
