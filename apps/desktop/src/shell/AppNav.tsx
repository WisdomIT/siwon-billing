/** 왼쪽 메뉴: 화면 이동만 한다. 할 일은 월 표의 [확인 필요], 바꾼 기록은 위 줄의 [변경 기록]에 있다 */
import { CalendarDays, ReceiptText, Settings, Users, Wallet, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn';

export type Tab = 'month' | 'customers' | 'closing' | 'payments' | 'settings';

const ITEMS: { tab: Tab; label: string; icon: LucideIcon; divider?: boolean }[] = [
  { tab: 'month', label: '월 표', icon: CalendarDays },
  { tab: 'customers', label: '고객', icon: Users },
  { tab: 'closing', label: '마감', icon: ReceiptText },
  { tab: 'payments', label: '수금', icon: Wallet },
  { tab: 'settings', label: '설정', icon: Settings, divider: true },
];

interface Props {
  /** 지금 화면. 메뉴에 없는 화면(변경 기록)이면 null */
  tab: Tab | null;
  onGo: (tab: Tab) => void;
}

export function AppNav({ tab, onGo }: Props) {
  return (
    <aside className="flex w-56 shrink-0 flex-col gap-4 border-r border-zinc-200 bg-white px-3 py-4">
      <div className="flex h-8 items-baseline gap-2 px-2">
        <span className="text-[17px] font-bold">시원국반찬</span>
        <span className="text-[13px] text-zinc-500">빌링</span>
      </div>
      <nav aria-label="화면" className="flex flex-col gap-1">
        {ITEMS.map(({ tab: t, label, icon: Icon, divider }) => {
          const on = t === tab;
          return (
            <div key={t} className={cn(divider && 'mt-2 border-t border-zinc-200 pt-3')}>
              <button
                type="button"
                aria-current={on ? 'page' : undefined}
                onClick={() => onGo(t)}
                className={cn(
                  'flex h-11 w-full cursor-pointer items-center justify-start gap-3 rounded-lg border-0 px-3 text-base',
                  on
                    ? 'bg-zinc-100 font-semibold text-zinc-950 hover:bg-zinc-100'
                    : 'bg-transparent font-medium text-zinc-700 hover:bg-zinc-100',
                )}
              >
                <Icon size={20} aria-hidden />
                {label}
              </button>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
