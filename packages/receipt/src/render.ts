/**
 * 스냅샷 → 영수증/거래명세서 HTML 문서 한 장 (RECEIPT.md).
 * 화면 미리보기(iframe)와 PNG·PDF 출력이 같은 HTML을 쓴다.
 * 스냅샷에는 공개 문구만 들어 있다. 여기서도 internal 필드는 읽지 않는다.
 */
import { dates, type Weekday, type YMD } from '@siwon/engine';
import type { InvoiceSnapshot } from '@siwon/commands';
import {
  amountRows,
  footnotes,
  md,
  monthNumber,
  receiptKind,
  signedWon,
  won,
  type AmountRow,
} from './rows';

/** 영수증 크기: 한 장에 1개(full) / 2개(half, 가로로 긴 칸) / 4개(quarter, 세로로 긴 칸) */
export type ReceiptLayout = 'full' | 'half' | 'quarter';

export interface RenderOptions {
  /** 아직 발행 전: 머리에 "미리보기" 표시 */
  preview?: boolean;
  /** 한 장에 여러 개 넣을 때의 작은 모양. 거래명세서는 항상 full */
  layout?: ReceiptLayout;
}

/** A4 한 장의 크기(css px). 영수증 폭 720px = 210mm 기준 */
export const SHEET_SIZE = { width: 720, height: 1018 } as const;

/** 작은 모양 한 칸의 크기(css px) */
export const CELL_SIZE: Record<
  Exclude<ReceiptLayout, 'full'>,
  { width: number; height: number }
> = {
  half: { width: 720, height: 509 },
  quarter: { width: 360, height: 509 },
};

const WD_KO: Record<Weekday, string> = {
  mon: '월',
  tue: '화',
  wed: '수',
  thu: '목',
  fri: '금',
  sat: '토',
  sun: '일',
};
const SUN_FIRST: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const e = escapeHtml;

function amountText(r: AmountRow): string {
  return r.signed ? signedWon(r.amount) : won(r.amount);
}

function amountTable(rows: AmountRow[]): string {
  const body = rows
    .map(
      (r) => `<tr class="r-${r.kind}">
  <th>${e(r.label)}</th>
  <td class="detail">${r.detail ? e(r.detail) : ''}</td>
  <td class="num">${amountText(r)}</td>
</tr>`,
    )
    .join('\n');
  return `<table class="amounts">${body}</table>`;
}

