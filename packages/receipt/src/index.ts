/**
 * @siwon/receipt — 영수증·거래명세서 렌더 (docs/RECEIPT.md)
 *
 * 발행 스냅샷(또는 같은 함수로 만든 미리보기 스냅샷)만 입력으로 받고, 공개 문구만 출력한다.
 * 순수 함수: HTML 문자열을 돌려줄 뿐 파일·DOM에 접근하지 않는다.
 */
export {
  CELL_SIZE,
  RECEIPT_CSS,
  SHEET_CSS,
  SHEET_SIZE,
  escapeHtml,
  renderReceiptFragment,
  renderReceiptHtml,
  renderSheetFragment,
  renderSheetHtml,
  type PerSheet,
  type ReceiptLayout,
  type RenderOptions,
} from './render';
export { planSheets, type SheetPlan, type SheetPlanResult } from './sheets';
export {
  amountRows,
  footnotes,
  percentText,
  receiptFileBase,
  receiptKind,
  type AmountRow,
  type ReceiptKind,
} from './rows';
