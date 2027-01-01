# COMMANDS — 명령 계층

모든 데이터 변경은 명령으로 표현한다. UI 버튼, 도우미 제안, 가져오기 모두 같은 명령을 쓴다.

## 왜 명령인가

1. **실행 취소**: 명령마다 바뀌기 전 행을 저장한다.
2. **미리보기**: 명령 묶음을 메모리 사본에 적용 → 엔진 계산 → 비교 (저장하지 않음).
3. **도우미 안전성**: 도우미는 명령 JSON만 만든다. 적용은 사람이 한다.
4. **감사**: 누가(UI/도우미) 언제 무엇을 바꿨는지 남는다.

## 실행 흐름

구현: `packages/commands` (순수 TS) + `apps/desktop/src-tauri/src/db.rs` (저장). 화면 쪽 연결은 `apps/desktop/src/data/dataStore.ts`.

```
명령 묶음(batch)
  → prepareBatch(state, batch, clock)
      명령마다 handle(): 검증 + 행 단위 변경(Mutation {table, before, after}) 생성
      앞 명령을 적용한 상태에서 다음 명령을 검증 (하나라도 틀리면 전부 거부)
      computeImpact(): 영향받는 고객 × 월을 변경 전/후로 다시 계산해 diffCalendars
        잠긴 날짜 결과가 바뀌면 RETROACTIVE_CHANGE
        발행된 달의 결과·금액이 바뀌면 ISSUED_MONTH_AFFECTED
      → Prepared { mutations(+command_log 행), nextState, impact, requires }
  → 사용자 확인 (requires.retroactive / issuedMonth / moneyRecords)
  → assertConfirmed(prepared, 확인)
  → Rust apply_mutations(expectedNextSeq, mutations)
      한 트랜잭션. seq가 다르거나 before가 DB 행과 다르면 거부(OUT_OF_SYNC)
  → 성공하면 앱 상태 = nextState
```

- 앱은 DB 전체를 메모리에 들고 있다(반찬가게 규모). 같은 Mutation 목록을 메모리(`applyMutations`)와 SQLite에 똑같이 적용하므로 둘이 어긋나지 않는다.
- 명령 계층은 시계를 보지 않는다. `Clock { today, now }`를 받는다.
- 오류는 `CommandError(code, message)`. `message`는 사장님께 그대로 보여 줄 문장이다.

## 명령 목록

| type | payload | 비고 |
|---|---|---|
| `customer.create` | type, name, unitLabel, ... , initialPattern, initialPrice | 패턴·단가 첫 버전을 함께 생성 |
| `customer.update` | id, 바꿀 필드 | 표시 정보만. 패턴·단가는 별도 명령 |
| `customer.archive` / `customer.restore` | id | |
| `pattern.addVersion` | customerId, effectiveFrom, quantities, quantityMode? | 일반적인 "앞으로 바뀜". quantityMode(`fixed`/`daily`)를 안 주면 그날 쓰던 방식을 잇는다 |
| `pattern.correctVersion` | versionId, 새 값 | **입력 실수 정정** 전용. 잠금 검사 대상 |
| `pattern.removeVersion` | versionId | 정정 전용 |
| `price.addStoreVersion` | effectiveFrom, unitPrice | |
| `price.addCustomerVersion` | customerId, effectiveFrom, mode(inherit/plan/fixed), planId?, unitPrice? | 기준 가격 고르기 |
| `plan.create` | name, unitPrice, effectiveFrom, kind?, soupCount?, sideCount?, perWeek? | 기준 가격 + 첫 가격 버전. 이름은 쓰는 것끼리 겹치면 안 됨. 구성(가정/회사·국·반찬·주 횟수)은 선택이고 0 이상의 정수. 같은 구성도 쓰는 것끼리 겹치면 안 됨(구성이 없는 것은 비교하지 않음) |
| `plan.update` | id, changes{name?, sortOrder?, kind?, soupCount?, sideCount?, perWeek?} | 구성 칸은 `null`로 비울 수 있음. 구성을 바꿔도 가격·청구는 그대로 |
| `plan.addVersion` | planId, effectiveFrom, unitPrice | 기준 가격의 가격 변경(그 가격을 고른 고객 모두) |
| `plan.archive` / `plan.restore` | id | 쓰지 않기: 새로 고를 수 없음, 이미 고른 고객은 그대로. 되살릴 때 이름·구성이 겹치면 거절 |
| `storeDay.set` | date, kind, moveTo?, publicNote?, internalMemo?, exceptions?[{customerId, action: skip/move, moveTo?}] | 있으면 교체. exceptions = 집마다 다르게(그날 예외를 통째로 교체, 기본과 같은 것은 저장 안 함) |
| `storeDay.clear` | date | 그날 예외도 함께 지움 |
| `dayOverride.set` | customerId, date, quantity?, unitPrice?, notes | 있으면 교체 |
| `dayOverride.clear` | customerId, date | |
| `adjustment.add` / `update` / `remove` | ... | |
| `invoice.issue` | customerId, month | 스냅샷 생성. 매일 주문받는 곳은 오늘까지 안 적은 날이 있으면 `UNCONFIRMED_DAYS`(detail = 날짜 목록)로 거절. `invoice.reissue`도 같음 |
| `invoice.reissue` | customerId, month, reason | 기존 void + 새 버전 |
| `invoice.void` | invoiceId, reason | |
| `payment.add` / `update` / `remove` | ... | |
| `holiday.set` / `holiday.clear` | date, name | |
| `settings.update` | key, value | |
| ~~`lock.advance`~~ | — | 구현하지 않음. 잠금 기준일은 `auto_lock` 설정과 오늘 날짜로 계산한다(D37) |

