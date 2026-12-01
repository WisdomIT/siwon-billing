import { buildInvoiceSnapshot, parseSnapshot, type InvoiceSnapshot } from '@siwon/commands';
import { describe, expect, it } from 'vitest';
import {
  ACOMPANY,
  ALL,
  baseSession,
  clock,
  KIM,
  type Session,
} from '../../commands/src/test-session';
import {
  amountRows,
  footnotes,
  percentText,
  receiptFileBase,
  receiptKind,
  renderReceiptHtml,
} from './index';

const SECRET = '내부메모-절대-출력-금지';

function snap(s: Session, id: number, month = '2026-12'): InvoiceSnapshot {
  const c = s.state.customers.find((r) => r.id === id);
  if (!c) throw new Error('no customer');
  return buildInvoiceSnapshot(s.state, c, month, clock(s.today));
}

/** 보이는 줄만 더하면 청구금액·납부할 금액이 나와야 한다 (RECEIPT 원칙 1) */
function checkSums(x: InvoiceSnapshot) {
  const rows = amountRows(x);
  const lines = rows.filter((r) => r.kind === 'line').reduce((a, r) => a + r.amount, 0);
  const sub = rows.find((r) => r.kind === 'subtotal')?.amount;
  expect(lines).toBe(sub);
  const afterSub = rows
    .filter((r) => r.kind === 'adjustment' || r.kind === 'rounding')
    .reduce((a, r) => a + r.amount, sub ?? 0);
  const total = rows.find((r) => r.kind === 'total')?.amount;
  expect(afterSub).toBe(total);
  const prev = rows.find((r) => r.kind === 'prev')?.amount ?? 0;
  const due = rows.find((r) => r.kind === 'due')?.amount ?? total;
  expect((total ?? 0) + prev).toBe(due);
}

describe('영수증 줄', () => {
  it('가정 기본: 정기배달 4,000원 × 13회 = 52,000, 소계·청구금액', () => {
    const s = baseSession();
    const x = snap(s, KIM);
    expect(receiptKind(x)).toBe('receipt');
    const rows = amountRows(x);
    expect(rows[0]).toMatchObject({ label: '정기배달', detail: '4,000원 × 13회', amount: 52_000 });
    expect(rows.at(-1)).toMatchObject({ kind: 'total', label: '12월 청구금액', amount: 52_000 });
    checkSums(x);
  });

  it('TC43 단가가 바뀌면 줄이 나뉘고, 조정·정률·끝전이 순서대로 붙는다', () => {
    const s = baseSession();
    s.run(
      [
        { type: 'price.addStoreVersion', effectiveFrom: '2026-12-16', unitPrice: 4500 },
        { type: 'settings.update', key: 'rounding_unit', value: '100' },
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-12',
          kind: 'percent',
          value: -300,
          publicLabel: '장기고객 할인',
          internalMemo: SECRET,
        },
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-12',
          kind: 'amount',
          value: 5000,
          publicLabel: '추가 반찬',
        },
      ],
      ALL,
    );
    const x = snap(s, KIM);
    const rows = amountRows(x);
    expect(rows.filter((r) => r.kind === 'line').map((r) => r.detail)).toEqual([
      '4,000원 × 6회',
      '4,500원 × 7회',
    ]);
    expect(rows.find((r) => r.kind === 'adjustment')?.label).toBe('장기고객 할인 (3%)');
    expect(rows.some((r) => r.kind === 'rounding')).toBe(true);
    checkSums(x);
    const html = renderReceiptHtml(x);
    expect(html).not.toContain(SECRET);
    expect(html).toContain('장기고객 할인 (3%)');
    expect(html).toContain('끝전 정리');
  });

  it('전월 미수금이 있으면 납부하실 금액 줄', () => {
    const s = baseSession();
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-11' }], ALL);
    s.run([{ type: 'payment.add', customerId: KIM, paidOn: '2026-12-01', amount: 10_000 }], ALL);
    const nov = s.state.invoices[0];
    expect(nov).toBeDefined();
    const x = snap(s, KIM);
    const prev = (nov?.total ?? 0) - 10_000;
    expect(x.prevBalance).toBe(prev);
    const rows = amountRows(x);
    if (prev > 0) {
      expect(rows.find((r) => r.kind === 'prev')?.label).toBe('전월 미수금');
      expect(rows.at(-1)).toMatchObject({ kind: 'due', amount: 52_000 + prev });
    }
    checkSums(x);
  });

  it('선납이면 "이전 선납액"', () => {
    const s = baseSession();
    s.run([{ type: 'payment.add', customerId: KIM, paidOn: '2026-11-30', amount: 20_000 }], ALL);
    const x = snap(s, KIM);
    expect(x.prevBalance).toBe(-20_000);
    expect(amountRows(x).find((r) => r.kind === 'prev')?.label).toBe('이전 선납액');
    checkSums(x);
  });
});