/** 가정용 미니 달력 (일요일부터). 배달한 날에 동그라미 */
function miniCalendar(s: InvoiceSnapshot): string {
  const { first, last } = dates.monthRange(s.month);
  const delivered = new Set(s.days.filter((d) => d.quantity > 0).map((d) => d.date));
  const lead = SUN_FIRST.indexOf(dates.weekdayOf(first));
  const cells: (YMD | null)[] = [...Array<null>(lead).fill(null), ...dates.eachDay(first, last)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: string[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const tds = cells
      .slice(i, i + 7)
      .map((d) => {
        if (!d) return '<td></td>';
        const n = dates.parseYmd(d).d;
        return delivered.has(d) ? `<td><span class="on">${n}</span></td>` : `<td>${n}</td>`;
      })
      .join('');
    weeks.push(`<tr>${tds}</tr>`);
  }
  const head = SUN_FIRST.map((w) => `<th>${WD_KO[w]}</th>`).join('');
  return `<table class="cal"><thead><tr>${head}</tr></thead><tbody>${weeks.join('')}</tbody></table>
<p class="legend"><span class="on dot"></span> 배달한 날 · 모두 ${delivered.size}번</p>`;
}

/** 회사용 날짜별 표 */
function dayTable(s: InvoiceSnapshot): string {
  const unit = s.customer.unitLabel;
  const rows = s.days
    .filter((d) => d.quantity > 0)
    .map(
      (d) => `<tr>
  <td>${md(d.date)}</td>
  <td>${WD_KO[dates.weekdayOf(d.date)]}</td>
  <td class="num">${d.quantity.toLocaleString('ko-KR')}</td>
  <td class="num">${d.unitPrice.toLocaleString('ko-KR')}</td>
  <td class="num">${(d.quantity * d.unitPrice).toLocaleString('ko-KR')}</td>
  <td class="note">${e(d.notes.join(', '))}</td>
</tr>`,
    )
    .join('\n');
  return `<table class="days">
<thead><tr><th>일자</th><th>요일</th><th class="num">수량(${e(unit)})</th><th class="num">단가</th><th class="num">금액</th><th>비고</th></tr></thead>
<tbody>${rows}</tbody>
</table>`;
}

function header(s: InvoiceSnapshot, opts: RenderOptions): string {
  const kind = receiptKind(s);
  const m = monthNumber(s);
  const { y } = dates.parseYm(s.month);
  const issued = s.issuedAt.slice(0, 10);
  const badge = opts.preview
    ? '<span class="badge preview">미리보기 · 아직 발행 전</span>'
    : s.version > 1
      ? `<span class="badge">정정본 (v${s.version})</span>`
      : '';
  if (kind === 'statement') {
    const contact = s.customer.contactName ? ` · 담당 ${e(s.customer.contactName)} 님` : '';
    const custBiz = s.customer.bizNo ? `<div>사업자번호 ${e(s.customer.bizNo)}</div>` : '';
    const storeBiz = s.store.bizNo ? ` · 사업자번호 ${e(s.store.bizNo)}` : '';
    return `<header>
  <div class="top">${badge}<span class="date">${opts.preview ? '' : `발행일 ${issued}`}</span></div>
  <h1 class="spaced">거래명세서</h1>
  <p class="period">${y}년 ${m}월분</p>
  <div class="parties">
    <div><span class="k">공급받는자</span><strong>${e(s.customer.name)}</strong>${contact}${custBiz}</div>
    <div><span class="k">공급자</span><strong>${e(s.store.name)}</strong>${storeBiz}</div>
  </div>
</header>`;
  }
  return `<header>
  <div class="top">${badge}<span class="date">${opts.preview ? '' : `발행일 ${issued}`}</span></div>
  <h1><span class="store">${e(s.store.name)}</span> ${m}월 정기배달 영수증</h1>
  <p class="to"><span class="k">받는 분</span><strong>${e(s.customer.name)}</strong></p>
</header>`;
}

function footer(s: InvoiceSnapshot): string {
  const parts: string[] = [];
  if (s.store.account)
    parts.push(`<div><span class="k">입금 계좌</span>${e(s.store.account)}</div>`);
  if (s.store.phone) parts.push(`<div><span class="k">문의</span>${e(s.store.phone)}</div>`);
  return parts.length ? `<footer>${parts.join('')}</footer>` : '';
}

/** 영수증 모양. 모든 규칙이 .siwon-receipt 안에만 걸린다 → 앱 화면 안에서 그려도(그림 저장) 섞이지 않는다 */
export const RECEIPT_CSS = `
.siwon-receipt {
  box-sizing: border-box; width: 720px; padding: 40px 44px 36px; background: #fff;
  font-family: 'Pretendard Variable', 'Pretendard', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif;
  color: #22211e; font-size: 15px; line-height: 1.5; text-align: left;
  font-variant-numeric: tabular-nums;
}
.siwon-receipt * { box-sizing: border-box; }
.siwon-receipt h1, .siwon-receipt h2, .siwon-receipt p, .siwon-receipt ul { margin: 0; padding: 0; }
.siwon-receipt table { border-spacing: 0; }
.siwon-receipt th, .siwon-receipt td { border: 0; background: none; padding: 0; height: auto; font-weight: 400; }
.siwon-receipt header { padding-bottom: 24px; }
.siwon-receipt header .top { display: flex; justify-content: space-between; align-items: center; min-height: 24px; font-size: 13px; color: #5c5a55; }
.siwon-receipt .badge { border: 1px solid #b5341f; color: #b5341f; border-radius: 6px; padding: 2px 8px; font-weight: 600; }
.siwon-receipt .badge.preview { border-color: #8e8b84; color: #5c5a55; }
.siwon-receipt h1 { font-size: 24px; font-weight: 600; margin: 12px 0 4px; }
.siwon-receipt h1 .store { color: #b5341f; }
.siwon-receipt h1.spaced { text-align: center; letter-spacing: 0.4em; font-size: 26px; }
.siwon-receipt .period { text-align: center; margin: 0 0 16px; color: #5c5a55; }
.siwon-receipt .to { margin: 4px 0 0; font-size: 17px; }
.siwon-receipt .k { color: #5c5a55; font-size: 13px; margin-right: 8px; }
.siwon-receipt .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; border-top: 2px solid #22211e; border-bottom: 1px solid #ccc9c2; padding: 12px 0; margin-bottom: 0; }
.siwon-receipt .parties strong { font-size: 17px; }
.siwon-receipt h2 { font-size: 14px; font-weight: 600; color: #5c5a55; margin: 0 0 8px; }
.siwon-receipt .cal { border-collapse: collapse; margin: 0 0 4px; }
.siwon-receipt .cal th, .siwon-receipt .cal td { width: 44px; height: 36px; text-align: center; font-size: 15px; }
.siwon-receipt .cal th { color: #8e8b84; font-weight: 500; font-size: 13px; height: 28px; }
.siwon-receipt .cal th:first-child { color: #c62828; }
.siwon-receipt .cal .on { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 50%; border: 2px solid #d9432a; font-weight: 600; }
.siwon-receipt .legend { font-size: 13px; color: #5c5a55; margin: 4px 0 0; display: flex; align-items: center; gap: 6px; }
.siwon-receipt .legend .dot { width: 12px; height: 12px; border-radius: 50%; border: 2px solid #d9432a; display: inline-block; }
.siwon-receipt .notes { margin: 12px 0 0; padding: 0; list-style: none; font-size: 13px; color: #5c5a55; }
.siwon-receipt .notes li::before { content: '* '; }
.siwon-receipt .days { width: 100%; border-collapse: collapse; font-size: 14px; }
.siwon-receipt .days th { font-weight: 500; color: #5c5a55; font-size: 13px; text-align: left; border-bottom: 1px solid #22211e; padding: 6px 8px; }
.siwon-receipt .days td { border-bottom: 1px solid #ebe9e4; padding: 5px 8px; }
.siwon-receipt .days .num { text-align: right; }
.siwon-receipt .days .note { color: #5c5a55; font-size: 13px; }
.siwon-receipt .num { text-align: right; }
.siwon-receipt .amounts { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 15px; }
.siwon-receipt .amounts th { text-align: left; font-weight: 400; padding: 6px 0; }
.siwon-receipt .amounts td { padding: 6px 0; }
.siwon-receipt .amounts .detail { color: #5c5a55; padding-left: 12px; }
.siwon-receipt .amounts .num { white-space: nowrap; }
.siwon-receipt .amounts .r-subtotal th, .siwon-receipt .amounts .r-subtotal td { border-top: 1px solid #ccc9c2; }
.siwon-receipt .amounts .r-total th, .siwon-receipt .amounts .r-total td { border-top: 1px solid #22211e; font-weight: 600; font-size: 17px; padding-top: 10px; }
.siwon-receipt .amounts .r-due th, .siwon-receipt .amounts .r-due td { border-top: 2px solid #22211e; font-weight: 600; font-size: 20px; padding-top: 12px; }
.siwon-receipt .amounts .r-due .num { color: #b5341f; }
.siwon-receipt footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #ebe9e4; font-size: 14px; display: grid; gap: 4px; }

/* ── 한 장에 2개: 가로로 긴 칸. 왼쪽 달력, 오른쪽 이름·금액 ── */
.siwon-receipt.half {
  width: 720px; padding: 26px 34px 22px; font-size: 13px; line-height: 1.45;
  display: grid; grid-template-columns: 296px minmax(0, 1fr); grid-template-rows: auto 1fr auto; column-gap: 30px;
}
.siwon-receipt.half header { grid-column: 2; grid-row: 1; padding-bottom: 12px; }
.siwon-receipt.half main { display: contents; }
.siwon-receipt.half .deliveries { grid-column: 1; grid-row: 1 / span 3; }
.siwon-receipt.half .money { grid-column: 2; grid-row: 2; }
.siwon-receipt.half footer { grid-column: 2; grid-row: 3; margin-top: 14px; padding-top: 8px; font-size: 12px; }
.siwon-receipt.half header .top { min-height: 18px; font-size: 11px; }
.siwon-receipt.half .badge { padding: 1px 6px; }
.siwon-receipt.half h1 { font-size: 18px; margin: 6px 0 2px; }
.siwon-receipt.half .to { font-size: 15px; }
.siwon-receipt.half .k { font-size: 11px; margin-right: 6px; }
.siwon-receipt.half h2 { font-size: 12px; margin: 0 0 6px; }
.siwon-receipt.half .cal th, .siwon-receipt.half .cal td { width: 42px; height: 34px; font-size: 14px; }
.siwon-receipt.half .cal th { height: 24px; font-size: 12px; }
.siwon-receipt.half .cal .on { width: 28px; height: 28px; }
.siwon-receipt.half .legend, .siwon-receipt.half .notes { font-size: 11.5px; }
.siwon-receipt.half .notes { margin-top: 8px; }
.siwon-receipt.half .amounts { margin-top: 0; font-size: 13px; }
.siwon-receipt.half .amounts th, .siwon-receipt.half .amounts td { padding: 4px 0; }
.siwon-receipt.half .amounts .detail { padding-left: 8px; }
.siwon-receipt.half .amounts .r-total th, .siwon-receipt.half .amounts .r-total td { font-size: 14px; padding-top: 7px; }
.siwon-receipt.half .amounts .r-due th, .siwon-receipt.half .amounts .r-due td { font-size: 16px; padding-top: 8px; }

/* ── 한 장에 4개: 세로로 긴 칸. 위에서 아래로 ── */
.siwon-receipt.quarter { width: 360px; padding: 18px 20px 14px; font-size: 11px; line-height: 1.4; display: flex; flex-direction: column; }
.siwon-receipt.quarter header { padding-bottom: 8px; }
.siwon-receipt.quarter main { flex: 1; }
.siwon-receipt.quarter header .top { min-height: 14px; font-size: 9.5px; }
.siwon-receipt.quarter .badge { padding: 0 5px; border-radius: 4px; }
.siwon-receipt.quarter h1 { font-size: 14px; margin: 4px 0 1px; }
.siwon-receipt.quarter .to { font-size: 12.5px; margin-top: 1px; }
.siwon-receipt.quarter .k { font-size: 9.5px; margin-right: 5px; }
.siwon-receipt.quarter h2 { font-size: 10px; margin: 0 0 3px; }
.siwon-receipt.quarter .cal { width: 100%; }
.siwon-receipt.quarter .cal th, .siwon-receipt.quarter .cal td { width: auto; height: 24px; font-size: 11.5px; }
.siwon-receipt.quarter .cal th { height: 18px; font-size: 10px; }
.siwon-receipt.quarter .cal .on { width: 21px; height: 21px; border-width: 1.5px; }
.siwon-receipt.quarter .legend { font-size: 9.5px; margin-top: 2px; gap: 4px; }
.siwon-receipt.quarter .legend .dot { width: 9px; height: 9px; border-width: 1.5px; }
.siwon-receipt.quarter .notes { font-size: 9.5px; margin-top: 4px; }
.siwon-receipt.quarter .amounts { margin-top: 10px; font-size: 11px; }
.siwon-receipt.quarter .amounts th, .siwon-receipt.quarter .amounts td { padding: 2.5px 0; }
.siwon-receipt.quarter .amounts .detail { padding-left: 6px; }
.siwon-receipt.quarter .amounts .r-total th, .siwon-receipt.quarter .amounts .r-total td { font-size: 12px; padding-top: 5px; }
.siwon-receipt.quarter .amounts .r-due th, .siwon-receipt.quarter .amounts .r-due td { font-size: 13.5px; padding-top: 6px; }
.siwon-receipt.quarter footer { margin-top: 8px; padding-top: 6px; font-size: 10px; gap: 1px; }
`;

/** 영수증 본문 조각: <div class="siwon-receipt">…</div> (RECEIPT_CSS와 함께 쓴다) */
export function renderReceiptFragment(s: InvoiceSnapshot, opts: RenderOptions = {}): string {
  const kind = receiptKind(s);
  const notes = footnotes(s);
  const notesHtml = notes.length
    ? `<ul class="notes">${notes.map((n) => `<li>${e(n)}</li>`).join('')}</ul>`
    : '';
  // 거래명세서는 날짜별 표가 있어 작은 모양이 없다
  const layout = kind === 'statement' ? 'full' : (opts.layout ?? 'full');
  const deliveries =
    kind === 'statement'
      ? `${dayTable(s)}${notesHtml}`
      : `<h2>배달한 날</h2>${miniCalendar(s)}${notesHtml}`;
  return `<div class="siwon-receipt${layout === 'full' ? '' : ` ${layout}`}">
${header(s, opts)}
<main><section class="deliveries">${deliveries}</section>
<section class="money">${amountTable(amountRows(s))}</section></main>
${footer(s)}
</div>`;
}

/** 한 장에 넣을 수 있는 개수 */
export type PerSheet = 1 | 2 | 4;

/**
 * A4 한 장에 영수증 2개(위·아래) 또는 4개(2×2)를 놓은 조각. 칸 사이 점선을 따라 자른다.
 * RECEIPT_CSS + SHEET_CSS와 함께 쓴다. 빈 칸은 비워 둔다.
 */
export function renderSheetFragment(snaps: InvoiceSnapshot[], perSheet: 2 | 4): string {
  const layout: ReceiptLayout = perSheet === 2 ? 'half' : 'quarter';
  const cells = Array.from({ length: perSheet }, (_, i) => {
    const snap = snaps[i];
    return `<div class="cell">${snap ? renderReceiptFragment(snap, { layout }) : ''}</div>`;
  }).join('\n');
  return `<div class="siwon-sheet n${perSheet}">
${cells}
</div>`;
}

/** 여러 개를 놓은 종이의 모양 */
export const SHEET_CSS = `
.siwon-sheet { box-sizing: border-box; width: ${SHEET_SIZE.width}px; height: ${SHEET_SIZE.height}px; background: #fff; display: grid; overflow: hidden; }
.siwon-sheet.n2 { grid-template-rows: 1fr 1fr; }
.siwon-sheet.n4 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.siwon-sheet .cell { box-sizing: border-box; min-width: 0; min-height: 0; overflow: hidden; }
.siwon-sheet .cell > .siwon-receipt { height: 100%; }
.siwon-sheet.n2 .cell:nth-child(2) { border-top: 1px dashed #a1a1aa; }
.siwon-sheet.n4 .cell:nth-child(2n) { border-left: 1px dashed #a1a1aa; }
.siwon-sheet.n4 .cell:nth-child(n + 3) { border-top: 1px dashed #a1a1aa; }
`;

function htmlDocument(title: string, body: string, fontCss: string): string {
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>${e(title)}</title>
<style>${fontCss}
html, body { margin: 0; background: #fff; }
body > .siwon-receipt, body > .siwon-sheet { margin: 0 auto; }
${RECEIPT_CSS}${SHEET_CSS}</style></head>
<body>${body}</body></html>`;
}

/** 여러 개를 놓은 종이 한 장의 HTML 문서 (미리보기 iframe용) */
export function renderSheetHtml(snaps: InvoiceSnapshot[], perSheet: 2 | 4, fontCss = ''): string {
  return htmlDocument('영수증', renderSheetFragment(snaps, perSheet), fontCss);
}

/** 완성된 HTML 문서 한 장 (미리보기 iframe용). 글꼴 CSS가 있으면 함께 넣는다 */
export function renderReceiptHtml(
  s: InvoiceSnapshot,
  opts: RenderOptions = {},
  fontCss = '',
): string {
  const title = receiptKind(s) === 'statement' ? '거래명세서' : '영수증';
  return htmlDocument(
    `${s.customer.name} ${s.month} ${title}`,
    renderReceiptFragment(s, opts),
    fontCss,
  );
}
