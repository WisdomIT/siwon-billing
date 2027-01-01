/**
 * 미리보기 — 변경 전/후 상태로 영향받는 고객·월을 다시 계산해 비교한다 (COMMANDS.md 실행 흐름).
 * 문서의 "임시 트랜잭션 + ROLLBACK"을 메모리 사본으로 대신한다(HISTORY D35). 결과는 같다.
 */
import {
  dates,
  diffCalendars,
  EngineError,
  type DayChange,
  type LockCode,
  type YM,
  type YMD,
} from '@siwon/engine';
import { computeMonth, issuedMonthsOf, lockedThroughOf, type MonthResult } from './bridge';
import { CommandError } from './errors';
import type { Mutation } from './mutation';
import type { DbState, TableName } from './schema';

export interface CustomerMonthImpact {
  customerId: number;
  month: YM;
  /** 수량·단가가 바뀐 날짜 */
  changes: DayChange[];
  /** 지난 날짜(잠긴 날짜·발행된 달) 중 바뀐 날짜 */
  lockedChanges: YMD[];
  /** 청구금액. 계산할 수 없으면 null (예: 가게 단가가 아직 없음) */
  totalBefore: number | null;
  totalAfter: number | null;
  /** 이미 청구서를 발행한 달인지 */
  issued: boolean;
}

export interface Impact {
  codes: LockCode[];
  lockedThrough: YMD | null;
  /** 비교한 달 범위 (포함) */
  range: { from: YM; to: YM } | null;
  items: CustomerMonthImpact[];
}

/** 달력·청구금액에 영향을 주는 테이블 */
const CUSTOMER_TABLES: readonly TableName[] = [
  'customers',
  'pattern_versions',
  'customer_price_versions',
  'day_overrides',
  'adjustments',
];
const STORE_TABLES: readonly TableName[] = [
  'store_price_versions',
  'price_plans',
  'price_plan_versions',
  'store_days',
  'store_day_exceptions',
];

const DATE_FIELDS = ['effective_from', 'date', 'move_to'] as const;

function addMonths(month: YM, n: number): YM {
  const { y, m } = dates.parseYm(month);
  const total = y * 12 + (m - 1) + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function monthsBetween(from: YM, to: YM): YM[] {
  const out: YM[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

function tryCompute(state: DbState, customerId: number, month: YM): MonthResult | null {
  try {
    return computeMonth(state, customerId, month);
  } catch (e) {
    if (e instanceof EngineError) return null;
    throw e;
  }
}

/**
 * 안 적은 날에 수량을 처음 적은 날짜 (BILLING_LOGIC §9 예외).
 * 사람이 그날 수량을 직접 적은 경우만이다. 규칙을 바꿔 지난 날이 채워지는 것은 해당하지 않는다.
 */
function firstEntries(before: MonthResult | null, after: MonthResult | null): YMD[] {
  if (!before || !after) return [];
  const still = new Set(after.calendar.unconfirmed.map((u) => u.date));
  const entered = new Set(
    after.calendar.days.filter((d) => d.quantityOverridden).map((d) => d.date),
  );
  return before.calendar.unconfirmed
    .map((u) => u.date)
    .filter((d) => !still.has(d) && entered.has(d));
}

export function computeImpact(
  before: DbState,
  after: DbState,
  mutations: readonly Mutation[],
  today: YMD,
): Impact {
  const lockedThrough = lockedThroughOf(before, today);
  const relevant = mutations.filter(
    (m) => CUSTOMER_TABLES.includes(m.table) || STORE_TABLES.includes(m.table),
  );
  if (relevant.length === 0) return { codes: [], lockedThrough, range: null, items: [] };

  // 영향받는 고객: 가게 전체 규칙이 바뀌면 모든 고객, 아니면 해당 고객만
  const storeWide = relevant.some((m) => STORE_TABLES.includes(m.table));
  const customerIds = new Set<number>();
  if (storeWide) {
    for (const c of [...before.customers, ...after.customers]) customerIds.add(c.id);
  }
  // 영향받는 날짜 범위: 바뀐 행에 적힌 날짜들 (전·후 모두)
  const touched: YMD[] = [];
  for (const m of relevant) {
    for (const row of [m.before, m.after]) {
      if (!row) continue;
      const r = row as unknown as Record<string, unknown>;
      if (!storeWide) {
        const cid = m.table === 'customers' ? r['id'] : r['customer_id'];
        if (typeof cid === 'number') customerIds.add(cid);
      }
      for (const f of DATE_FIELDS) if (typeof r[f] === 'string') touched.push(r[f]);
      if (typeof r['month'] === 'string') touched.push(`${r['month']}-01`);
    }
  }
  if (touched.length === 0) return { codes: [], lockedThrough, range: null, items: [] };
  touched.sort();
  const min = touched[0] as YMD;
  const max = touched[touched.length - 1] as YMD;
  // 대체 배달은 앞뒤 14일까지 다른 달로 넘어갈 수 있다. 끝은 최소 다음 달까지 보여 준다.
  const from = dates.monthOf(dates.addDays(min, -14));
  const toCandidate = dates.monthOf(dates.addDays(max, 14));
  const nextMonth = addMonths(dates.monthOf(today), 1);
  const to = toCandidate > nextMonth ? toCandidate : nextMonth;

  const items: CustomerMonthImpact[] = [];
  const codes = new Set<LockCode>();
  for (const customerId of [...customerIds].sort((a, b) => a - b)) {
    const issuedMonths = issuedMonthsOf(before, customerId);
    for (const month of monthsBetween(from, to)) {
      const b = tryCompute(before, customerId, month);
      const a = tryCompute(after, customerId, month);
      if (b && !a) {
        // 계산되던 달이 바꾼 뒤 계산이 안 되면 적용하지 않는다
        throw new CommandError(
          'CALCULATION_FAILED',
          '바꾸고 나면 가게 기본 단가가 없는 날짜가 생겨요. 기본 단가를 먼저 정해 주세요.',
          `customer ${customerId} ${month}`,
        );
      }
      const diff = diffCalendars(b?.calendar.days ?? [], a?.calendar.days ?? [], {
        lockedThrough,
        issuedMonths,
        firstEntryDates: firstEntries(b, a),
      });
      const totalBefore = b ? b.draft.total : null;
      const totalAfter = a ? a.draft.total : null;
      if (diff.changes.length === 0 && totalBefore === totalAfter) continue;
      const issued = issuedMonths.includes(month);
      diff.codes.forEach((c) => codes.add(c));
      // 조정만 바뀌어도 발행된 달의 금액이 달라지면 재발행/다음 달 정정이 필요하다
      if (issued) codes.add('ISSUED_MONTH_AFFECTED');
      items.push({
        customerId,
        month,
        changes: diff.changes,
        lockedChanges: diff.lockedChanges,
        totalBefore,
        totalAfter,
        issued,
      });
    }
  }
  const order: LockCode[] = ['RETROACTIVE_CHANGE', 'ISSUED_MONTH_AFFECTED'];
  return {
    codes: order.filter((c) => codes.has(c)),
    lockedThrough,
    range: { from, to },
    items,
  };
}
