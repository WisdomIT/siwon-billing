# BILLING_LOGIC — 계산 엔진

이 문서는 `packages/engine`의 명세다. 엔진은 **순수 함수**이며 DB·시계·네트워크에 접근하지 않는다.

## §1. 전체 파이프라인

```
 규칙 버전 + 가게 일정 + 날짜 예외
        │  buildCalendar(customer, month)
        ▼
 DeliveryDay[]   날짜·수량·단가·출처·사유
        │  buildChargeLines()
        ▼
 ChargeLine[]    단가별 묶음 "4,000원 × 7회"
        │  applyAdjustments()  (정률 → 정액 → 끝전)
        ▼
 InvoiceDraft    청구금액
        │  + 이전 잔액(미수/선납)
        ▼
 발행 시 스냅샷 고정 (Invoice v1, v2…)
```

## §2. 금액 기본식

```
청구 라인 금액 = 단가 × Σ수량      (같은 단가끼리)
소계         = Σ 청구 라인 금액
청구금액     = 소계 + Σ정률 조정 + Σ정액 조정 + 끝전 정리
총 납부액    = 청구금액 + 이전 잔액
```

- 모든 금액은 원 단위 정수.
- 가정 고객은 수량이 보통 1(회), 회사 고객은 N(인분). 계산식은 동일하다.

## §3. 패턴 버전과 날짜별 해석

```ts
type Weekday = 'mon'|'tue'|'wed'|'thu'|'fri'|'sat'|'sun';
interface PatternVersion {
  effectiveFrom: string;               // 'YYYY-MM-DD', 포함
  quantities: Partial<Record<Weekday, number>>; // 없는 요일 = 배달 없음
  quantityMode?: 'fixed' | 'daily';    // 없으면 fixed. 아래 "매일 주문받는 곳"
}
```

**버전 해석 규칙** (패턴·단가 공통):

```ts
function resolveVersion<T extends {effectiveFrom: string}>(versions: T[], d: string): T | null {
  // effectiveFrom <= d 인 것 중 effectiveFrom이 가장 큰 것
  // 같은 effectiveFrom이 둘 이상이면 나중에 생성된 것(createdSeq 큰 것)
}
```

- 종료일은 저장하지 않는다. 다음 버전의 시작일이 종료를 뜻한다.
- 배달 중단은 `quantities: {}`(빈 패턴) 버전으로 표현한다.
- 해석 결과가 `null`이면(첫 버전 이전) 배달 없음.

### 월 중간 변경 예시

김씨네: v1(2026-03-01, 월수금 각 1), v2(2026-12-10, 화목 각 1)

```
12월 둘째 주   월7  화8  수9  목10  금11
해석 버전       v1   v1   v1   v2    v2
결과            ●    -    ●    ●     -     → 이 주 3회
```

"수요일 당일 변경" 문제는 **v2의 시작일을 9일로 하느냐 10일로 하느냐**의 선택일 뿐이다(§12, TEST_CASES TC08/TC09).

### 매일 주문받는 곳 (`quantityMode: 'daily'`)

회사 고객 중에는 인분이 늘 같은 곳(`fixed`)과, 당일 문자로 인분을 받는 곳(`daily`)이 있다. 방식은 패턴 버전에 붙으므로 "15일부터 매일 주문받는 곳으로"도 시작일로 표현된다(TC51).

- `daily`인 날의 요일별 수량은 **보통 인분(참고)** 이고 청구에 쓰지 않는다. 어느 요일이 "적을 날"인지만 정한다.
- 그날 `DayOverride.quantity`가 있으면 그 값으로 확정한다. `0`은 "그날 주문 없음"으로, 취소 기록(`cancelled`)을 남기지 않는다(TC48).
- 없으면 **0으로 계산**하고(배달일 아님) `CalendarResult.unconfirmed`에 `{ date, usualQuantity, movedFrom }`으로 알려 준다(TC47).
- 가게 일정이 먼저다. 쉬는 날은 적을 날이 아니고(TC49), 옮긴 날은 **옮겨 간 날짜**가 적을 날이 된다(TC50). 합쳐지는 쪽 중 하나라도 안 적었으면 그날은 적어야 한다.
- 엔진은 오늘을 모른다. `unconfirmed`에는 앞날도 들어 있고, "오늘까지 안 적은 날"은 호출하는 쪽이 거른다.
- 안 적은 날이 오늘까지 하나라도 있으면 **발행할 수 없다**(§11, TC54).

