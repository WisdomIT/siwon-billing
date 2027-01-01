/**
 * 명령 목록 — docs/COMMANDS.md
 * `id`·`patternVersionId` 같은 선택 필드는 적용할 때 채워져 command_log에 저장된다(다시 실행 시 같은 id 사용).
 */
import type { QuantityMode, Weekday, YM, YMD } from '@siwon/engine';
import type { PlanComposition } from './defaultPlans';
import type { CustomerType, Origin, ReceiptStyle } from './schema';

export type Quantities = Partial<Record<Weekday, number>>;

export type CustomerPriceInput =
  { mode: 'inherit' } | { mode: 'plan'; planId: number } | { mode: 'fixed'; unitPrice: number };

export interface CustomerFields {
  name: string;
  unitLabel: string;
  phone: string | null;
  address: string | null;
  bizNo: string | null;
  contactName: string | null;
  receiptStyle: ReceiptStyle;
  memo: string | null;
  sortOrder: number;
}

export type Command =
  | ({
      type: 'customer.create';
      customerType: CustomerType;
      name: string;
      /** quantityMode 'daily' = 그날그날 주문을 받아 적는 곳 (없으면 fixed) */
      initialPattern: { effectiveFrom: YMD; quantities: Quantities; quantityMode?: QuantityMode };
      initialPrice?: CustomerPriceInput;
      id?: number;
      patternVersionId?: number;
      priceVersionId?: number;
    } & Partial<Omit<CustomerFields, 'name'>>)
  | { type: 'customer.update'; id: number; changes: Partial<CustomerFields> }
  | { type: 'customer.archive'; id: number }
  | { type: 'customer.restore'; id: number }
  | {
      type: 'pattern.addVersion';
      customerId: number;
      effectiveFrom: YMD;
      quantities: Quantities;
      /** 없으면 바로 앞 방식을 그대로 잇는다 */
      quantityMode?: QuantityMode;
      id?: number;
    }
  | {
      type: 'pattern.correctVersion';
      versionId: number;
      effectiveFrom?: YMD;
      quantities?: Quantities;
      quantityMode?: QuantityMode;
    }
  | { type: 'pattern.removeVersion'; versionId: number }
  | { type: 'price.addStoreVersion'; effectiveFrom: YMD; unitPrice: number; id?: number }
  | ({
      type: 'price.addCustomerVersion';
      customerId: number;
      effectiveFrom: YMD;
      id?: number;
    } & CustomerPriceInput)
  | ({
      type: 'plan.create';
      name: string;
      unitPrice: number;
      /** 첫 가격이 적용되는 날 (처음 설정은 '2000-01-01') */
      effectiveFrom: YMD;
      sortOrder?: number;
      id?: number;
      versionId?: number;
    } & Partial<PlanComposition>)
  | {
      type: 'plan.update';
      id: number;
      /** 구성 칸은 null로 비울 수 있다. 빠진 칸은 그대로 둔다 */
      changes: { name?: string; sortOrder?: number } & Partial<PlanComposition>;
    }
  | { type: 'plan.addVersion'; planId: number; effectiveFrom: YMD; unitPrice: number; id?: number }
  | { type: 'plan.archive'; id: number }
  | { type: 'plan.restore'; id: number }
  | {
      type: 'storeDay.set';
      date: YMD;
      kind: 'closed' | 'move';
      moveTo?: YMD;
      publicNote?: string;
      internalMemo?: string;
      /** 집마다 다르게: 기본과 다른 집만. 이 날짜의 예외를 통째로 바꾼다 */
      exceptions?: StoreDayExceptionInput[];
    }
  | { type: 'storeDay.clear'; date: YMD }
  | {
      type: 'dayOverride.set';
      customerId: number;
      date: YMD;
      quantity?: number;
      unitPrice?: number;
      publicNote?: string;
      internalMemo?: string;
    }
  | { type: 'dayOverride.clear'; customerId: number; date: YMD }
  | {
      type: 'adjustment.add';
      customerId: number;
      month: YM;
      kind: 'percent' | 'amount';
      value: number;
      publicLabel: string;
      internalMemo?: string;
      sortOrder?: number;
      id?: number;
    }
  | {
      type: 'adjustment.update';
      id: number;
      changes: {
        kind?: 'percent' | 'amount';
        value?: number;
        publicLabel?: string;
        internalMemo?: string | null;
        sortOrder?: number;
      };
    }
  | { type: 'adjustment.remove'; id: number }
  | { type: 'invoice.issue'; customerId: number; month: YM; id?: number }
  | { type: 'invoice.reissue'; customerId: number; month: YM; reason: string; id?: number }
  | { type: 'invoice.void'; invoiceId: number; reason: string }
  | {
      type: 'payment.add';
      customerId: number;
      paidOn: YMD;
      amount: number;
      method?: string;
      memo?: string;
      id?: number;
    }
  | {
      type: 'payment.update';
      id: number;
      changes: { paidOn?: YMD; amount?: number; method?: string | null; memo?: string | null };
    }
  | { type: 'payment.remove'; id: number }
  | { type: 'holiday.set'; date: YMD; name: string }
  | { type: 'holiday.clear'; date: YMD }
  | { type: 'settings.update'; key: SettingKey; value: string };

export type CommandType = Command['type'];

/** 가게 일정의 고객별 예외 입력: 이 집은 안 받음 / 이 집은 moveTo에 */
export interface StoreDayExceptionInput {
  customerId: number;
  action: 'skip' | 'move';
  moveTo?: YMD;
}

export type SettingKey =
  | 'store_name'
  | 'store_phone'
  | 'store_account'
  | 'store_biz_no'
  | 'same_day_cutoff'
  | 'rounding_unit'
  | 'auto_lock'
  | 'backup_dir'
  | 'dismissed_holidays'
  /** 반찬 1개 추가 가격: 가격표에서 읽을 수 없을 때만 쓰는 값 (#23) */
  | 'side_price';

/** 한 번의 '적용'. 실행 취소 단위 */
export interface Batch {
  id: string;
  origin: Origin;
  /** 사람이 읽는 요약 "김씨네 12/10부터 화·목으로 변경" */
  summary: string;
  commands: Command[];
}

/** 명령 계층은 시계를 보지 않는다. 호출하는 쪽이 넘긴다. */
export interface Clock {
  /** 오늘 (로컬) 'YYYY-MM-DD' */
  today: YMD;
  /** 지금 ISO-8601 로컬 시각 '2026-12-01T10:00:00+09:00' */
  now: string;
}
