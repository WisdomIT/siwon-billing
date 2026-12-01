/**
 * 영수증 금액 줄 만들기 (RECEIPT.md "표시 규칙 상세").
 * 보이는 줄만 더해도 최종 금액이 나와야 한다 — 숨은 반올림 없음. 계산은 하지 않고 스냅샷 값을 옮긴다.
 */
import { dates, type YMD } from '@siwon/engine';
import type { InvoiceSnapshot } from '@siwon/commands';

export type ReceiptKind = 'receipt' | 'statement';

export interface AmountRow {
  label: string;
  /** "4,000원 × 6회" 같은 계산 설명 */
  detail?: string;
  amount: number;
  /** 부호를 붙여 보여 줄 줄(조정·끝전) */
  signed?: boolean;
  kind: 'line' | 'subtotal' | 'adjustment' | 'rounding' | 'total' | 'prev' | 'due';
}

/** 가정 = 영수증, 회사 = 거래명세서. 고객 설정이 있으면 그것을 따른다 */
export function receiptKind(s: InvoiceSnapshot): ReceiptKind {
  if (s.customer.receiptStyle === 'receipt' || s.customer.receiptStyle === 'statement') {
    return s.customer.receiptStyle;
  }
  return s.customer.type === 'company' ? 'statement' : 'receipt';
}

export function won(n: number): string {
  return `${n.toLocaleString('ko-KR')}원`;
}

export function signedWon(n: number): string {
  if (n === 0) return '0원';
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('ko-KR')}원`;
}

/** 베이시스포인트 → "3%", "2.5%" */
export function percentText(bp: number): string {
  const abs = Math.abs(bp);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  if (frac === 0) return `${whole}%`;
  return `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

/** '12/9' */
export function md(d: YMD): string {
  const { m, d: day } = dates.parseYmd(d);
  return `${m}/${day}`;
}

export function monthNumber(s: InvoiceSnapshot): number {
  return dates.parseYm(s.month).m;
}

export function amountRows(s: InvoiceSnapshot): AmountRow[] {
  const unit = s.customer.unitLabel;
  const regular = receiptKind(s) === 'statement' ? '' : '정기배달';
  const rows: AmountRow[] = s.draft.lines.map((l) =>
    l.unitPrice === 0
      ? { kind: 'line', label: '무료 제공', detail: `${l.quantity}${unit}`, amount: 0 }
      : {
          kind: 'line',
          label: regular,
          detail: `${won(l.unitPrice)} × ${l.quantity.toLocaleString('ko-KR')}${unit}`,
          amount: l.amount,
        },
  );
  rows.push({ kind: 'subtotal', label: '소계', amount: s.draft.subtotal });
  for (const a of s.draft.adjustments) {
    rows.push({
      kind: 'adjustment',
      label: a.kind === 'percent' ? `${a.publicLabel} (${percentText(a.value)})` : a.publicLabel,
      amount: a.amount,
      signed: true,
    });
  }
  if (s.draft.rounding !== 0) {
    rows.push({ kind: 'rounding', label: '끝전 정리', amount: s.draft.rounding, signed: true });
  }
  rows.push({ kind: 'total', label: `${monthNumber(s)}월 청구금액`, amount: s.draft.total });
  if (s.prevBalance !== 0) {
    rows.push({
      kind: 'prev',
      label: s.prevBalance > 0 ? '전월 미수금' : '이전 선납액',
      amount: s.prevBalance,
      signed: s.prevBalance < 0,
    });
    rows.push({ kind: 'due', label: '납부하실 금액', amount: s.amountDue });
  }
  return rows;
}

/** 각주: 휴무로 옮긴 날, 공개 문구가 있는 날 (가게 내부 사정·메모는 쓰지 않는다) */
export function footnotes(s: InvoiceSnapshot): string[] {
  const items: { date: YMD; text: string }[] = [];
  for (const d of s.days) {
    const note = d.notes.join(', ');
    if (d.movedFrom.length > 0) {
      const from = d.movedFrom.map(md).join('·');
      items.push({
        date: d.movedFrom[0] ?? d.date,
        text: note
          ? `${from} ${note}로 ${md(d.date)}에 배달했어요`
          : `${from} 대신 ${md(d.date)}에 배달했어요`,
      });
    } else if (note) {
      items.push({ date: d.date, text: `${md(d.date)} ${note}` });
    }
  }
  for (const c of s.cancelled) {
    if (c.publicNote) items.push({ date: c.date, text: `${md(c.date)} ${c.publicNote}` });
  }
  items.sort((a, b) => dates.compareYmd(a.date, b.date));
  return [...new Set(items.map((i) => i.text))];
}

/** 파일 이름 (확장자 없음): 2026-12_김씨네, 2026-12_(주)OO_거래명세서 */
export function receiptFileBase(s: InvoiceSnapshot): string {
  const safe = s.customer.name.replace(/[\\/:*?"<>|]/g, '_').trim();
  const suffix = receiptKind(s) === 'statement' ? '_거래명세서' : '';
  const v = s.version > 1 ? `_정정${s.version}` : '';
  return `${s.month}_${safe}${suffix}${v}`;
}