## §4. 단가 해석

```ts
interface StorePriceVersion { effectiveFrom: string; unitPrice: number; }
interface CustomerPriceVersion {
  effectiveFrom: string;
  mode: 'inherit' | 'fixed';    // inherit = 가게 기본 단가를 따름
  unitPrice?: number;           // fixed일 때만
}

function unitPriceAt(customer, store, d): number {
  const cv = resolveVersion(customer.priceVersions, d);
  if (cv && cv.mode === 'fixed') return cv.unitPrice!;
  const sv = resolveVersion(store.priceVersions, d);
  if (!sv) throw new EngineError('NO_STORE_PRICE', d);
  return sv.unitPrice;
}
```

### 기준 가격 (plan)

반찬 가격은 같지만 **주 몇 회 받는지·가정/회사**에 따라 1회(1인분) 가격이 다르다. 그래서 "가정 주3회", "가정 주2회", "회사 주3회" 같은 **기준 가격**을 여러 개 두고, 고객은 그중 하나를 고른다(`mode: 'plan', planId`). 기준 가격의 단가도 시작일이 있는 버전으로 쌓는다.

```ts
type CustomerPriceVersion =
  | { mode: 'inherit' } | { mode: 'plan'; planId } | { mode: 'fixed'; unitPrice };
StoreRules.plans: Record<planId, StorePriceVersion[]>
// plan → resolveVersion(store.plans[planId], d) 없으면 NO_PLAN_PRICE
```

- **구성**(0005, D70): 가정 가격은 국 개수·반찬 개수·주 횟수로 정해진다. 기준 가격에 `kind`(가정/회사)·`soup_count`·`side_count`·`per_week`를 둔다. 구성은 **분류일 뿐 계산에 쓰이지 않는다**(단가는 지금처럼 고른 `planId`의 가격). 구성이 없는 기준 가격(회사 기본 6,500원, 직접 이름 붙인 가격)도 만들 수 있다. 주 횟수 = 그 고객 요일 패턴의 요일 수이고, 화면이 그 횟수에 맞는 기준 가격을 먼저 보여 줄 뿐 다른 횟수의 가격을 골라도 된다.
- **가격 제안**(D72, 화면 도우미일 뿐 청구 계산과 무관): 새 기준 가격을 만들 때 같은 구분·국 수·주 횟수에서 반찬 수만 다른 가장 가까운 기준 가격 ± (반찬 차이 × 반찬 1개 값)을 제안한다. 반찬 1개 값은 가격표의 "반찬 수만 다른 쌍"에서 가장 흔한 차이(없으면 설정 `side_price`, 기본 4,000원). 국 수·주 횟수에는 기준이 없어 그쪽으로는 계산하지 않는다. 0원 아래로 내려가면 제안하지 않는다.
- **가격 한꺼번에 올리기**(D73): 새 규칙이 아니라 기존 명령의 묶음이다. 고른 줄마다 시작일 버전을 하나씩 추가한다(`plan.addVersion`·`price.addStoreVersion`·`price.addCustomerVersion` fixed). 올린 가격 = 시작일에 적용될 가격 + ○원, 또는 `가격 × (10000 + bp) ÷ 10000`을 정리 단위(100·500·1,000원)로 **즉시** 올림/반올림(정수 계산만, 절대 규칙 1). 시작일 이전 배달·발행한 영수증·"이날만 가격"은 그대로이고, 월 중간에 시작하면 영수증 줄이 가격별로 나뉜다(TC57~TC60).
- 기준 가격은 사장님이 **직접 고른다**. 요일을 바꿔 주 횟수가 달라지면 화면이 "기준 가격도 바꿀까요?"를 묻고(같은 국·반찬의 새 횟수 가격을 미리 골라 둔다), 고르면 같은 시작일로 단가 버전을 함께 추가한다(TC39).
- 기준 가격의 단가가 바뀌면 그 기준 가격을 고른 고객만 바뀐다(TC38).

- 고객 단가 버전이 없으면 inherit으로 본다.
- 가게 기본 단가가 바뀌어도 `fixed` 고객은 영향받지 않는다(TC12).
- **배달일의 단가는 실제 배달 날짜 기준이다.** 대체 배달도 실제로 배달한 날짜의 단가를 쓴다.

## §5. 가게 일정 (휴무·대체)

