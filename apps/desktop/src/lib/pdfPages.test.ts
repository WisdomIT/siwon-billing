import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { addToPdf } from './pdfPages';

// 1×1 흰 PNG (크기는 height 값으로만 정해진다)
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

async function pagesFor(height: number) {
  const doc = await PDFDocument.create();
  await addToPdf(doc, { png: PNG, height });
  return doc.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
}

describe('영수증을 A4에 놓기', () => {
  it('A4 한 장에 들어가면 한 장', async () => {
    expect(await pagesFor(900)).toEqual([[595, 842]]);
  });
  it('조금 넘치면(80%까지) 줄여서 한 장', async () => {
    expect(await pagesFor(1250)).toHaveLength(1);
  });
  it('날짜가 많은 거래명세서는 여러 장으로 이어 붙인다', async () => {
    // 720px 폭 → A4 한 장 높이는 약 1019px
    expect(await pagesFor(2500)).toHaveLength(3);
  });
});
