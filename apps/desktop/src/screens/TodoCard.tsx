/**
 * 월 표 위 [확인 필요]: 인원 미입력, 지난달 마감 전 (#31 결정).
 * 공휴일 "쉬나요?"와 확인할 칸은 여기서만 알 수 있어서 함께 둔다. 미수금은 수금 화면에서 본다.
 * 없으면 한 줄만 보인다.
 */
import { dates, type YM } from '@siwon/engine';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { closingRows, summarize } from '../lib/closing';
import { missingEntries } from '../lib/daily';
import { addMonths, dayLabel, monthLabel, shortDay } from '../lib/format';
import { holidaySuggestions, monthWarnings } from '../lib/suggest';

interface Props {
  month: YM;
  onOpenStoreDay: (date: string, mode?: 'closed' | 'normal') => void;
  /** 그 달의 마감 화면으로 간다 */
  onOpenClosing: (month: YM) => void;
  /** 인원 입력 창을 그 날짜로 연다 */
  onOpenOrders: (date: string) => void;
}

function Row({
  title,
  sub,
  action,
  alert,
}: {
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  alert?: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-200 px-4 py-3 first:border-t-0">
      <CircleAlert
        size={20}
        aria-hidden
        className={alert ? 'shrink-0 text-alert' : 'shrink-0 text-zinc-500'}
      />
      <div className="min-w-0 flex-1 basis-60">
        <div className="text-base font-semibold">{title}</div>
        {sub && <div className="text-sm text-zinc-600">{sub}</div>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </li>
  );
}

export function TodoCard({ month, onOpenStoreDay, onOpenClosing, onOpenOrders }: Props) {
  const state = useData();
  const today = localClock().today;
  const suggestions = useMemo(() => holidaySuggestions(state, month), [state, month]);
  const warnings = useMemo(() => monthWarnings(state, month), [state, month]);
  const missing = useMemo(() => missingEntries(state, today), [state, today]);
  const dueToday = missing.filter((m) => m.date === today);
  const overdue = missing.filter((m) => m.date < today);
  const overdueDays = new Set(overdue.map((m) => m.date)).size;
  // 지난달에 아직 발행하지 않은 영수증 (발행할 수 있는 곳 + 인원 미입력으로 막힌 곳)
  const lastMonth = addMonths(dates.monthOf(today), -1);
  const unissued = useMemo(() => {
    const sum = summarize(closingRows(state, lastMonth, localClock()));
    return sum.ready.length + sum.blocked.length;
  }, [state, lastMonth]);

  const count =
    (dueToday.length > 0 ? 1 : 0) +
    (overdue.length > 0 ? 1 : 0) +
    (unissued > 0 ? 1 : 0) +
    suggestions.length +
    warnings.length;

  if (count === 0) {
    return (
      <Card className="flex max-w-3xl items-center gap-3 px-4 py-3">
        <CircleCheck size={20} aria-hidden className="shrink-0 text-zinc-700" />
        <span className="text-[15px] font-medium">확인할 것이 없어요.</span>
      </Card>
    );
  }

  // 검은 기본 단추는 하나만: 가장 먼저 할 일에 준다
  const primary = dueToday.length > 0 ? 'today' : overdue.length > 0 ? 'overdue' : null;

  return (
    <Card className="max-w-3xl">
      <CardHeader title="확인 필요" meta={<Badge alert>{count}</Badge>} />
      <ul className="m-0 list-none p-0">
        {dueToday.length > 0 && (
          <Row
            alert
            title={`오늘 인원 미입력 ${dueToday.length}곳`}
            action={
              <Button
                variant={primary === 'today' ? 'primary' : 'outline'}
                onClick={() => onOpenOrders(today)}
              >
                인원 입력
              </Button>
            }
          />
        )}
        {overdue[0] && (
          <Row
            alert
            title={`지난 날짜 인원 미입력 ${overdueDays}일`}
            sub={`${shortDay(overdue[0].date)}부터 · 미입력일은 0으로 계산됩니다`}
            action={
              <Button
                variant={primary === 'overdue' ? 'primary' : 'outline'}
                onClick={() => onOpenOrders(overdue[0]!.date)}
              >
                인원 입력
              </Button>
            }
          />
        )}
        {unissued > 0 && (
          <Row
            title={`${monthLabel(lastMonth)} 마감 전`}
            sub={`영수증 ${unissued}곳 발행 전`}
            action={<Button onClick={() => onOpenClosing(lastMonth)}>마감으로 이동</Button>}
          />
        )}
        {suggestions.map((s) => (
          <Row
            key={s.date}
            title={`${dayLabel(s.date)} ${s.name}인데 쉬나요?`}
            sub={`배달 ${s.customers}곳`}
            action={
              <>
                <Button onClick={() => onOpenStoreDay(s.date, 'closed')}>쉬어요</Button>
                <Button onClick={() => onOpenStoreDay(s.date, 'normal')}>배달해요</Button>
              </>
            }
          />
        ))}
        {warnings.map((w) => (
          <Row
            key={`${w.customerId}-${w.date}`}
            title={`${w.name} ${dayLabel(w.date, false)}`}
            sub={w.text}
          />
        ))}
      </ul>
    </Card>
  );
}
