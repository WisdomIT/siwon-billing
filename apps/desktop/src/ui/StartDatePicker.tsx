import { getSetting, type DbState } from '@siwon/commands';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { dayLabel, defaultStartKey, startOptions, type StartKey } from '../lib/format';

/** 처음 고를 시작일: 마감 시각 전이면 오늘, 지나면 내일 */
export function defaultStartDate(state: DbState): string {
  const clock = localClock();
  const key = defaultStartKey(clock, getSetting(state, 'same_day_cutoff'));
  return startOptions(clock.today).find((o) => o.key === key)?.date ?? clock.today;
}

interface Props {
  value: string;
  onChange: (date: string) => void;
  label?: string;
}

/** "언제부터?" 오늘 / 내일 / 다음 주 월요일 / 다음 달 1일 / 날짜 직접 선택 */
export function StartDatePicker({ value, onChange, label = '언제부터 바뀌나요?' }: Props) {
  const { today } = localClock();
  const options = startOptions(today);
  const preset = options.find((o) => o.date === value);
  const [custom, setCustom] = useState<boolean>(!preset);
  const selected: StartKey = custom || !preset ? 'custom' : preset.key;

  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      {options.map((o) => (
        <label key={o.key} className="choice">
          <input
            type="radio"
            name="start"
            checked={selected === o.key}
            onChange={() => {
              setCustom(false);
              onChange(o.date);
            }}
          />
          {o.label}
        </label>
      ))}
      <label className="choice">
        <input
          type="radio"
          name="start"
          checked={selected === 'custom'}
          onChange={() => setCustom(true)}
        />
        날짜 직접 고르기
        {selected === 'custom' && (
          <input
            type="date"
            value={value}
            onChange={(e) => e.target.value && onChange(e.target.value)}
            aria-label="시작 날짜"
          />
        )}
      </label>
      {value < today && (
        <p className="warn">
          ⚠ {dayLabel(value)}은(는) 이미 지난 날짜예요. 지난 배달 내역이 바뀔 수 있어요.
        </p>
      )}
    </fieldset>
  );
}
