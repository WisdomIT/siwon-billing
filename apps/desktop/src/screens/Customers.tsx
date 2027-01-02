/** 고객 관리: 검색·종류 거르기·정렬. 100곳이 넘어도 찾기 쉽게 (표 한 줄 = 고객 한 곳) */
import { computeMonth, customerRules, type CustomerRow } from '@siwon/commands';
import { resolveVersion, type YM } from '@siwon/engine';
import { Search, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { monthLabel, won } from '../lib/format';
import { customerPriceLabel } from '../lib/prices';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { DataTable, TableScroll, Td, Th } from '../components/ui/data-table';
import { PageHead } from '../components/ui/page-head';
import { Segmented } from '../components/ui/segmented';
import { patternText } from '../ui/PatternEditor';

type Filter = 'all' | 'household' | 'company';
type Sort = 'name' | 'recent' | 'amount';

interface Props {
  month: YM;
  onOpenCustomer: (id: number) => void;
  onNewCustomer: () => void;
}

/** 검색어: 이름·전화(숫자만 비교)·주소 */
export function matchesCustomer(c: CustomerRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return (
    c.name.toLowerCase().includes(q) ||
    (c.address ?? '').toLowerCase().includes(q) ||
    (digits.length >= 3 && (c.phone ?? '').replace(/\D/g, '').includes(digits))
  );
}

export function Customers({ month, onOpenCustomer, onNewCustomer }: Props) {
  const state = useData();
  const today = localClock().today;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [withArchived, setWithArchived] = useState(false);
  const [sort, setSort] = useState<Sort>('name');

  const rows = useMemo(
    () =>
      state.customers.map((c) => {
        let total: number | null = null;
        let count = 0;
        try {
          const r = computeMonth(state, c.id, month);
          total = r.draft.total;
          count = r.calendar.days.reduce((s, d) => s + d.quantity, 0);
        } catch {
          // 계산할 수 없는 고객은 '계산 안 됨'으로 보여 준다 (total = null 그대로)
        }
        const pattern = resolveVersion(customerRules(state, c.id).patternVersions, today);
        return {
          c,
          total,
          count,
          pattern: pattern ? patternText(pattern.quantities, c.type, c.unit_label) : '시작 전',
          price: customerPriceLabel(state, c.id, today).label,
        };
      }),
    [state, month, today],
  );

  const pool = rows.filter(({ c }) => withArchived || !c.archived_at);
  const archivedCount = state.customers.filter((c) => c.archived_at).length;
  const shown = pool
    .filter(({ c }) => filter === 'all' || c.type === filter)
    .filter(({ c }) => matchesCustomer(c, query))
    .sort((a, b) =>
      sort === 'name'
        ? a.c.name.localeCompare(b.c.name, 'ko')
        : sort === 'recent'
          ? b.c.id - a.c.id
          : (b.total ?? 0) - (a.total ?? 0),
    );

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <PageHead
        title="고객"
        meta={`${pool.length}곳`}
        actions={
          <Button variant="primary" onClick={onNewCustomer}>
            <UserPlus size={18} aria-hidden /> 새 고객
          </Button>
        }
      />
      <Card className="flex min-h-0 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3">
          <label className="flex h-11 min-w-56 flex-1 basis-64 items-center gap-2 rounded-lg border border-solid border-zinc-200 bg-white px-3 text-zinc-500 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-zinc-950 sm:max-w-80">
            <Search size={18} aria-hidden />
            <input
              type="search"
              className="w-full border-0 bg-transparent p-0 text-[15px] text-zinc-950 outline-none"
              value={query}
              placeholder="이름 · 전화번호 · 주소 검색"
              aria-label="고객 검색"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Segmented
            label="고객 종류"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `전체 ${pool.length}` },
              {
                value: 'household',
                label: `가정 ${pool.filter(({ c }) => c.type === 'household').length}`,
              },
              {
                value: 'company',
                label: `회사 ${pool.filter(({ c }) => c.type === 'company').length}`,
              },
            ]}
          />
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {archivedCount > 0 && (
              <label className="flex min-h-11 items-center gap-2 text-[15px] font-medium">
                <input
                  type="checkbox"
                  className="m-0 size-[18px] accent-zinc-950"
                  checked={withArchived}
                  onChange={(e) => setWithArchived(e.target.checked)}
                />
                보관한 고객 포함 ({archivedCount})
              </label>
            )}
            <select
              className="h-11 cursor-pointer rounded-lg border border-solid border-zinc-200 bg-white px-3 text-[15px] font-medium text-zinc-950"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label="정렬"
            >
              <option value="name">이름순</option>
              <option value="recent">최근 등록순</option>
              <option value="amount">{monthLabel(month)} 금액순</option>
            </select>
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-zinc-600">
            {query ? `'${query}'에 맞는 고객이 없어요.` : '고객이 없어요.'}
          </p>
        ) : (
          <TableScroll className="max-h-[66vh] min-h-0">
            <DataTable className="min-w-[860px]">
              <thead>
                <tr>
                  <Th>이름</Th>
                  <Th>종류</Th>
                  <Th>배달 요일</Th>
                  <Th>기준 가격</Th>
                  <Th>전화번호</Th>
                  <Th className="text-right">{monthLabel(month)} 청구</Th>
                  <Th aria-label="열기" />
                </tr>
              </thead>
              <tbody>
                {shown.map(({ c, total, count, pattern, price }) => (
                  <tr
                    key={c.id}
                    onClick={() => onOpenCustomer(c.id)}
                    className="cursor-pointer hover:bg-zinc-50"
                  >
                    <Td>
                      <div className="flex flex-wrap items-center gap-2 font-semibold">
                        {c.name}
                        {c.archived_at && <Badge>보관</Badge>}
                      </div>
                      {c.address && (
                        <div className="max-w-64 truncate text-sm text-zinc-600">{c.address}</div>
                      )}
                    </Td>
                    <Td>
                      <Badge>{c.type === 'company' ? '회사' : '가정'}</Badge>
                    </Td>
                    <Td>{pattern}</Td>
                    <Td>{price}</Td>
                    <Td className="whitespace-nowrap">{c.phone ?? ''}</Td>
                    <Td className="text-right whitespace-nowrap">
                      {total === null ? (
                        <span className="text-zinc-600">계산 안 됨</span>
                      ) : (
                        <>
                          <span className="text-sm text-zinc-600">
                            {count}
                            {c.unit_label}{' '}
                          </span>
                          <span className="font-semibold">{won(total)}</span>
                        </>
                      )}
                    </Td>
                    <Td className="text-right">
                      <Button
                        size="sm"
                        aria-label={`${c.name} 열기`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenCustomer(c.id);
                        }}
                      >
                        열기
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </TableScroll>
        )}
        <div className="border-t border-zinc-200 px-4 py-2.5 text-sm text-zinc-600">
          {pool.length}곳 중 {shown.length}곳 표시
        </div>
      </Card>
    </div>
  );
}
