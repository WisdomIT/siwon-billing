// 테스트 도우미: 명령으로 DB 상태를 만들고, 저장 단계(Rust)를 applyMutations로 흉내 낸다.
import { expect } from 'vitest';
import { computeMonth } from './bridge';
import {
  assertConfirmed,
  prepareBatch,
  prepareRedo,
  prepareUndo,
  type Confirmations,
  type Prepared,
} from './history';
import { applyMutations } from './mutation';
import { emptyState, type DbState } from './schema';
import type { Clock, Command } from './types';

export const clock = (today = '2026-12-01', time = '10:00:00'): Clock => ({
  today,
  now: `${today}T${time}+09:00`,
});

export const ALL: Confirmations = { retroactive: true, issuedMonth: true, moneyRecords: true };

export class Session {
  state: DbState = emptyState();
  today = '2026-12-01';
  private n = 0;

  private commit(p: Prepared, confirm: Confirmations): Prepared {
    assertConfirmed(p, confirm);
    // 저장 단계가 같은 mutations로 같은 상태를 만들어야 한다 (메모리 상태 = DB)
    expect(applyMutations(this.state, p.mutations)).toEqual(p.nextState);
    this.state = p.nextState;
    return p;
  }

  prepare(commands: Command[]): Prepared {
    return prepareBatch(
      this.state,
      { id: `b${this.n + 1}`, origin: 'ui', summary: `작업 ${this.n + 1}`, commands },
      clock(this.today),
    );
  }

  run(commands: Command[], confirm: Confirmations = {}): Prepared {
    const p = this.prepare(commands);
    this.n += 1;
    return this.commit(p, confirm);
  }

  undo(confirm: Confirmations = {}): Prepared {
    return this.commit(prepareUndo(this.state, clock(this.today)), confirm);
  }

  redo(confirm: Confirmations = {}): Prepared {
    return this.commit(prepareRedo(this.state, clock(this.today)), confirm);
  }

  month(customerId: number, month = '2026-12') {
    return computeMonth(this.state, customerId, month);
  }

  /** 12월 배달일(일자 숫자) */
  days(customerId: number, month = '2026-12'): number[] {
    return this.month(customerId, month).calendar.days.map((d) => Number(d.date.slice(8)));
  }
}

export const KIM = 1;
export const PARK = 2;
export const ACOMPANY = 3;

/** TEST_CASES.md 공통 전제를 명령으로 만든다 */
export function baseSession(): Session {
  const s = new Session();
  s.run(
    [
      { type: 'price.addStoreVersion', effectiveFrom: '2026-01-01', unitPrice: 4000 },
      {
        type: 'customer.create',
        customerType: 'household',
        name: '김씨네',
        initialPattern: { effectiveFrom: '2026-03-01', quantities: { mon: 1, wed: 1, fri: 1 } },
      },
      {
        type: 'customer.create',
        customerType: 'household',
        name: '박씨네',
        initialPattern: { effectiveFrom: '2026-03-01', quantities: { tue: 1, thu: 1 } },
      },
      {
        type: 'customer.create',
        customerType: 'company',
        name: 'A회사',
        initialPattern: { effectiveFrom: '2026-11-01', quantities: { mon: 30, wed: 30, fri: 20 } },
        initialPrice: { mode: 'fixed', unitPrice: 6000 },
      },
    ],
    { retroactive: true },
  );
  return s;
}

/** command_log를 뺀 데이터만 (실행 취소 비교용) */
export function dataOnly(state: DbState): Omit<DbState, 'command_log'> {
  const { command_log: _log, ...rest } = state;
  void _log;
  const sorted = Object.fromEntries(
    Object.entries(rest).map(([k, rows]) => [
      k,
      [...(rows as readonly object[])].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      ),
    ]),
  );
  return sorted as unknown as Omit<DbState, 'command_log'>;
}
