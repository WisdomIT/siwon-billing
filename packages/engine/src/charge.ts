import { compareYmd } from './date';
import { assertInteger } from './errors';
import type { ChargeLine, DeliveryDay } from './types';

/**
 * 같은 단가끼리 묶은 청구 라인. 순서 = 그 단가가 처음 등장한 날짜 순 (BILLING_LOGIC §8)
 * 단가가 월 중간에 바뀌면 줄이 나뉜다. 의도된 동작이다.
 */
export function buildChargeLines(days: readonly DeliveryDay[]): ChargeLine[] {
  const byPrice = new Map<number, ChargeLine>();
  for (const day of [...days].sort((a, b) => compareYmd(a.date, b.date))) {
    let line = byPrice.get(day.unitPrice);
    if (!line) {
      line = { unitPrice: day.unitPrice, quantity: 0, amount: 0, dates: [] };
      byPrice.set(day.unitPrice, line);
    }
    line.quantity += day.quantity;
    line.dates.push(day.date);
  }
  return [...byPrice.values()].map((line) => {
    const amount = line.unitPrice * line.quantity;
    assertInteger(amount, `charge line ${line.unitPrice}×${line.quantity}`);
    return { ...line, amount };
  });
}
