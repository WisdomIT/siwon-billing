import { dates, type YM, type YMD } from '@siwon/engine';
import { CommandError } from './errors';
import type { CustomerRow, DbState } from './schema';

const fail = (message: string, detail = ''): never => {
  throw new CommandError('INVALID_INPUT', message, detail);
};

export function ymd(value: unknown, what: string): YMD {
  if (typeof value !== 'string') return fail(`${what} 날짜를 골라 주세요.`, String(value));
  try {
    dates.assertYmd(value);
  } catch {
    return fail(`${what} 날짜가 올바르지 않아요. 달력에서 다시 골라 주세요.`, value);
  }
  return value;
}

export function ym(value: unknown, what: string): YM {
  if (typeof value !== 'string') return fail(`${what} 달을 골라 주세요.`, String(value));
  try {
    dates.parseYm(value);
  } catch {
    return fail(`${what} 달이 올바르지 않아요. 다시 골라 주세요.`, value);
  }
  return value;
}

export function int(
  value: unknown,
  what: string,
  opts: { min?: number; max?: number; nonZero?: boolean } = {},
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return fail(`${what}에는 소수점 없는 숫자를 넣어 주세요.`, String(value));
  }
  if (opts.min !== undefined && value < opts.min) {
    return fail(
      opts.min === 0 ? `${what}은(는) 0보다 작을 수 없어요.` : `${what}이(가) 너무 작아요.`,
      String(value),
    );
  }
  if (opts.max !== undefined && value > opts.max) {
    return fail(`${what}이(가) 너무 커요.`, String(value));
  }
  if (opts.nonZero && value === 0) return fail(`${what}에 0은 넣을 수 없어요.`);
  return value;
}

/** 필수 문구: 앞뒤 공백 제거, 비어 있으면 거부 */
export function requiredText(value: unknown, what: string, max = 200): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (!t) return fail(`${what}을(를) 적어 주세요.`);
  if (t.length > max) return fail(`${what}이(가) 너무 길어요. ${max}자 안으로 줄여 주세요.`);
  return t;
}

/** 선택 문구: 비어 있으면 null */
export function optionalText(value: unknown, what: string, max = 1000): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return fail(`${what}이(가) 올바르지 않아요.`);
  const t = value.trim();
  if (t.length > max) return fail(`${what}이(가) 너무 길어요. ${max}자 안으로 줄여 주세요.`);
  return t || null;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  return fail(`${what}이(가) 올바르지 않아요.`, String(value));
}

export function getCustomer(
  state: DbState,
  id: unknown,
  opts: { allowArchived?: boolean } = {},
): CustomerRow {
  const c = state.customers.find((r) => r.id === id);
  if (!c)
    throw new CommandError(
      'NOT_FOUND',
      '고객을 찾지 못했어요. 목록을 새로 열어 주세요.',
      `customer ${String(id)}`,
    );
  if (c.archived_at && !opts.allowArchived) {
    throw new CommandError(
      'ARCHIVED',
      `'${c.name}'은(는) 보관된 고객이에요. 먼저 '다시 사용'으로 되살린 뒤 바꿔 주세요.`,
      `customer ${c.id}`,
    );
  }
  return c;
}

/** 클라이언트가 넘긴 id(다시 실행)를 쓰거나 새 id를 쓴다 */
export function pickId(
  requested: number | undefined,
  taken: readonly { id: number }[],
  fresh: number,
): number {
  if (requested === undefined) return fresh;
  int(requested, 'id', { min: 1 });
  if (taken.some((r) => r.id === requested)) {
    throw new CommandError(
      'CONFLICT',
      '같은 항목이 이미 있어요. 화면을 새로 열어 주세요.',
      `id ${requested}`,
    );
  }
  return requested;
}
