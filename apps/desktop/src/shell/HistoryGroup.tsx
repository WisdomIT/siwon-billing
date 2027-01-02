/**
 * 실행 취소 · 다시 하기 · 변경 기록을 한 묶음으로 (위 줄 오른쪽).
 * 변경 기록 목록은 눌렀을 때만 보인다.
 */
import { ChevronDown, History, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { cn } from '../lib/cn';
import { timeLabel } from '../lib/format';
import { recentChanges } from '../lib/suggest';
import { useApply } from '../ui/apply';

const item =
  'inline-flex h-11 cursor-pointer items-center gap-2 rounded-none border-0 bg-white px-3.5 text-[15px] font-medium text-zinc-950 hover:not-disabled:bg-zinc-100 disabled:cursor-default disabled:opacity-45';

interface Props {
  /** 변경 기록 전체 화면으로 */
  onOpenAll: () => void;
}

export function HistoryGroup({ onOpenAll }: Props) {
  const state = useData();
  const { undo, redo, undoLabel, redoLabel } = useApply();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const today = localClock().today;
  const recent = useMemo(() => recentChanges(state, 8), [state]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrap} className="relative">
      <div
        role="group"
        aria-label="실행 취소와 변경 기록"
        className="inline-flex overflow-hidden rounded-lg border border-zinc-200 bg-white"
      >
        <button
          type="button"
          className={item}
          onClick={() => void undo()}
          disabled={!undoLabel}
          title={undoLabel ? `실행 취소: ${undoLabel} (Ctrl+Z)` : ''}
        >
          <Undo2 size={18} aria-hidden /> 실행 취소
        </button>
        <button
          type="button"
          className={cn(item, 'border-l border-zinc-200')}
          onClick={() => void redo()}
          disabled={!redoLabel}
          title={redoLabel ? `다시 하기: ${redoLabel}` : ''}
        >
          <Redo2 size={18} aria-hidden /> 다시 하기
        </button>
        <button
          type="button"
          className={cn(item, 'border-l border-zinc-200')}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <History size={18} aria-hidden /> 변경 기록
          <ChevronDown size={16} aria-hidden />
        </button>
      </div>
      {open && (
        <div
          role="dialog"
          aria-label="변경 기록"
          className="absolute top-full right-0 z-30 mt-2 w-96 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg"
        >
          <div className="border-b border-zinc-200 px-4 py-3 text-base font-bold">변경 기록</div>
          {recent.length === 0 ? (
            <p className="m-0 px-4 py-4 text-[15px] text-zinc-600">아직 변경한 것이 없어요.</p>
          ) : (
            <ol className="m-0 max-h-96 list-none overflow-y-auto p-0">
              {recent.map((r, i) => (
                <li
                  key={r.batchId}
                  className={cn(
                    'flex flex-col gap-1 px-4 py-2.5',
                    i > 0 && 'border-t border-zinc-200',
                  )}
                >
                  <span className={cn('text-[15px]', i === 0 && undoLabel && 'font-semibold')}>
                    {r.summary}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-[13px] text-zinc-600">
                    {timeLabel(r.at, today)}
                    {i === 0 && undoLabel && <Badge>다음 실행 취소 대상</Badge>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <div className="border-t border-zinc-200 px-2 py-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false);
                onOpenAll();
              }}
            >
              변경 기록 전체 보기
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
