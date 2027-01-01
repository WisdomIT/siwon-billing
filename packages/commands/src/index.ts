/**
 * @siwon/commands — 명령 정의·검증·미리보기·실행 취소 (docs/COMMANDS.md)
 *
 * 모든 데이터 변경은 이 패키지의 명령을 통한다(AGENTS.md 절대 규칙 5).
 * 순수 TS: DB·파일·시계에 접근하지 않는다. 시각은 Clock으로 받고,
 * 결과는 행 단위 변경(Mutation) 목록으로 돌려준다. 저장은 Rust(`apply_mutations`)가 한다.
 */
export * from './schema';
export * from './types';
export {
  compositionName,
  DEFAULT_PLANS,
  defaultPlanRows,
  type PlanComposition,
  type PlanKind,
} from './defaultPlans';
export { CommandError, type CommandErrorCode } from './errors';
export { formatBizNo, formatPhone } from './phone';
export {
  applyMutations,
  invert,
  keyOf,
  mutationKey,
  nextSeq,
  type Mutation,
  type RowKey,
} from './mutation';
export {
  SETTING_DEFAULTS,
  computeMonth,
  customerRules,
  storeDayExceptionsOf,
  storeRules,
  roundingUnitOf,
  getSetting,
  issuedMonthsOf,
  lockedThroughOf,
  invoiceRecords,
  paymentRecords,
  type MonthResult,
} from './bridge';
export { computeImpact, type CustomerMonthImpact, type Impact } from './impact';
export {
  assertConfirmed,
  prepareBatch,
  prepareRedo,
  prepareUndo,
  redoTarget,
  undoTarget,
  type Confirmations,
  type Prepared,
} from './history';
export {
  SNAPSHOT_VERSION,
  buildInvoiceSnapshot,
  parseSnapshot,
  type InvoiceSnapshot,
  type SnapshotDay,
} from './snapshot';
