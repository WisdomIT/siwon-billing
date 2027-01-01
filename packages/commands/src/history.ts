/**
 * 적용·실행 취소·다시 실행 준비 (COMMANDS.md 실행 흐름, 실행 취소 규칙)
 *
 * prepare*() → 미리보기(impact)와 확인 필요 여부 → assertConfirmed() → mutations를 Rust에 저장
 * → 성공하면 nextState로 교체. prepare*()는 아무것도 저장하지 않는다.
 */
import type { LockCode } from '@siwon/engine';
import { CommandError } from './errors';
import { handle } from './handlers';
import { computeImpact, type Impact } from './impact';
import {
  applyMutations,
  invert,
  nextSeq,
  put,
  remove,
  mutationKey,
  type Mutation,
} from './mutation';
import type { CommandLogRow, DbState, InvoiceRow } from './schema';
import type { Batch, Clock, Command } from './types';

export interface Prepared {
  kind: 'apply' | 'undo' | 'redo';
  batchId: string;
  summary: string;
  /** 저장할 행 변경 전부(command_log 포함). 이 순서대로 한 트랜잭션에서 적용 */
  mutations: Mutation[];
  /** 저장 직전 DB의 다음 seq와 같아야 한다(앱 상태와 DB가 어긋났는지 확인) */
  expectedNextSeq: number;
  nextState: DbState;
  impact: Impact;
  /** 사장님 확인이 필요한 것 */
  requires: {
    /** 지난 날짜의 배달 내역이 바뀜 (RETROACTIVE_CHANGE) */
    retroactive: boolean;
    /** 발행한 청구서의 달이 바뀜 (ISSUED_MONTH_AFFECTED) → 재발행/다음 달 정정 안내 */
    issuedMonth: boolean;
    /** 발행·입금을 실행 취소함 (COMMANDS.md: 한 번 더 확인) */
    moneyRecords: boolean;
  };
}

export interface Confirmations {
  retroactive?: boolean;
  issuedMonth?: boolean;
  moneyRecords?: boolean;
}

const MONEY_TABLES = new Set(['invoices', 'payments']);

function requiresOf(impact: Impact, moneyRecords: boolean): Prepared['requires'] {
  const has = (c: LockCode) => impact.codes.includes(c);
  return {
    retroactive: has('RETROACTIVE_CHANGE'),
    issuedMonth: has('ISSUED_MONTH_AFFECTED'),
    moneyRecords,
  };
}

/** 확인이 필요한데 받지 않았으면 거부 */
export function assertConfirmed(prepared: Prepared, given: Confirmations): void {
  const r = prepared.requires;
  if (r.retroactive && !given.retroactive) {
    const n = new Set(prepared.impact.items.flatMap((i) => i.lockedChanges)).size;
    throw new CommandError(
      'NEEDS_CONFIRMATION',
      `지난 날짜 ${n}일의 배달 내역이 바뀝니다. 확인을 눌러야 적용돼요.`,
      'RETROACTIVE_CHANGE',
    );
  }
  if (r.issuedMonth && !given.issuedMonth) {
    throw new CommandError(
      'NEEDS_CONFIRMATION',
      '이미 발행한 청구서의 달이 바뀝니다. 다시 발행할지, 다음 달에 정정할지 골라 주세요.',
      'ISSUED_MONTH_AFFECTED',
    );
  }
  if (r.moneyRecords && !given.moneyRecords) {
    throw new CommandError(
      'NEEDS_CONFIRMATION',
      '청구서 발행이나 입금 기록을 되돌립니다. 한 번 더 확인해 주세요.',
      'MONEY_RECORDS',
    );
  }
}

function runCommands(
  state: DbState,
  commands: readonly Command[],
  seqs: readonly number[],
  clock: Clock,
): { state: DbState; handled: { resolved: Command; mutations: Mutation[] }[] } {
  let s = state;
  const handled = commands.map((cmd, i) => {
    const h = handle(s, cmd, { ...clock, seq: seqs[i] as number });
    s = applyMutations(s, h.mutations);
    return h;
  });
  return { state: s, handled };
}

/** 새 batch 적용 준비 */
export function prepareBatch(state: DbState, batch: Batch, clock: Clock): Prepared {
  if (!batch.commands.length) throw new CommandError('INVALID_INPUT', '적용할 내용이 없어요.');
  if (!batch.id) throw new CommandError('INVALID_INPUT', '작업 번호가 없어요.', 'batch.id');
  if (state.command_log.some((r) => r.batch_id === batch.id)) {
    throw new CommandError('CONFLICT', '이미 적용한 작업이에요.', batch.id);
  }
  const seq0 = nextSeq(state);
  const seqs = batch.commands.map((_, i) => seq0 + i);
  const run = runCommands(state, batch.commands, seqs, clock);
  const commandMutations = run.handled.flatMap((h) => h.mutations);
  const impact = computeImpact(state, run.state, commandMutations, clock.today);
  const requires = requiresOf(impact, false);

  // 새 batch가 생기면 다시 실행 목록은 비운다
  const dropRedo: Mutation[] = state.command_log
    .filter((r) => r.undone_at !== null && r.redo_dropped_at === null)
    .map((r) => put(state, 'command_log', { ...r, redo_dropped_at: clock.now }));

  const logRows: CommandLogRow[] = run.handled.map((h, i) => ({
    seq: seqs[i] as number,
    batch_id: batch.id,
    type: h.resolved.type,
    summary: batch.summary,
    payload_json: JSON.stringify(h.resolved),
    inverse_json: JSON.stringify(h.mutations.map(invert)),
    origin: batch.origin,
    retroactive: requires.retroactive ? 1 : 0,
    undone_at: null,
    redo_dropped_at: null,
    created_at: clock.now,
  }));
  const logMutations = logRows.map((r) => put(run.state, 'command_log', r));
  const tail = [...dropRedo, ...logMutations];
  return {
    kind: 'apply',
    batchId: batch.id,
    summary: batch.summary,
    mutations: [...commandMutations, ...tail],
    expectedNextSeq: seq0,
    nextState: applyMutations(run.state, tail),
    impact,
    requires,
  };
}

