/**
 * @siwon/engine — 순수 계산 엔진 (docs/BILLING_LOGIC.md)
 *
 * 규칙: DB·파일·네트워크·현재 시각에 접근하지 않는다. 필요한 값은 모두 인자로 받는다.
 * 금액은 원 단위 정수, 날짜는 'YYYY-MM-DD' 문자열. 같은 입력에는 항상 같은 출력.
 */

/** 발행 스냅샷에 기록되는 엔진 버전. 계산 결과가 바뀌면 올린다. */
export const ENGINE_VERSION = '0.2.0';

export * from './types';
export { EngineError, type EngineErrorCode } from './errors';
export * as dates from './date';
export { resolveVersion, unitPriceAt } from './version';
export { buildCalendar, CALENDAR_MARGIN_DAYS, type BuildCalendarInput } from './calendar';
export { buildChargeLines } from './charge';
export { buildInvoiceDraft, type BuildInvoiceDraftInput } from './invoice';
export {
  computeBalance,
  computePreviousBalance,
  type ComputeBalanceInput,
  type PreviousBalanceInput,
} from './balance';
export { diffCalendars, type DiffOptions } from './diff';
