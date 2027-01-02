/**
 * 발행한 영수증 → 인쇄 / PDF(A4) (RECEIPT.md 출력 형식).
 * 영수증 HTML 조각을 화면 밖에 그린 뒤 그림으로 찍는다. 글꼴(Pretendard)은 앱에 들어 있어
 * 어느 PC에서 만들어도 같은 모양이다. 계산은 하지 않는다 — 스냅샷 그대로.
 */
import type { InvoiceSnapshot } from '@siwon/commands';
import {
  CELL_SIZE,
  RECEIPT_CSS,
  renderReceiptFragment,
  renderSheetFragment,
  SHEET_CSS,
  SHEET_SIZE,
  type SheetPlan,
} from '@siwon/receipt';
import { getFontEmbedCSS, toPng } from 'html-to-image';
import { PDFDocument } from 'pdf-lib';
import { A4, a4Placements, addToPdf, type PageImage } from './pdfPages';
import fontUrl from 'pretendard/dist/web/variable/woff2/PretendardVariable.woff2?url';
import { printWindow } from '../data/backend';

/** 미리보기 iframe에 넣는 글꼴 (앱에 들어 있는 Pretendard) */
export const RECEIPT_FONT_CSS = `@font-face { font-family: 'Pretendard Variable'; font-weight: 45 920; font-style: normal; src: url('${new URL(fontUrl, window.location.href).href}') format('woff2-variations'); }`;

const SHEET = SHEET_SIZE.width;
/** 그림 배율 (720 → 1440px, A4 폭에서 약 175dpi) */
const RATIO = 2;

const STYLE_ID = 'siwon-receipt-css';

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = RECEIPT_CSS + SHEET_CSS;
  document.head.appendChild(el);
}

/** HTML 조각을 화면 밖에 잠깐 그려 두고 fn 실행 */
async function withNode<T>(html: string, width: number, fn: (node: HTMLElement) => Promise<T> | T) {
  ensureStyle();
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-${SHEET * 3}px;top:0;width:${width}px;pointer-events:none;`;
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    await document.fonts.ready;
    return await fn(host.firstElementChild as HTMLElement);
  } finally {
    host.remove();
  }
}

export interface ReceiptMeasure {
  /** 한 장에 1개로 그렸을 때 A4 몇 장인가 */
  pages: number;
  /** 한 장에 2개 칸에 들어가는가 */
  half: boolean;
  /** 한 장에 4개 칸에 들어가는가 */
  quarter: boolean;
}

/** 영수증마다 크기를 잰다(그림은 만들지 않는다). 결과는 snaps와 같은 순서 */
export async function measureReceipts(snaps: InvoiceSnapshot[]): Promise<ReceiptMeasure[]> {
  const out: ReceiptMeasure[] = [];
  for (const snap of snaps) {
    const height = (layout: 'full' | 'half' | 'quarter') =>
      withNode(
        renderReceiptFragment(snap, { layout }),
        layout === 'quarter' ? CELL_SIZE.quarter.width : SHEET,
        (node) => node.offsetHeight,
      );
    out.push({
      pages: a4Placements(await height('full')).length,
      half: (await height('half')) <= CELL_SIZE.half.height,
      quarter: (await height('quarter')) <= CELL_SIZE.quarter.height,
    });
  }
  return out;
}

async function dataUrlBytes(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

/** 글꼴 CSS는 한 번만 만들어 여러 장에 다시 쓴다(2MB 글꼴을 매번 읽지 않게) */
let fontCss: Promise<string> | null = null;

async function capture(node: HTMLElement): Promise<PageImage> {
  fontCss ??= getFontEmbedCSS(node).catch(() => '');
  const opts = {
    pixelRatio: RATIO,
    backgroundColor: '#ffffff',
    fontEmbedCSS: await fontCss,
    width: SHEET,
    height: node.offsetHeight,
  };
  // Safari(맥)는 첫 그림에 글꼴이 빠지는 일이 있어 한 번 더 그린다
  await toPng(node, opts);
  return { png: await dataUrlBytes(await toPng(node, opts)), height: node.offsetHeight };
}

/** 종이마다 그림으로. onProgress(끝낸 수, 전체) */
export async function renderSheets(
  sheets: SheetPlan[],
  onProgress?: (done: number, total: number) => void,
): Promise<PageImage[]> {
  const out: PageImage[] = [];
  for (const sheet of sheets) {
    const html =
      sheet.kind === 'single'
        ? renderReceiptFragment(sheet.snap)
        : renderSheetFragment(sheet.snaps, sheet.perSheet);
    out.push(await withNode(html, SHEET, capture));
    onProgress?.(out.length, sheets.length);
  }
  return out;
}

export async function pdfOf(images: PageImage[], title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('시원국반찬 빌링');
  for (const r of images) await addToPdf(doc, r);
  return doc.save();
}

/** 그림을 A4 쪽 그림으로 나눈다(PDF와 같은 규칙). 쪽마다 PNG 주소 하나 */
async function a4PageUrls(images: PageImage[]): Promise<string[]> {
  const width = SHEET * RATIO;
  const k = width / A4.w;
  const height = Math.round(A4.h * k);
  const urls: string[] = [];
  for (const r of images) {
    const bitmap = await createImageBitmap(new Blob([r.png.slice()], { type: 'image/png' }));
    for (const p of a4Placements(r.height)) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, p.x * k, p.y * k, p.width * k, p.height * k);
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('canvas');
      urls.push(URL.createObjectURL(blob));
    }
    bitmap.close();
  }
  return urls;
}

const PRINT_ID = 'siwon-print';

/** 인쇄용으로 붙여 둔 쪽들을 치운다 */
export function clearPrint() {
  const old = document.getElementById(PRINT_ID);
  if (!old) return;
  for (const img of old.querySelectorAll('img')) URL.revokeObjectURL(img.src);
  old.remove();
}

/**
 * 인쇄: A4 쪽 그림을 문서 끝에 붙이고(화면에서는 보이지 않음, index.css의 @media print) 인쇄 창을 연다.
 * 인쇄 창이 닫히면 치운다.
 */
export async function printImages(images: PageImage[]): Promise<void> {
  clearPrint();
  const urls = await a4PageUrls(images);
  const host = document.createElement('div');
  host.id = PRINT_ID;
  host.setAttribute('aria-hidden', 'true');
  await Promise.all(
    urls.map((url) => {
      const img = document.createElement('img');
      img.alt = '';
      host.appendChild(img);
      return new Promise<void>((ok) => {
        img.onload = () => ok();
        img.onerror = () => ok();
        img.src = url;
      });
    }),
  );
  document.body.appendChild(host);
  window.addEventListener('afterprint', clearPrint, { once: true });
  await printWindow();
}
