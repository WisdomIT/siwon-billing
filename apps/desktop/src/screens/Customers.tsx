/** 고객 관리: 검색·종류 거르기·정렬. 100곳이 넘어도 찾기 쉽게 (표 한 줄 = 고객 한 곳) */
import { computeMonth, customerRules, type CustomerRow } from '@siwon/commands';
import { resolveVersion, type YM } from '@siwon/engine';
import { Search, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { monthLabel, won } from '../lib/format';
import { customerPriceLabel } from '../lib/prices';
import { patternText } from '../ui/PatternEditor';

type Filter = 'all' | 'household' | 'company' | 'archived';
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

  const counts = {
    all: state.customers.filter((c) => !c.archived_at).length,
    household: state.customers.filter((c) => !c.archived_at && c.type === 'household').length,
    company: state.customers.filter((c) => !c.archived_at && c.type === 'company').length,
    archived: state.customers.filter((c) => c.archived_at).length,
  };

  const shown = rows
    .filter(({ c }) =>
      filter === 'archived'
        ? !!c.archived_at
        : !c.archived_at && (filter === 'all' || c.type === filter),
    )
    .filter(({ c }) => matchesCustomer(c, query))
    .sort((a, b) =>
      sort === 'name'
        ? a.c.name.localeCompare(b.c.name, 'ko')
        : sort === 'recent'
          ? b.c.id - a.c.id
          : (b.total ?? 0) - (a.total ?? 0),
    );

  const labels: Record<Filter, string> = {
    all: '전체',
    household: '가정',
    company: '회사',
    archived: '보관한 고객',
  };

  return (
    <section className="page wide">
      <div className="page-head">
        <h2>고객 관리</h2>
        <button className="primary" onClick={onNewCustomer}>
          <UserPlus size={20} aria-hidden /> 새 고객
        </button>
      </div>
      <div className="toolbar">
        <label className="search">
          <Search size={20} aria-hidden />
          <input
            type="search"
            value={query}
            placeholder="이름·전화번호·주소로 찾기"
            aria-label="고객 찾기"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="segmented" role="group" aria-label="고객 종류">
          {(Object.keys(labels) as Filter[]).map((f) => (
            <button
              key={f}
              className={filter === f ? 'on' : ''}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {labels[f]} {counts[f]}
            </button>
          ))}
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="정렬">
          <option value="name">이름순</option>
          <option value="recent">최근 등록순</option>
          <option value="amount">{monthLabel(month)} 금액 큰 순</option>
        </select>
      </div>

      <div className="table-wrap">
        <table className="list-table">
          <thead>
            <tr>
              <th>이름</th>
              <th>종류</th>
              <th>배달 요일</th>
              <th>기준 가격</th>
              <th>전화번호</th>
              <th>주소</th>
              <th className="num">{monthLabel(month)}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ c, total, count, pattern, price }) => (
              <tr key={c.id} onClick={() => onOpenCustomer(c.id)} className="clickable">
                <td>
                  <button className="link" onClick={() => onOpenCustomer(c.id)}>
                    {c.name}
                  </button>
                </td>
                <td>{c.type === 'company' ? '회사' : '가정'}</td>
                <td>{pattern}</td>
                <td>{price}</td>
                <td className="nowrap">{c.phone ?? ''}</td>
                <td className="ellipsis">{c.address ?? ''}</td>
                <td className="num nowrap">
                  {total === null ? (
                    <span className="muted">계산 안 됨</span>
                  ) : (
                    <>
                      <span className="muted small">
                        {count}
                        {c.unit_label}{' '}
                      </span>
                      {won(total)}
                    </>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="muted empty-row">
                  {query ? `'${query}'에 맞는 고객이 없어요.` : '고객이 없어요.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
