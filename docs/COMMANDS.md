# COMMANDS — 명령 계층

모든 데이터 변경은 명령으로 표현한다. UI 버튼, 도우미 제안, 가져오기 모두 같은 명령을 쓴다.

## 왜 명령인가

1. **실행 취소**: 명령마다 역명령을 저장한다.
2. **미리보기**: 명령 묶음을 임시 트랜잭션에서 적용 → 엔진 계산 → 비교 → 롤백.
3. **도우미 안전성**: 도우미는 명령 JSON만 만든다. 적용은 사람이 한다.
4. **감사**: 누가(UI/도우미) 언제 무엇을 바꿨는지 남는다.

## 실행 흐름

```
명령 묶음(batch)
  → validate()       형식·참조·값 범위 검사
  → preview()        BEGIN; apply; 엔진으로 영향받는 고객·월 재계산; diff; ROLLBACK
  → 잠금 검사         잠긴 날짜 결과가 바뀌면 RETROACTIVE_CHANGE (확인 필요)
  → 발행 검사         issued 청구서가 있는 달이 바뀌면 ISSUED_MONTH_AFFECTED (재발행/다음달 정정 선택)
  → 사용자 확인
  → commit()         BEGIN; apply; command_log 기록(역명령 포함); COMMIT
```

## 명령 목록

| type | payload | 비고 |
|---|---|---|
| `customer.create` | type, name, unitLabel, ... , initialPattern, initialPrice | 패턴·단가 첫 버전을 함께 생성 |
| `customer.update` | id, 바꿀 필드 | 표시 정보만. 패턴·단가는 별도 명령 |
| `customer.archive` / `customer.restore` | id | |
| `pattern.addVersion` | customerId, effectiveFrom, quantities | 일반적인 "앞으로 바뀜" |
| `pattern.correctVersion` | versionId, 새 값 | **입력 실수 정정** 전용. 잠금 검사 대상 |
| `pattern.removeVersion` | versionId | 정정 전용 |
| `price.addStoreVersion` | effectiveFrom, unitPrice | |
| `price.addCustomerVersion` | customerId, effectiveFrom, mode, unitPrice? | |
| `storeDay.set` | date, kind, moveTo?, publicNote?, internalMemo? | 있으면 교체 |
| `storeDay.clear` | date | |
| `dayOverride.set` | customerId, date, quantity?, unitPrice?, notes | 있으면 교체 |
| `dayOverride.clear` | customerId, date | |
| `adjustment.add` / `update` / `remove` | ... | |
| `invoice.issue` | customerId, month | 스냅샷 생성 |
| `invoice.reissue` | customerId, month, reason | 기존 void + 새 버전 |
| `invoice.void` | invoiceId, reason | |
| `payment.add` / `update` / `remove` | ... | |
| `holiday.set` / `holiday.clear` | date, name | |
| `settings.update` | key, value | |
| `lock.advance` | throughDate | 시스템이 자동 실행(origin=system) |

## 역명령 예

| 명령 | 역명령 |
|---|---|
| `dayOverride.set` (이전 값 없음) | `dayOverride.clear` |
| `dayOverride.set` (이전 값 있음) | `dayOverride.set`(이전 값) |
| `pattern.addVersion` | `pattern.removeVersion`(생성된 id) |
| `invoice.issue` | `invoice.void`(사유: 실행 취소) |
| `payment.add` | `payment.remove` |

발행·입금의 실행 취소는 확인을 한 번 더 받는다.

## 실행 취소 규칙

- 실행 취소 단위는 **batch**다(한 번의 "적용").
- 가장 최근 batch부터 순서대로만 취소할 수 있다(선형 히스토리).
- 실행 취소도 잠금·발행 검사를 거친다.
- 다시 실행(redo)은 취소된 batch를 다시 적용한다. 새 batch가 생기면 redo 스택은 비운다.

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
