export type CommandErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'ARCHIVED'
  | 'CONFLICT'
  | 'NEEDS_CONFIRMATION'
  | 'NOTHING_TO_UNDO'
  | 'NOTHING_TO_REDO'
  | 'CALCULATION_FAILED'
  /** 매일 주문받는 곳인데 수량을 안 적은 날이 있어 발행할 수 없음. detail = 날짜 목록(쉼표) */
  | 'UNCONFIRMED_DAYS';

/**
 * 명령을 적용할 수 없을 때. `message`는 사장님께 그대로 보여 줄 문장
 * ("무엇이 문제이고 어떻게 하면 되는지", AGENTS.md §5). `detail`은 개발자용.
 */
export class CommandError extends Error {
  readonly code: CommandErrorCode;
  readonly detail: string;

  constructor(code: CommandErrorCode, message: string, detail = '') {
    super(message);
    this.name = 'CommandError';
    this.code = code;
    this.detail = detail;
  }
}