function batchRows(state: DbState, batchId: string): CommandLogRow[] {
  return state.command_log.filter((r) => r.batch_id === batchId).sort((a, b) => a.seq - b.seq);
}

/**
 * 이 seq까지의 작업은 되돌리거나 다시 하지 않는다.
 * 마이그레이션이 행을 직접 지웠을 때(0005) 그 전 기록이 없는 행을 가리키기 때문이다.
 */
function undoFloor(state: DbState): number {
  const v = Number(state.meta.find((m) => m.key === 'undo_floor_seq')?.value ?? 0);
  return Number.isInteger(v) ? v : 0;
}

/** 되돌릴 수 있는 가장 최근 batch */
export function undoTarget(state: DbState): CommandLogRow[] | null {
  const floor = undoFloor(state);
  const active = state.command_log.filter((r) => r.undone_at === null && r.seq > floor);
  if (!active.length) return null;
  const last = active.reduce((a, b) => (a.seq > b.seq ? a : b));
  return batchRows(state, last.batch_id);
}

/** 다시 실행할 수 있는 batch (가장 나중에 취소한 것 = 취소된 것 중 seq가 가장 작은 것) */
export function redoTarget(state: DbState): CommandLogRow[] | null {
  const floor = undoFloor(state);
  const undone = state.command_log.filter(
    (r) => r.undone_at !== null && r.redo_dropped_at === null && r.seq > floor,
  );
  if (!undone.length) return null;
  const first = undone.reduce((a, b) => (a.seq < b.seq ? a : b));
  return batchRows(state, first.batch_id);
}

/** 가장 최근 batch 실행 취소 준비. 저장해 둔 '바뀌기 전 행'으로 되돌린다. */
export function prepareUndo(state: DbState, clock: Clock): Prepared {
  const rows = undoTarget(state);
  if (!rows) throw new CommandError('NOTHING_TO_UNDO', '되돌릴 작업이 없어요.');
  const first = rows[0] as CommandLogRow;
  let s = state;
  const mutations: Mutation[] = [];
  let money = false;
  for (const row of [...rows].reverse()) {
    const inverses = (JSON.parse(row.inverse_json) as Mutation[]).reverse();
    for (const inv of inverses) {
      if (MONEY_TABLES.has(inv.table)) money = true;
      let m: Mutation | null;
      if (inv.table === 'invoices' && inv.after === null) {
        // 발행 취소는 지우지 않고 무효로 남긴다 (발행본은 고치거나 지우지 않는다, 절대 규칙 6)
        const current = s.invoices.find((r) => r.id === (inv.before as InvoiceRow).id);
        m = current
          ? put(s, 'invoices', {
              ...current,
              status: 'void',
              voided_at: clock.now,
              void_reason: '실행 취소',
            })
          : null;
      } else if (inv.after) {
        m = put(s, inv.table, inv.after as never);
      } else {
        m = remove(s, inv.table, mutationKey(inv));
      }
      if (m) {
        mutations.push(m);
        s = applyMutations(s, [m]);
      }
    }
  }
  const impact = computeImpact(state, s, mutations, clock.today);
  // 발행이 들어간 batch는 무효 처리로 되돌렸으므로 다시 실행하지 않는다(새로 발행)
  const touchesInvoices = mutations.some((m) => m.table === 'invoices');
  const logMutations = rows.map((r) =>
    put(s, 'command_log', {
      ...r,
      undone_at: clock.now,
      redo_dropped_at: touchesInvoices ? clock.now : null,
    }),
  );
  return {
    kind: 'undo',
    batchId: first.batch_id,
    summary: first.summary,
    mutations: [...mutations, ...logMutations],
    expectedNextSeq: nextSeq(state),
    nextState: applyMutations(s, logMutations),
    impact,
    requires: requiresOf(impact, money),
  };
}

/** 취소한 batch 다시 실행 준비. 저장된 명령(id 포함)을 같은 seq로 다시 적용한다. */
export function prepareRedo(state: DbState, clock: Clock): Prepared {
  const rows = redoTarget(state);
  if (!rows) throw new CommandError('NOTHING_TO_REDO', '다시 할 작업이 없어요.');
  const first = rows[0] as CommandLogRow;
  const commands = rows.map((r) => JSON.parse(r.payload_json) as Command);
  const run = runCommands(
    state,
    commands,
    rows.map((r) => r.seq),
    clock,
  );
  const commandMutations = run.handled.flatMap((h) => h.mutations);
  const impact = computeImpact(state, run.state, commandMutations, clock.today);
  const requires = requiresOf(
    impact,
    commandMutations.some((m) => MONEY_TABLES.has(m.table)),
  );
  const logMutations = rows.map((r, i) =>
    put(run.state, 'command_log', {
      ...r,
      inverse_json: JSON.stringify((run.handled[i]?.mutations ?? []).map(invert)),
      retroactive: r.retroactive === 1 || requires.retroactive ? 1 : 0,
      undone_at: null,
    }),
  );
  return {
    kind: 'redo',
    batchId: first.batch_id,
    summary: first.summary,
    mutations: [...commandMutations, ...logMutations],
    expectedNextSeq: nextSeq(state),
    nextState: applyMutations(run.state, logMutations),
    impact,
    requires,
  };
}