```ts
interface StoreDay {
  date: string;
  kind: 'closed' | 'move';
  moveTo?: string;            // kind='move'일 때
  publicNote?: string;        // 영수증 각주용 "성탄절 휴무"
  internalMemo?: string;
}
```

- `closed`: 그날 예정된 모든 고객 배달을 취소.
- `move`: 그날 예정된 배달을 `moveTo` 날짜로 옮긴다. **원래 날짜의 수량**을 가져간다.
- 그날 배달이 예정되지 않은 고객은 영향 없음(TC05).
- 대체일에 이미 같은 고객의 배달이 있으면 **수량을 합산**하고 `MERGED` 플래그를 단다(TC06, Open Question Q2).
- **집마다 다르게**: 가게가 쉬거나 옮기는 날에도 어떤 집은 안 받고, 어떤 집은 내일, 어떤 집은 금요일에 받을 수 있다. 가게 일정은 **기본값**(모두 쉼 / 모두 ○일로)이고, 기본과 다른 집만 `StoreDayException { date, action: 'skip' | 'move', moveTo? }`으로 저장한다. 엔진은 그 고객의 달력을 만들 때 예외를 가게 일정 위에 덮어쓴 뒤 같은 규칙(합산·MERGED·월 경계)으로 처리한다(TC40~TC42). 가게 일정이 없는 날의 예외는 무시한다.
- 공휴일(`Holiday`)은 자동으로 가게 일정을 만들지 않는다. UI가 "이날 공휴일인데 쉬나요?"라고 **제안**만 한다.

### 월 경계

대체가 월을 넘을 수 있다(예: 1/1 신정 → 12/31 대체). 그래서 달력은 **대상 월 앞뒤 14일을 포함한 범위**로 계산한 뒤, 실제 배달 날짜가 대상 월에 속하는 것만 남긴다(TC07).

## §6. 고객별 날짜 예외 (이날만 바꾸기)

```ts
interface DayOverride {
  date: string;
  quantity?: number;        // 지정 시 그날 최종 수량을 이 값으로 "설정". 0 = 미배달
  unitPrice?: number;       // 지정 시 그날 단가를 이 값으로 설정 (0 = 무료 제공)
  publicNote?: string;      // "추가 반찬"
  internalMemo?: string;
}
```

- **설정(set) 의미**다. 더하기가 아니다. 대체로 합산된 날(2)에 override quantity=1이면 결과는 1.
- 패턴에 없는 날에 quantity>0이면 **추가 배달**(TC15).
- 가게 휴무일에 quantity>0 override가 있으면 배달로 계산하되 `CLOSED_BUT_OVERRIDDEN` 경고를 단다(TC18). 이때 그날의 휴무 취소 기록(`cancelled`)은 지운다(결국 배달했으므로 영수증에 "휴무" 각주가 나가면 안 됨).
- quantity와 unitPrice는 독립적으로 지정할 수 있다.

## §7. 달력 생성 의사코드

```ts
function buildCalendar(input: {
  customer, store, storeDays: StoreDay[], overrides: DayOverride[],
  month: 'YYYY-MM',
}): DeliveryDay[] {
  const range = expand(month, 14);               // 앞뒤 14일
  const plan = new Map<string, Draft>();

  // 1) 패턴
  for (const d of range) {
    const pv = resolveVersion(customer.patternVersions, d);
    const q = pv?.quantities[weekdayOf(d)] ?? 0;
    if (q > 0) plan.set(d, { date: d, quantity: q, source: 'pattern', notes: [], flags: [],
                             pending: pv.quantityMode === 'daily' });   // 매일 주문받는 날 = 아직 안 적음
  }

  // 2) 가게 일정 (날짜 오름차순으로 처리)
  for (const sd of sortByDate(storeDays.filter(inRange))) {
    const cur = plan.get(sd.date);
    if (!cur) continue;
    plan.delete(sd.date);
    if (sd.kind === 'move') {
      const t = plan.get(sd.moveTo!);
      if (t) { t.quantity += cur.quantity; t.flags.push('MERGED'); t.notes.push(moveNote(sd)); }
      else plan.set(sd.moveTo!, { date: sd.moveTo!, quantity: cur.quantity, source: 'moved',
                                  movedFrom: sd.date, notes: [moveNote(sd)], flags: [] });
    }
    // closed: 삭제만. 취소 기록은 cancelled 목록에 남김(영수증 각주·미리보기용)
  }

  // 3) 고객 날짜 예외
  for (const o of overrides.filter(inRange)) {
    const cur = plan.get(o.date);
    const closed = storeDays.some(s => s.date === o.date && s.kind === 'closed');
    if (o.quantity !== undefined) {
      if (o.quantity === 0) { plan.delete(o.date); continue; }   // pending이던 날은 취소 기록 없음
      const base = cur ?? { date: o.date, quantity: 0, source: 'override_added', notes: [], flags: [] };
      base.quantity = o.quantity; base.pending = false;
      if (closed) base.flags.push('CLOSED_BUT_OVERRIDDEN');
      plan.set(o.date, base);
    }
    const target = plan.get(o.date);
    if (target && o.unitPrice !== undefined) target.unitPriceOverride = o.unitPrice;
    if (target && o.publicNote) target.notes.push(o.publicNote);
  }

  // 4) 단가 부여 + 대상 월 필터. pending으로 남은 날은 days가 아니라 unconfirmed로 나간다(0으로 계산)
  return [...plan.values()]
    .filter(x => monthOf(x.date) === month && !x.pending)
    .map(x => ({ ...x, unitPrice: x.unitPriceOverride ?? unitPriceAt(customer, store, x.date) }))
    .sort(byDate);
}
```

