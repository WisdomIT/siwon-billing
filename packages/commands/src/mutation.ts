/**
 * 행 단위 변경. 명령은 모두 Mutation 목록으로 바뀌고,
 * 같은 목록을 메모리 상태(applyMutations)와 SQLite(Rust `apply_mutations`)에 똑같이 적용한다.
 * before = 바뀌기 전 행(없으면 null), after = 바뀐 뒤 행(지우면 null).
 * 실행 취소는 before/after를 뒤집어 역순으로 적용한다.
 */
import { PRIMARY_KEYS, type DbState, type TableName, type Tables } from './schema';

export type Mutation = {
  [T in TableName]: { table: T; before: Tables[T] | null; after: Tables[T] | null };
}[TableName];

type AnyRow = Record<string, unknown>;

export type RowKey = Record<string, string | number>;

export function keyOf<T extends TableName>(table: T, row: Tables[T]): RowKey {
  const r = row as unknown as AnyRow;
  return Object.fromEntries(
    PRIMARY_KEYS[table].map((k: string) => [k, r[k] as string | number]),
  ) as RowKey;
}

function sameKey(table: TableName, a: AnyRow, key: RowKey): boolean {
  return PRIMARY_KEYS[table].every((k: string) => a[k] === key[k]);
}

export function mutationKey(m: Mutation): RowKey {
  const row = (m.after ?? m.before) as AnyRow | null;
  if (!row) throw new Error('mutation without rows');
  return keyOf(m.table, row as never);
}

export function findRow<T extends TableName>(
  state: DbState,
  table: T,
  key: RowKey,
): Tables[T] | null {
  const rows = state[table] as unknown as readonly AnyRow[];
  return (rows.find((r) => sameKey(table, r, key)) as Tables[T] | undefined) ?? null;
}

/** 새 행 넣기 / 기존 행 바꾸기 */
export function put<T extends TableName>(state: DbState, table: T, after: Tables[T]): Mutation {
  const before = findRow(state, table, keyOf(table, after));
  return { table, before, after } as Mutation;
}

/** 행 지우기. 없으면 null */
export function remove<T extends TableName>(
  state: DbState,
  table: T,
  key: RowKey,
): Mutation | null {
  const before = findRow(state, table, key);
  return before ? ({ table, before, after: null } as Mutation) : null;
}

export function invert(m: Mutation): Mutation {
  return { table: m.table, before: m.after, after: m.before } as Mutation;
}

/** 순서대로 적용한 새 상태. 입력 상태는 바꾸지 않는다. */
export function applyMutations(state: DbState, mutations: readonly Mutation[]): DbState {
  const next: Record<string, AnyRow[]> = { ...(state as unknown as Record<string, AnyRow[]>) };
  const touched = new Set<string>();
  for (const m of mutations) {
    const key = mutationKey(m);
    if (!touched.has(m.table)) {
      next[m.table] = [...(next[m.table] ?? [])];
      touched.add(m.table);
    }
    const rows = next[m.table] as AnyRow[];
    const i = rows.findIndex((r) => sameKey(m.table, r, key));
    if (m.after) {
      if (i >= 0) rows[i] = m.after as unknown as AnyRow;
      else rows.push(m.after as unknown as AnyRow);
    } else if (i >= 0) {
      rows.splice(i, 1);
    }
  }
  return next as unknown as DbState;
}

/** 숫자 id 테이블의 다음 id */
export function nextId(
  state: DbState,
  table:
    | 'store_price_versions'
    | 'customers'
    | 'pattern_versions'
    | 'customer_price_versions'
    | 'price_plans'
    | 'price_plan_versions'
    | 'adjustments'
    | 'invoices'
    | 'payments',
): number {
  return (state[table] as readonly { id: number }[]).reduce((max, r) => Math.max(max, r.id), 0) + 1;
}

export function nextSeq(state: DbState): number {
  return state.command_log.reduce((max, r) => Math.max(max, r.seq), 0) + 1;
}
