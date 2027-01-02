/** 영수증 그림을 A4 쪽에 놓는 규칙 (화면·DOM 없이 테스트할 수 있게 따로 둠). PDF와 인쇄가 함께 쓴다 */
import type { PDFDocument } from 'pdf-lib';

export const A4 = { w: 595.28, h: 841.89 };
/** 영수증 폭(css px) */
const SHEET = 720;

export interface PageImage {
  png: Uint8Array;
  /** 그림의 css px 높이 (폭은 720) */
  height: number;
}

/** 그림을 A4 한 쪽의 어디에 놓는가 (pt, 위 왼쪽 기준). y가 음수면 그림의 윗부분이 앞 쪽에 있다 */
export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A4에 넣기: 한 장에 들어가면 그대로, 조금 넘치면(80%까지) 줄여서 한 장,
 * 그보다 길면(날짜가 많은 거래명세서) 여러 장으로 이어 붙인다. 쪽마다 하나씩 돌려준다.
 */
export function a4Placements(height: number): Placement[] {
  const fullH = (height / SHEET) * A4.w;
  if (fullH <= A4.h / 0.8) {
    const scale = Math.min(1, A4.h / fullH);
    const w = A4.w * scale;
    return [{ x: (A4.w - w) / 2, y: 0, width: w, height: fullH * scale }];
  }
  const pages = Math.ceil(fullH / A4.h);
  return Array.from({ length: pages }, (_, i) => ({
    x: 0,
    y: -A4.h * i,
    width: A4.w,
    height: fullH,
  }));
}

export async function addToPdf(doc: PDFDocument, r: PageImage): Promise<void> {
  const img = await doc.embedPng(r.png);
  for (const p of a4Placements(r.height)) {
    const page = doc.addPage([A4.w, A4.h]);
    // PDF는 아래 왼쪽이 기준
    page.drawImage(img, { x: p.x, y: A4.h - p.y - p.height, width: p.width, height: p.height });
  }
}