반환하는 `DeliveryDay`에는 미리보기·영수증용 `cancelled: {date, reason}[]`도 함께 담는다.

## §8. 청구 라인과 조정

### 청구 라인

```ts
// 단가별로 묶는다. 순서 = 그 단가가 처음 등장한 날짜 순
buildChargeLines(days) → [{ unitPrice, quantity: Σq, amount: unitPrice*Σq, dates: [...] }]
```

단가가 월 중간에 바뀌면 줄이 자동으로 나뉜다. 의도된 동작이다.

### 조정

```ts
interface Adjustment {
  month: 'YYYY-MM';
  kind: 'percent' | 'amount';
  value: number;          // percent: 베이시스포인트(1% = 100), 부호 포함. amount: 원, 부호 포함
  publicLabel: string;    // 영수증 표시 문구 (필수)
  internalMemo?: string;
  sortOrder: number;
}
```

적용 순서(고정):

1. **정률**: `amount = sign(value) × floor(소계 × |value| / 10000)`. 기준은 **배달 소계만**(Q9). 정률끼리는 서로 복리 적용하지 않는다(모두 소계 기준).
2. **정액**: 그대로 더한다.
3. **끝전 정리**: 설정 `roundingUnit`(0=안 함, 10/100/1000). `rounded = floor(pre / unit) × unit`, 정리 금액 `rounded − pre`를 **한 줄로** 표시. pre가 음수면 정리하지 않는다.

청구금액이 음수면 발행은 허용하되 경고를 띄운다.

## §9. 잠금 (지난 날짜 보호)

- `lockedThrough`: 이 날짜까지(포함)의 배달 결과는 확정된 것으로 본다. 기본은 **매일 자동으로 어제까지** 잠김(설정으로 끌 수 있음). 구현: `auto_lock='1'`이면 `today − 1`, 아니면 없음(저장하지 않고 계산, D37).
- 청구서를 발행한 달은 그 달 전체가 잠긴 것으로 본다.
- 명령 검증 단계에서 **변경 전/후 달력을 계산해 잠긴 날짜의 결과가 달라지는지** 비교한다.
  - 달라지지 않으면 그대로 허용
  - 달라지면 `RETROACTIVE_CHANGE` → UI가 "지난 날짜 N일의 배달 내역이 바뀝니다" 확인 → `retroactive: true`로 재실행, 로그에 표시
  - 발행된 달에 영향을 주면 추가로 "재발행 또는 다음 달 정정" 선택을 요구한다(§11)
- 이 방식은 규칙의 종류를 가리지 않는다. 결과 diff만 본다.
- **예외 — 안 적은 날을 처음 적기**: 매일 주문받는 곳의 안 적은 날에 사람이 수량을 처음 적는 것은 지난 날짜여도 `RETROACTIVE_CHANGE`로 보지 않는다(어제 것을 오늘 적는 일이 흔하다). 이미 적은 지난 날을 고치는 것, 규칙을 바꿔 지난 날이 채워지거나 비는 것, 발행된 달은 그대로 잠긴다(TC52, TC53, TC56). `diffCalendars`의 `firstEntryDates`.

## §10. 입금과 잔액