describe('각주와 내부 메모', () => {
  it('TC44 휴무로 옮긴 날은 각주, 내부 메모는 어디에도 나가지 않는다', () => {
    const s = baseSession();
    s.run(
      [
        {
          type: 'storeDay.set',
          date: '2026-12-25',
          kind: 'move',
          moveTo: '2026-12-24',
          publicNote: '성탄절 휴무',
          internalMemo: SECRET,
        },
        {
          type: 'dayOverride.set',
          customerId: KIM,
          date: '2026-12-09',
          unitPrice: 0,
          publicNote: '서비스',
          internalMemo: SECRET,
        },
      ],
      ALL,
    );
    const x = snap(s, KIM);
    expect(footnotes(x)).toEqual(['12/9 서비스', '12/25 성탄절 휴무로 12/24에 배달했어요']);
    expect(amountRows(x).some((r) => r.label === '무료 제공')).toBe(true);
    const html = renderReceiptHtml(x);
    expect(html).not.toContain(SECRET);
    expect(JSON.stringify(x)).not.toContain(SECRET);
    checkSums(x);
  });

  it('문구는 HTML로 이스케이프된다', () => {
    const s = baseSession();
    s.run(
      [
        {
          type: 'adjustment.add',
          customerId: KIM,
          month: '2026-12',
          kind: 'amount',
          value: -1000,
          publicLabel: '<b>할인</b>',
        },
      ],
      ALL,
    );
    const html = renderReceiptHtml(snap(s, KIM));
    expect(html).toContain('&lt;b&gt;할인&lt;/b&gt;');
    expect(html).not.toContain('<b>할인</b>');
  });
});

describe('거래명세서·발행본', () => {
  it('회사는 거래명세서, 날짜별 표와 인분', () => {
    const s = baseSession();
    s.run(
      [
        { type: 'settings.update', key: 'store_biz_no', value: '1234567890' },
        { type: 'settings.update', key: 'store_account', value: '농협 000-0000 (예금주 홍길동)' },
      ],
      ALL,
    );
    const x = snap(s, ACOMPANY);
    expect(receiptKind(x)).toBe('statement');
    expect(x.store.bizNo).toBe('123-45-67890');
    const html = renderReceiptHtml(x);
    expect(html).toContain('거래명세서');
    expect(html).toContain('수량(인분)');
    expect(html).toContain('123-45-67890');
    expect(html).toContain('농협 000-0000');
    expect(amountRows(x)[0]?.detail).toBe('6,000원 × 350인분');
    expect(receiptFileBase(x)).toBe('2026-12_A회사_거래명세서');
    checkSums(x);
  });

  it('TC46 발행한 스냅샷을 다시 그리면 똑같고, 정정본은 v2 표시', () => {
    const s = baseSession();
    s.run([{ type: 'invoice.issue', customerId: KIM, month: '2026-12' }], ALL);
    const v1 = s.state.invoices[0];
    if (!v1) throw new Error('no invoice');
    const a = renderReceiptHtml(parseSnapshot(v1.snapshot_json));
    expect(renderReceiptHtml(parseSnapshot(v1.snapshot_json))).toBe(a);
    expect(a).toContain('발행일 2026-12-01');
    expect(a).not.toContain('정정본');
    s.run(
      [{ type: 'invoice.reissue', customerId: KIM, month: '2026-12', reason: '수량 정정' }],
      ALL,
    );
    const v2 = s.state.invoices.find((r) => r.version === 2);
    if (!v2) throw new Error('no v2');
    const x2 = parseSnapshot(v2.snapshot_json);
    expect(renderReceiptHtml(x2)).toContain('정정본 (v2)');
    expect(receiptFileBase(x2)).toBe('2026-12_김씨네_정정2');
  });

  it('미리보기는 발행일 대신 "미리보기" 표시', () => {
    const html = renderReceiptHtml(snap(baseSession(), KIM), { preview: true });
    expect(html).toContain('미리보기');
    expect(html).not.toContain('발행일');
  });

  it('정률 표기', () => {
    expect(percentText(300)).toBe('3%');
    expect(percentText(-250)).toBe('2.5%');
    expect(percentText(1005)).toBe('10.05%');
  });
});
