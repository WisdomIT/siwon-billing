import { assertInteger, EngineError } from './errors';
import type {
  Adjustment,
  AdjustmentLine,
  ChargeLine,
  InvoiceDraft,
  InvoiceWarningCode,
  RoundingUnit,
} from './types';

const ROUNDING_UNITS: readonly number[] = [0, 10, 100, 1000];

export interface BuildInvoiceDraftInput {
  lines: readonly ChargeLine[];
  /** 이 청구서(고객 × 월)의 조정 항목 */
  adjustments: readonly Adjustment[];
  roundingUnit: RoundingUnit;
}

/**
 * 청구금액 = 소계 + Σ정률 + Σ정액 + 끝전 정리 (BILLING_LOGIC §2, §8)
 * 1) 정률: 모두 '배달 소계' 기준(복리 아님), sign × floor(소계 × |bp| / 10000)
 * 2) 정액: 그대로
 * 3) 끝전: floor(pre / unit) × unit. pre가 음수면 정리하지 않는다.
 */
export function buildInvoiceDraft(input: BuildInvoiceDraftInput): InvoiceDraft {
  const { roundingUnit } = input;
  if (!ROUNDING_UNITS.includes(roundingUnit)) {
    throw new EngineError('INVALID_ROUNDING_UNIT', String(roundingUnit));
  }

  const lines = input.lines.map((l) => ({ ...l, dates: [...l.dates] }));
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  assertInteger(subtotal, 'subtotal');

  const sorted = [...input.adjustments].sort((a, b) => a.sortOrder - b.sortOrder);
  const adjustments: AdjustmentLine[] = [];

  for (const a of sorted.filter((x) => x.kind === 'percent')) {
    assertInteger(a.value, `percent adjustment ${a.publicLabel}`);
    const amount = Math.sign(a.value) * Math.floor((subtotal * Math.abs(a.value)) / 10000);
    adjustments.push(toLine(a, amount === 0 ? 0 : amount)); // -0 방지
  }
  for (const a of sorted.filter((x) => x.kind === 'amount')) {
    assertInteger(a.value, `amount adjustment ${a.publicLabel}`);
    adjustments.push(toLine(a, a.value));
  }

  const preRoundingTotal = subtotal + adjustments.reduce((sum, a) => sum + a.amount, 0);
  assertInteger(preRoundingTotal, 'preRoundingTotal');

  let rounding = 0;
  if (roundingUnit > 0 && preRoundingTotal > 0) {
    rounding = Math.floor(preRoundingTotal / roundingUnit) * roundingUnit - preRoundingTotal;
  }
  const total = preRoundingTotal + rounding;

  const warnings: InvoiceWarningCode[] = [];
  if (total < 0) warnings.push('NEGATIVE_TOTAL');

  return {
    lines,
    subtotal,
    adjustments,
    preRoundingTotal,
    roundingUnit,
    rounding,
    total,
    warnings,
  };
}

// 내부 메모는 결과에 담지 않는다 (AGENTS.md 절대 규칙 8)
function toLine(a: Adjustment, amount: number): AdjustmentLine {
  return { kind: a.kind, value: a.value, publicLabel: a.publicLabel, amount };
}
