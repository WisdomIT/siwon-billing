/**
 * @siwon/engine — 순수 계산 엔진 (docs/BILLING_LOGIC.md)
 *
 * 규칙: DB·파일·네트워크·현재 시각에 접근하지 않는다. 필요한 값은 모두 인자로 받는다.
 * 금액은 원 단위 정수, 날짜는 'YYYY-MM-DD' 문자열.
 *
 * M1에서 resolveVersion, buildCalendar, buildChargeLines, buildInvoiceDraft,
 * computeBalance, diffCalendars를 구현한다.
 */

/** 발행 스냅샷에 기록되는 엔진 버전. 계산 결과가 바뀌면 올린다. */
export const ENGINE_VERSION = '0.0.0';
