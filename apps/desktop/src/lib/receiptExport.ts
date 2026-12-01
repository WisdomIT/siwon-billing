/**
 * 발행본 → PNG(카톡용, 폭 1080px) / PDF(A4) (RECEIPT.md 출력 형식).
 * 영수증 HTML 조각을 화면 밖에 그린 뒤 그림으로 찍는다. 글꼴(Pretendard)은 앱에 들어 있어
 * 어느 PC에서 만들어도 같은 모양이다. 계산은 하지 않는다 — 스냅샷 그대로.
 */
import type { InvoiceSnapshot } from '@siwon/commands';
import { RECEIPT_CSS, receiptFileBase, renderReceiptFragment } from '@siwon/receipt';
import { getFontEmbedCSS, toPng } from 'html-to-image';
import { PDFDocument } from 'pdf-lib';
import { addToPdf } from './pdfPages';
import fontUrl from 'pretendard/dist/web/variable/woff2/PretendardVariable.woff2?url';
import type { OutFile } from '../data/backend';

/** 미리보기 iframe에 넣는 글꼴 (앱에 들어 있는 Pretendard) */
export const RECEIPT_FONT_CSS = `@font-face { font-family: 'Pretendard Variable'; font-weight: 45 920; font-style: normal; src: url('${new URL(fontUrl, window.location.href).href}') format('woff2-variations'); }`;

const SHEET = 720;
/** 카톡용 PNG 폭 */
export const PNG_WIDTH = 1080;
/** PDF에 넣는 그림 배율 (720 → 1440px, A4 폭에서 약 175dpi) */
const PDF_RATIO = 2;

const STYLE_ID = 'siwon-receipt-css';

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = RECEIPT_CSS;
  document.head.appendChild(el);
}

/** 영수증을 화면 밖에 잠깐 그려 두고 fn 실행 */
async function withSheet<T>(snap: InvoiceSnapshot, fn: (node: HTMLElement) => Promise<T>) {
  ensureStyle();
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-${SHEET * 3}px;top:0;width:${SHEET}px;pointer-events:none;`;
  host.innerHTML = renderReceiptFragment(snap);
  document.body.appendChild(host);
  try {
    await document.fonts.ready;
    const node = host.firstElementChild as HTMLElement;
    return await fn(node);
  } finally {
    host.remove();
  }
}

async function dataUrlBytes(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

/** 글꼴 CSS는 한 번만 만들어 여러 장에 다시 쓴다(2MB 글꼴을 매번 읽지 않게) */
let fontCss: Promise<string> | null = null;

async function capture(node: HTMLElement, ratio: number): Promise<Uint8Array> {
  fontCss ??= getFontEmbedCSS(node).catch(() => '');
  const opts = {
    pixelRatio: ratio,
    backgroundColor: '#ffffff',
    fontEmbedCSS: await fontCss,
    width: SHEET,
    height: node.offsetHeight,
  };
  // Safari(맥)는 첫 그림에 글꼴이 빠지는 일이 있어 한 번 더 그린다
  await toPng(node, opts);
  return dataUrlBytes(await toPng(node, opts));
}

export interface Rendered {
  snap: InvoiceSnapshot;
  png: Uint8Array;
  /** PNG의 css px 높이 */
  height: number;
}

/** 한 장씩 그림으로. onProgress(끝낸 수, 전체) */
export async function renderAll(
  snaps: InvoiceSnapshot[],
  ratio: number,
  onProgress?: (done: number, total: number) => void,
): Promise<Rendered[]> {
  const out: Rendered[] = [];
  for (const snap of snaps) {
    out.push(
      await withSheet(snap, async (node) => ({
        snap,
        png: await capture(node, ratio),
        height: node.offsetHeight,
      })),
    );
    onProgress?.(out.length, snaps.length);
  }
  return out;
}

async function pdfOf(rendered: Rendered[], title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('시원국반찬 빌링');
  for (const r of rendered) await addToPdf(doc, r);
  return doc.save();
}

/** 한 집: PDF 한 개 + 카톡용 PNG 한 개 */
export async function filesForOne(snap: InvoiceSnapshot): Promise<OutFile[]> {
  const base = receiptFileBase(snap);
  const [forPdf] = await renderAll([snap], PDF_RATIO);
  const [forPng] = await renderAll([snap], PNG_WIDTH / SHEET);
  if (!forPdf || !forPng) return [];
  return [
    { name: `${base}.pdf`, data: await pdfOf([forPdf], base) },
    { name: `${base}.png`, data: forPng.png },
  ];
}

/**
 * 달 전체: 모든 집이 들어간 PDF 한 파일(한 집 = 한 장) + 집마다 카톡용 PNG.
 * PDF용 그림(2배)으로 PNG도 만들지 않고 따로 1080px로 그린다(카톡에서 보기 좋은 크기).
 */
export async function filesForMonth(
  month: string,
  snaps: InvoiceSnapshot[],
  onProgress?: (done: number, total: number) => void,
): Promise<OutFile[]> {
  const total = snaps.length * 2;
  const forPdf = await renderAll(snaps, PDF_RATIO, (d) => onProgress?.(d, total));
  const forPng = await renderAll(snaps, PNG_WIDTH / SHEET, (d) =>
    onProgress?.(snaps.length + d, total),
  );
  const title = `${month}_전체`;
  return [
    { name: `${title}.pdf`, data: await pdfOf(forPdf, title) },
    ...forPng.map((r) => ({ name: `${receiptFileBase(r.snap)}.png`, data: r.png })),
  ];
}
