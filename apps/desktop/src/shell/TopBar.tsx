/** 위 줄: 왼쪽은 월 이동, 오른쪽은 실행 취소 묶음 */
import { dates, type YM } from '@siwon/engine';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../components/ui/button';
import { localClock } from '../data/dataStore';
import { addMonths, monthLabel } from '../lib/format';
import { HistoryGroup } from './HistoryGroup';

interface Props {
  month: YM;
  onMonth: (month: YM) => void;
  onOpenHistory: () => void;
}

export function TopBar({ month, onMonth, onOpenHistory }: Props) {
  return (
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-zinc-200 bg-white px-6 py-2">
      <div className="flex items-center gap-2">
        <Button size="icon" aria-label="지난달" onClick={() => onMonth(addMonths(month, -1))}>
          <ChevronLeft size={20} aria-hidden />
        </Button>
        <strong className="min-w-36 text-center text-[22px] font-bold">{monthLabel(month)}</strong>
        <Button size="icon" aria-label="다음 달" onClick={() => onMonth(addMonths(month, 1))}>
          <ChevronRight size={20} aria-hidden />
        </Button>
        <Button variant="ghost" onClick={() => onMonth(dates.monthOf(localClock().today))}>
          이번 달
        </Button>
      </div>
      <HistoryGroup onOpenAll={onOpenHistory} />
    </header>
  );
}
