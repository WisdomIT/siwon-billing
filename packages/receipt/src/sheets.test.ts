import { buildInvoiceSnapshot, type InvoiceSnapshot } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import { ACOMPANY, baseSession, clock, KIM, type Session } from '../../commands/src/test-session';
import { planSheets, renderReceiptFragment, renderSheetFragment, renderSheetHtml } from './index';

function snap(s: Session, id: number, month = '2026-12'): InvoiceSnapshot {
  const c = s.state.customers.find((r) => r.id === id);
  if (!c) throw new Error('no customer');
  return buildInvoiceSnapshot(s.state, c, month, clock(s.today));
}

/** 이름만 다른 가정 영수증 n개 */
function households(base: InvoiceSnapshot, n: number): InvoiceSnapshot[] {
  return Array.from({ length: n }, (_, i) => ({
    ...base,
    customer: { ...base.customer, name: `가정${i + 1}` },
  }));
}

const names = (snaps: InvoiceSnapshot[]) => snaps.map((x) => x.customer.name);

describe('여러 곳 출력: 종이에 놓기', () => {
  const s = baseSession();
  const home = snap(s, KIM);
  const company = snap(s, ACOMPANY);

  it('한 장에 1개: 받은 순서대로 한 곳씩', () => {
    const list = [...households(home, 2), company];
    const plan = planSheets(list, 1, () => true);
    expect(plan.sheets.map((p) => p.kind)).toEqual(['single', 'single', 'single']);
    expect(plan).toMatchObject({ statements: 1, tooLong: 0 });
  });

  it('한 장에 4개: 가정 5곳은 4 + 1, 거래명세서는 뒤에 한 장에 1곳씩', () => {
    const list = [company, ...households(home, 5)];
    const plan = planSheets(list, 4, () => true);
    expect(plan.sheets).toHaveLength(3);
    expect(plan.sheets[0]).toMatchObject({ kind: 'multi', perSheet: 4 });
    expect(plan.sheets[0]?.kind === 'multi' && names(plan.sheets[0].snaps)).toEqual([
      '가정1',
      '가정2',
      '가정3',
      '가정4',
    ]);
    expect(plan.sheets[1]?.kind === 'multi' && names(plan.sheets[1].snaps)).toEqual(['가정5']);
    expect(plan.sheets[2]).toMatchObject({ kind: 'single', snap: company });
    expect(plan.statements).toBe(1);
  });

  it('한 장에 2개: 칸에 들어가지 않는 영수증은 한 장에 1개로', () => {
    const list = households(home, 3);
    const plan = planSheets(list, 2, (x) => x.customer.name !== '가정2');
    expect(plan.sheets.map((p) => p.kind)).toEqual(['multi', 'single']);
    expect(plan.sheets[0]?.kind === 'multi' && names(plan.sheets[0].snaps)).toEqual([
      '가정1',
      '가정3',
    ]);
    expect(plan.tooLong).toBe(1);
  });

  it('고른 것이 없으면 종이도 없다', () => {
    expect(planSheets([], 4, () => true).sheets).toEqual([]);
  });
});

describe('작은 모양', () => {
  const s = baseSession();
  const home = snap(s, KIM);
  const company = snap(s, ACOMPANY);

  it('가정 영수증은 작은 모양에서도 달력과 금액이 그대로 나온다', () => {
    const full = renderReceiptFragment(home);
    for (const layout of ['half', 'quarter'] as const) {
      const html = renderReceiptFragment(home, { layout });
      expect(html).toContain(`class="siwon-receipt ${layout}"`);
      expect(html).toContain('class="cal"');
      // 모양만 다르고 내용은 같다
      expect(html.replace(` ${layout}"`, '"')).toBe(full);
    }
  });

  it('거래명세서는 작은 모양이 없다', () => {
    const html = renderReceiptFragment(company, { layout: 'quarter' });
    expect(html).toContain('class="siwon-receipt"');
    expect(html).toContain('거래명세서');
  });

  it('종이 한 장: 칸 수는 항상 2개 또는 4개, 모자라면 빈 칸', () => {
    const three = renderSheetFragment(households(home, 3), 4);
    expect(three).toContain('class="siwon-sheet n4"');
    expect(three.match(/class="cell"/g)).toHaveLength(4);
    expect(three.match(/class="siwon-receipt quarter"/g)).toHaveLength(3);
    const two = renderSheetHtml(households(home, 2), 2);
    expect(two.match(/class="siwon-receipt half"/g)).toHaveLength(2);
    expect(two).toContain('<!doctype html>');
  });
});
