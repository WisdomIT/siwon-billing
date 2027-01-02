/**
 * 여러 곳 출력: 어떤 영수증을 어느 종이에 놓을지 정한다 (RECEIPT.md "여러 곳 출력").
 * 순수 함수. 칸에 들어가는지는 화면에서 재서 알려 준다(fits).
 */
import type { InvoiceSnapshot } from '@siwon/commands';
import type { PerSheet } from './render';
import { receiptKind } from './rows';

export type SheetPlan =
  /** 한 장에 1개 (길면 여러 장으로 이어진다) */
  | { kind: 'single'; snap: InvoiceSnapshot }
  /** 한 장에 2개 또는 4개 */
  | { kind: 'multi'; perSheet: 2 | 4; snaps: InvoiceSnapshot[] };

export interface SheetPlanResult {
  sheets: SheetPlan[];
  /** 거래명세서라서 한 장에 1곳씩 놓은 수 */
  statements: number;
  /** 내용이 길어 칸에 들어가지 않아 한 장에 1개로 놓은 영수증 수 */
  tooLong: number;
}

/**
 * 받은 순서대로 놓는다. 작은 칸에 들어가는 가정 영수증을 먼저 모아 놓고(종이를 아끼게),
 * 그 뒤에 한 장에 1개씩 놓는 것(거래명세서, 칸에 안 들어가는 영수증)을 둔다.
 */
export function planSheets(
  snaps: InvoiceSnapshot[],
  perSheet: PerSheet,
  /** 그 영수증이 작은 칸에 들어가는가 */
  fits: (snap: InvoiceSnapshot) => boolean,
): SheetPlanResult {
  const single = (snap: InvoiceSnapshot): SheetPlan => ({ kind: 'single', snap });
  const statements = snaps.filter((s) => receiptKind(s) === 'statement').length;
  if (perSheet === 1) return { sheets: snaps.map(single), statements, tooLong: 0 };

  const packed: InvoiceSnapshot[] = [];
  const alone: InvoiceSnapshot[] = [];
  let tooLong = 0;
  for (const snap of snaps) {
    if (receiptKind(snap) === 'statement') alone.push(snap);
    else if (fits(snap)) packed.push(snap);
    else {
      alone.push(snap);
      tooLong += 1;
    }
  }
  const sheets: SheetPlan[] = [];
  for (let i = 0; i < packed.length; i += perSheet) {
    sheets.push({ kind: 'multi', perSheet, snaps: packed.slice(i, i + perSheet) });
  }
  return { sheets: [...sheets, ...alone.map(single)], statements, tooLong };
}
