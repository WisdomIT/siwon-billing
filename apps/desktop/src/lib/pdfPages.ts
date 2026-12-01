/** 영수증 그림을 A4 PDF 쪽에 놓는 규칙 (화면·DOM 없이 테스트할 수 있게 따로 둠) */
import type { PDFDocument } from 'pdf-lib';

export const A4 = { w: 595.28, h: 841.89 };
/** 영수증 폭(css px) */
const SHEET = 720;

export interface PageImage {
  png: Uint8Array;
  /** 그림의 css px 높이 (폭은 720) */
  height: number;
}

/**
 * A4에 넣기: 한 장에 들어가면 그대로, 조금 넘치면(80%까지) 줄여서 한 장,
 * 그보다 길면(날짜가 많은 거래명세서) 여러 장으로 이어 붙인다.
 */
export async function addToPdf(doc: PDFDocument, r: PageImage): Promise<void> {
  const img = await doc.embedPng(r.png);
  const fullH = (r.height / SHEET) * A4.w;
  if (fullH <= A4.h / 0.8) {
    const scale = Math.min(1, A4.h / fullH);
    const w = A4.w * scale;
    const h = fullH * scale;
    const page = doc.addPage([A4.w, A4.h]);
    page.drawImage(img, { x: (A4.w - w) / 2, y: A4.h - h, width: w, height: h });
    return;
  }
  const pages = Math.ceil(fullH / A4.h);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([A4.w, A4.h]);
    page.drawImage(img, { x: 0, y: A4.h * (i + 1) - fullH, width: A4.w, height: fullH });
  }
}