```
잔액(고객) = Σ 발행된 청구서 청구금액(각 월의 유효 버전) − Σ 입금
이전 잔액(M월 청구서) = M월 이전 발행분 합 − 발행 시점까지 입금 합
```

- 이전 잔액이 양수면 "전월 미수금", 음수면 "이전 선납액"으로 표시한다.
- 청구서별 상태(미납/일부/완납)는 입금을 **오래된 청구서부터 순서대로 배분(FIFO)** 해서 계산한다. 배분 결과는 저장하지 않고 계산한다.

## §11. 청구서 생명주기

```
draft ──마감/발행──▶ issued ──재발행──▶ void (+ 새 issued v2)
```

- draft: 언제든 다시 계산된다(저장된 것은 조정 항목뿐).
- 발행 조건: 매일 주문받는 곳은 **오늘까지 수량을 다 적어야** 발행된다. 안 적은 날이 있으면 `invoice.issue`·`invoice.reissue`가 `UNCONFIRMED_DAYS`로 거절된다(안 적은 날은 0으로 계산되어 덜 청구되기 때문). 주문이 없던 날은 0을 적는다(TC54).
- issued: `snapshot_json`에 DeliveryDay, ChargeLine, 조정, 합계, 이전 잔액, 렌더 설정을 그대로 저장. 이후 엔진이 바뀌어도 이 값으로 다시 출력한다.
- 발행 뒤 정정 방법 두 가지:
  1. **재발행**: 고객에게 아직 안 보냈거나 다시 보내도 되는 경우. v1은 void, v2 발행.
  2. **다음 달 정정**: 다음 달 청구서에 조정 항목 "11월 정정 −4,000원" 추가.

## §12. 당일 변경과 시작일 기본값

엔진은 시각을 모른다. UI가 시작일 기본값을 정한다.

```
now < sameDayCutoff (기본 09:00)  → 기본 시작일 = 오늘
now ≥ sameDayCutoff               → 기본 시작일 = 내일
```

사용자는 항상 "오늘 / 내일 / 다음 주 월요일 / 다음 달 1일 / 날짜 지정" 중에서 바꿀 수 있고, 선택할 때마다 해당 주(또는 남은 달)의 전/후 미리보기를 본다.

## §13. 엔진 공개 API

구현: `packages/engine/src` (M1). 아래는 실제 시그니처 요약이다.

```ts
buildCalendar({ month, customer, store, storeDays, overrides }): CalendarResult
  // CalendarResult = { month, days: DeliveryDay[], cancelled: CancelledDay[], warnings, unconfirmed }
  // unconfirmed: 매일 주문받는 곳의 안 적은 날 { date, usualQuantity, movedFrom }[] (앞날 포함)
  // DeliveryDay: date, quantity, unitPrice, source, movedFrom[], flags[], notes[](공개),
  //              internalNotes[](화면 전용), quantityOverridden, priceOverridden
  // CancelledDay: date, reason('store_closed'|'customer_skip'), quantity, publicNote?
buildChargeLines(days): ChargeLine[]                        // { unitPrice, quantity, amount, dates }
buildInvoiceDraft({ lines, adjustments, roundingUnit }): InvoiceDraft
  // { lines, subtotal, adjustments(공개 문구만), preRoundingTotal, rounding, total, warnings }
computeBalance({ invoices, payments, asOf }): BalanceResult  // FIFO 배분, 청구서별 상태
computePreviousBalance({ invoices, payments, month, asOf }): number
diffCalendars(before, after, { lockedThrough, issuedMonths?, firstEntryDates? }): CalendarDiff
  // { changes, lockedChanges, issuedMonthsAffected, codes: RETROACTIVE_CHANGE | ISSUED_MONTH_AFFECTED }
resolveVersion(versions, d) / unitPriceAt(customer, store, d)   // store.plans: 기준 가격
```

- 발행된 달의 변경은 그 달 전체가 잠긴 것으로 보므로 `RETROACTIVE_CHANGE`와 `ISSUED_MONTH_AFFECTED`가 함께 나온다.
- 입력 계약 위반(정수 아님, 잘못된 날짜, 가게 단가 없음, moveTo 없음)은 `EngineError(code)`를 던진다.
- `AdjustmentLine`과 `InvoiceDraft`에는 `internalMemo`가 들어가지 않는다(절대 규칙 8).

모든 함수는 같은 입력에 같은 출력을 내야 한다(결정적). 입력 배열의 순서에도 영향받지 않는다. 테스트는 `TEST_CASES.md`.
