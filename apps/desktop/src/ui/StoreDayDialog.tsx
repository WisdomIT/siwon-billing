import type { Command } from '@siwon/commands';
import { dates } from '@siwon/engine';
import { useMemo, useState } from 'react';
import { dataStore } from '../data/dataStore';
import { useData } from '../data/useData';
import { impactLines } from '../lib/impact';
import { dayLabel } from '../lib/format';
import { useApply } from './apply';
import { DateField } from './DateField';
import { Notice } from './Notice';
import { Modal } from './Modal';

type Mode = 'normal' | 'closed' | 'move';

interface Props {
  date: string;
  /** 처음 고를 선택지 (할 일의 [다른 날로] → 'move') */
  initialMode?: Mode;
  onClose: () => void;
}

/** 날짜 머리 클릭: 가게 일정 — 이날 쉼 / 다른 날로 옮김 / 평소대로 (UX.md) */
export function StoreDayDialog({ date, initialMode, onClose }: Props) {
  const state = useData();
  const { apply, preview } = useApply();
  const current = state.store_days.find((s) => s.date === date);
  const holiday = state.holidays.find((h) => h.date === date);
  const [mode, setMode] = useState<Mode>(current?.kind ?? initialMode ?? 'closed');
  const [moveTo, setMoveTo] = useState(current?.move_to ?? dates.addDays(date, -1));
  const [note, setNote] = useState(
    current?.public_note ?? (holiday ? `${holiday.name} 휴무` : '가게 휴무'),
  );
  const [memo, setMemo] = useState(current?.internal_memo ?? '');

  const { commands, summary } = useMemo((): { commands: Command[]; summary: string } => {
    const label = dayLabel(date, false);
    if (mode === 'normal') {
      return current
        ? { commands: [{ type: 'storeDay.clear', date }], summary: `${label} 가게 일정 지우기` }
        : { commands: [], summary: '' };
    }
    return {
      commands: [
        {
          type: 'storeDay.set',
          date,
          kind: mode,
          ...(mode === 'move' && { moveTo }),
          ...(note.trim() && { publicNote: note }),
          ...(memo.trim() && { internalMemo: memo }),
        },
      ],
      summary:
        mode === 'closed'
          ? `${label} 가게 쉼`
          : `${label} 배달을 ${dayLabel(moveTo, false)}로 옮김`,
    };
  }, [mode, moveTo, note, memo, date, current]);

  const result = commands.length ? preview(commands, summary) : null;
  const lines = result && 'prepared' in result ? impactLines(dataStore.state, result.prepared) : [];

  const submit = async () => {
    if (!commands.length) return onClose();
    if (await apply(commands, summary)) onClose();
  };

  return (
    <Modal
      title={`${dayLabel(date)} 가게 일정${holiday ? ` · ${holiday.name}` : ''}`}
      onClose={onClose}
      wide
      actions={
        <>
          <button
            className="primary"
            onClick={() => void submit()}
            disabled={result !== null && 'message' in result}
          >
            적용
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <fieldset className="choices">
        <legend>이날 배달은 어떻게 하나요?</legend>
        <label className="choice">
          <input type="radio" checked={mode === 'closed'} onChange={() => setMode('closed')} />
          이날 쉬어요 (모든 배달 빠짐)
        </label>
        <label className="choice">
          <input type="radio" checked={mode === 'move'} onChange={() => setMode('move')} />
          다른 날로 옮겨요
          {mode === 'move' && (
            <DateField
              value={moveTo}
              min={dates.addDays(date, -14)}
              max={dates.addDays(date, 14)}
              onChange={setMoveTo}
              label="옮길 날짜"
            />
          )}
        </label>
        <label className="choice">
          <input type="radio" checked={mode === 'normal'} onChange={() => setMode('normal')} />
          평소대로 배달해요
        </label>
      </fieldset>
      {mode !== 'normal' && (
        <div className="form-grid">
          <label className="span2">
            영수증에 보일 말
            <input value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="span2">
            메모 (화면에만 보여요)
            <input value={memo} onChange={(e) => setMemo(e.target.value)} />
          </label>
        </div>
      )}
      <div className="preview-box">
        <strong>미리보기</strong>
        {result && 'message' in result ? (
          <Notice>{result.message}</Notice>
        ) : lines.length ? (
          <ul className="impact-list">
            {lines.map((l) => (
              <li key={`${l.customerId}-${l.month}`}>{l.text}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">바뀌는 배달이 없어요.</p>
        )}
      </div>
    </Modal>
  );
}
