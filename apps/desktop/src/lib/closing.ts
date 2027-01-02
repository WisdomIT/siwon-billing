/**
 * 마감 화면용 정리 (UX.md 마감·영수증). 금액은 모두 명령 계층(엔진)의 스냅샷 값을 옮긴다.
 */
import {
  buildInvoiceSnapshot,
  CommandError,
  parseSnapshot,
  type Clock,
  type CustomerRow,
  type DbState,
  type InvoiceRow,
  type InvoiceSnapshot,
} from '@siwon/commands';
import { dates, type YM, type YMD } from '@siwon/engine';
import { missingInMonth } from './daily';
import { addMonths } from './format';

export type ClosingStatus =
  /** 발행 안 함, 청구할 것 있음 */
  | 'ready'
  /** 발행함, 그 뒤 바뀐 것 없음 */
  | 'issued'
  /** 발행한 뒤 금액·배달이 바뀜 → 다시 발행 또는 다음 달 정정 */
  | 'changed'
  /** 이 달에 청구할 것이 없음 (배달 0·조정 없음) */
  | 'empty'
  /** 계산할 수 없음 (가격 없음 등) */
  | 'error';

export interface ClosingWarning {
  date: YMD | null;
  text: string;
}

export interface ClosingRow {
  customer: CustomerRow;
  status: ClosingStatus;
  /** 지금 상태로 만든 스냅샷 (error면 없음) */
  current: InvoiceSnapshot | null;
  /** 이 달 유효한 발행본 */
  invoice: InvoiceRow | null;
  issued: InvoiceSnapshot | null;
  warnings: ClosingWarning[];
  /** 매일 주문받는 곳: 오늘까지 인분을 안 적은 날. 남아 있으면 발행할 수 없다 */
  missing: YMD[];
  /** 발행 뒤 바뀐 금액 (지금 − 발행본, 다음 달 정정분 빼기 전) */
  diff: number;
  /** 다음 달에 이미 넣은 정정 금액 */
  corrected: number;
  error?: string;
}

/** 다음 달 정정 조정의 영수증 문구: "12월 정정" */
export function correctionLabel(month: YM): string {
  return `${dates.parseYm(month).m}월 정정`;
}

const WARN_TEXT = {
  MERGED: '옮긴 배달이 원래 배달과 겹쳐 합쳐졌어요',
  CLOSED_BUT_OVERRIDDEN: '가게 쉬는 날인데 배달로 되어 있어요',
} as const;

/** 발행본과 지금 계산이 고객에게 보이는 내용까지 같은지 */
function sameContent(a: InvoiceSnapshot, b: InvoiceSnapshot): boolean {
  const pick = (s: InvoiceSnapshot) =>
    JSON.stringify({
      days: s.days,
      cancelled: s.cancelled,
      draft: s.draft,
      prev: s.prevBalance,
      customer: s.customer,
      store: s.store,
    });
  return pick(a) === pick(b);
}

export function closingRows(state: DbState, month: YM, clock: Clock): ClosingRow[] {
  const rows: ClosingRow[] = [];
  for (const c of state.customers) {
    const invoice =
      state.invoices.find(
        (r) => r.customer_id === c.id && r.month === month && r.status === 'issued',
      ) ?? null;
    const hasAdjustments = state.adjustments.some(
      (a) => a.customer_id === c.id && a.month === month,
    );
    let current: InvoiceSnapshot | null = null;
    let error: string | undefined;
    try {
      current = buildInvoiceSnapshot(state, c, month, clock);
    } catch (e) {
      error = e instanceof CommandError ? e.message : '계산할 수 없어요.';
    }
    const active = current ? current.days.some((d) => d.quantity > 0) || hasAdjustments : false;
    // 보관한 고객은 이 달에 청구할 것이 있거나 발행본이 있을 때만 보여 준다
    if (c.archived_at && !invoice && !active) continue;
    const issued = invoice ? parseSnapshot(invoice.snapshot_json) : null;
    // 발행한 뒤의 비교에서는 이전 잔액 변화(입금)는 빼고 본다 — 입금은 정정 사유가 아니다
    const differs =
      issued && current
        ? !sameContent(issued, { ...current, prevBalance: issued.prevBalance })
        : false;
    const diff = issued && current ? current.draft.total - issued.draft.total : 0;
    const next = addMonths(month, 1);
    const corrected = state.adjustments
      .filter(
        (a) =>
          a.customer_id === c.id &&
          a.month === next &&
          a.kind === 'amount' &&
          a.public_label === correctionLabel(month),
      )
      .reduce((n, a) => n + a.value, 0);
    // 바뀐 금액을 다음 달에 이미 정정했으면 '발행함'으로 본다
    const changed = differs && !(diff !== 0 && diff === corrected);
    const status: ClosingStatus = error
      ? 'error'
      : invoice
        ? changed
          ? 'changed'
          : 'issued'
        : active
          ? 'ready'
          : 'empty';
    const warnings: ClosingWarning[] = [];
    if (current) {
      for (const d of current.days) {
        for (const f of d.flags) warnings.push({ date: d.date, text: WARN_TEXT[f] });
      }
      if (current.draft.warnings.includes('NEGATIVE_TOTAL')) {
        warnings.push({ date: null, text: '청구금액이 0원보다 작아요' });
      }
    }
    rows.push({
      customer: c,
      status,
      current,
      invoice,
      issued,
      warnings,
      missing: missingInMonth(state, c, month, clock.today).map((m) => m.date),
      diff,
      corrected,
      ...(error !== undefined && { error }),
    });
  }
  return rows;
}

export interface ClosingSummary {
  /** 발행할 수 있는 곳 (발행 안 함 + 청구할 것 있음 + 인분을 다 적음) */
  ready: ClosingRow[];
  /** 인분을 안 적은 날이 있어 아직 발행할 수 없는 곳 */
  blocked: ClosingRow[];
  issuedCount: number;
  changed: ClosingRow[];
  errors: ClosingRow[];
  warningCount: number;
  /** 발행본 + 발행할 것의 청구금액 합 */
  monthTotal: number;
}

export function summarize(rows: ClosingRow[]): ClosingSummary {
  // 안 적은 날이 있는 곳은 배달이 0이라 '청구할 것 없음'으로 보일 수도 있다 → 상태와 상관없이 막힌 곳
  const blocked = rows.filter((r) => !r.invoice && r.missing.length > 0);
  const ready = rows.filter((r) => r.status === 'ready' && r.missing.length === 0);
  const issued = rows.filter((r) => r.status === 'issued' || r.status === 'changed');
  return {
    ready,
    blocked,
    issuedCount: issued.length,
    changed: rows.filter((r) => r.status === 'changed'),
    errors: rows.filter((r) => r.status === 'error'),
    warningCount: rows.reduce((n, r) => n + r.warnings.length, 0),
    monthTotal:
      issued.reduce((n, r) => n + (r.issued?.draft.total ?? 0), 0) +
      ready.reduce((n, r) => n + (r.current?.draft.total ?? 0), 0),
  };
}

export const STATUS_TEXT: Record<ClosingStatus, string> = {
  ready: '발행 전',
  issued: '발행 완료',
  changed: '발행 뒤 바뀜',
  empty: '청구할 것 없음',
  error: '계산 안 됨',
};
