export type EngineErrorCode =
  | 'INVALID_DATE'
  | 'INVALID_MONTH'
  | 'NON_INTEGER'
  | 'NEGATIVE_VALUE'
  | 'NO_STORE_PRICE'
  | 'NO_PLAN_PRICE'
  | 'MISSING_MOVE_TO'
  | 'INVALID_ROUNDING_UNIT';

/** 엔진 입력이 계약을 어겼을 때. 메시지는 개발자용이며 UI가 사용자 문구로 바꿔 보여 준다. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly detail: string;

  constructor(code: EngineErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'EngineError';
    this.code = code;
    this.detail = detail;
  }
}

/** 금액·수량은 항상 정수 (AGENTS.md 절대 규칙 1) */
export function assertInteger(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) throw new EngineError('NON_INTEGER', `${what} = ${value}`);
}

export function assertNonNegativeInteger(value: number, what: string): void {
  assertInteger(value, what);
  if (value < 0) throw new EngineError('NEGATIVE_VALUE', `${what} = ${value}`);
}