## 역명령 (실제 구현)

명령별 역명령을 따로 만들지 않고, 명령이 바꾼 **행의 바뀌기 전 값**을 `inverse_json`에 저장한다(D36). 실행 취소는 그 값으로 역순 복원한다. 히스토리가 선형이라 항상 정확하다.

| 명령 | 실행 취소 결과 |
|---|---|
| `dayOverride.set` (이전 값 없음) | 행 삭제 |
| `dayOverride.set` (이전 값 있음) | 이전 값으로 복원 |
| `pattern.addVersion` | 추가한 버전 삭제 |
| `customer.create` | 고객·첫 요일·첫 단가 함께 삭제 |
| `invoice.issue` | **지우지 않고 무효**(사유 "실행 취소"). 이 batch는 다시 실행할 수 없다(새로 발행) |
| `invoice.reissue` | v2 무효, v1 다시 유효 |
| `payment.add` | 행 삭제 (다시 실행 가능) |

발행·입금의 실행 취소는 확인을 한 번 더 받는다(`requires.moneyRecords`).

## 명령 검증 (엔진은 막지 않는 것)

- `storeDay.set(move)`: `moveTo`는 원래 날짜 ±14일 이내, 원래 날짜와 다름, 다른 가게 일정 날짜가 아님. 다른 일정(집마다 다른 대체 포함)이 옮겨 오기로 한 날에는 가게 일정을 둘 수 없음(D38). 집마다 다른 대체일도 같은 규칙.
- 바꾼 뒤 가게 기본 단가가 없는 날에 배달이 생기면 거부(D39).
- 같은 달 두 번 `invoice.issue` 불가(→ `invoice.reissue`). 조정은 공개 문구 필수, 0 불가.
- 마지막 남은 패턴 버전은 `pattern.removeVersion` 불가.
- 보관된 고객의 규칙은 바꿀 수 없음(조정·발행·입금은 가능).

## 실행 취소 규칙

- 실행 취소 단위는 **batch**다(한 번의 "적용").
- 가장 최근 batch부터 순서대로만 취소할 수 있다(선형 히스토리).
- 실행 취소도 잠금·발행 검사를 거친다.
- 다시 실행(redo)은 취소된 batch를 저장된 명령(id 포함)·같은 seq로 다시 적용한다. 새 batch가 생기면 redo 스택은 비운다(`redo_dropped_at`).

## 타입 예시

```ts
type Command =
  | { type: 'pattern.addVersion'; customerId: number; effectiveFrom: string;
      quantities: Partial<Record<Weekday, number>> }
  | { type: 'dayOverride.set'; customerId: number; date: string;
      quantity?: number; unitPrice?: number; publicNote?: string; internalMemo?: string }
  | ...;

interface Batch {
  id: string;
  origin: 'ui' | 'assistant' | 'system' | 'import';
  summary: string;              // 사람이 읽는 요약 "김씨네 12/10부터 화·목으로 변경"
  commands: Command[];
  retroactive?: boolean;
}
```
