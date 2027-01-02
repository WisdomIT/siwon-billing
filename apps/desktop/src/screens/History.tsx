/** 변경 기록 전체: 날짜별로 묶어 보여 준다. 검색할 수 있고, 오래된 기록은 [이전 기록 더 보기]로 펼친다 */
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, timeLabel } from '../lib/format';
import { recentChanges } from '../lib/suggest';
import { useApply } from '../ui/apply';

const STEP = 50;

export function History() {
  const state = useData();
  const { undoLabel } = useApply();
  const today = localClock().today;
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(STEP);
  const all = useMemo(() => recentChanges(state, Number.MAX_SAFE_INTEGER), [state]);
  const q = query.trim();
  const matched = q ? all.filter((r) => r.summary.includes(q)) : all;
  const shown = matched.slice(0, limit);
  // 날짜별 묶음 (최근 날짜가 위)
  const groups: { day: string; items: typeof shown }[] = [];
  for (const r of shown) {
    const day = r.at.slice(0, 10);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(r);
    else groups.push({ day, items: [r] });
  }
  const nextUndo = undoLabel ? all[0]?.batchId : undefined;

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="m-0 text-[26px] font-bold">변경 기록</h1>
        <span className="text-[15px] text-zinc-600">
          {q ? `${all.length}건 중 ${matched.length}건` : `${all.length}건`}
        </span>
      </div>
      <Card className="flex min-h-0 max-w-4xl flex-col overflow-hidden">
        <div className="border-b border-zinc-200 px-4 py-3">
          <label className="flex h-11 max-w-80 items-center gap-2 rounded-lg border border-solid border-zinc-200 px-3 text-zinc-500 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-zinc-950">
            <Search size={18} aria-hidden />
            <input
              type="search"
              className="w-full border-0 bg-transparent p-0 text-[15px] text-zinc-950 outline-none"
              value={query}
              placeholder="고객 · 내용 검색"
              aria-label="변경 기록 검색"
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(STEP);
              }}
            />
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-zinc-600">
            {q ? `'${q}'에 맞는 기록이 없어요.` : '아직 변경한 것이 없어요.'}
          </p>
        ) : (
          <div className="max-h-[66vh] min-h-0 overflow-y-auto">
            {groups.map((g) => (
              <section key={g.day}>
                <h2 className="sticky top-0 m-0 border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-[13px] font-semibold text-zinc-700">
                  {g.day === today ? `오늘 · ${dayLabel(g.day)}` : dayLabel(g.day)}
                </h2>
                <ul className="m-0 list-none p-0">
                  {g.items.map((r) => (
                    <li
                      key={r.batchId}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-zinc-200 px-4 py-2.5 text-[15px]"
                    >
                      <span className="w-24 shrink-0 text-zinc-600">
                        {timeLabel(r.at, r.at.slice(0, 10))}
                      </span>
                      <span
                        className={
                          r.batchId === nextUndo ? 'min-w-0 flex-1 font-semibold' : 'min-w-0 flex-1'
                        }
                      >
                        {r.summary}
                      </span>
                      {r.batchId === nextUndo && <Badge>다음 실행 취소 대상</Badge>}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        {matched.length > limit && (
          <div className="border-t border-zinc-200 px-4 py-2">
            <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + STEP)}>
              이전 기록 더 보기 ({matched.length - limit}건)
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
