import { getSetting, type DbState } from '@siwon/commands';
import { useId, useState } from 'react';
import { ChoiceList } from '../components/ui/choice-list';
import { localClock } from '../data/dataStore';
import { dayLabel, defaultStartKey, startOptions, type StartKey } from '../lib/format';
import { DateField } from './DateField';
import { Notice } from './Notice';

/** 처음 고를 시작일: 마감 시각 전이면 오늘, 지나면 내일 */
export function defaultStartDate(state: DbState): string {
  const clock = localClock();
  const key = defaultStartKey(clock, getSetting(state, 'same_day_cutoff'));
  return startOptions(clock.today).find((o) => o.key === key)?.date ?? clock.today;
}

interface Props {
  value: string;
  onChange: (date: string) => void;
  /** 묶음 위에 보일 질문. 빈 글자면 보이지 않는다 */
  label?: string;
  /** 선택지를 옆으로 나란히 (좁은 창에서 세로 공간을 줄일 때) */
  row?: boolean;
}

/** "언제부터?" 오늘 / 내일 / 다음 주 월요일 / 다음 달 1일 / 날짜 직접 선택 */
export function StartDatePicker({ value, onChange, label = '언제부터 바뀌나요?', row }: Props) {
  const name = useId();
  const { today } = localClock();
  const options = startOptions(today);
  const preset = options.find((o) => o.date === value);
  const [custom, setCustom] = useState<boolean>(!preset);
  const selected: StartKey = custom || !preset ? 'custom' : preset.key;

  return (
    <div className="flex flex-col gap-2">
      {label && <span className="text-[15px] font-semibold">{label}</span>}
      <ChoiceList<StartKey>
        label={label || '시작 날짜'}
        name={name}
        {...(row && { row })}
        value={selected}
        onChange={(key) => {
          const o = options.find((x) => x.key === key);
          if (o) {
            setCustom(false);
            onChange(o.date);
          } else setCustom(true);
        }}
        options={[
          ...options.map((o) => ({ value: o.key, label: o.label })),
          {
            value: 'custom' as const,
            label: '날짜 선택',
            extra: <DateField value={value} onChange={onChange} label="시작 날짜" />,
          },
        ]}
      />
      {value < today && (
        <Notice>
          {dayLabel(value)}은(는) 이미 지난 날짜예요. 지난 배달 내역이 바뀔 수 있어요.
        </Notice>
      )}
    </div>
  );
}
