// schema.ts(행 타입)와 Rust 마이그레이션 SQL이 어긋나지 않는지 확인한다.
import initSql from '../../../apps/desktop/src-tauri/migrations/0001_init.sql?raw';
import { describe, expect, it } from 'vitest';
import { PRIMARY_KEYS, TABLE_NAMES, type DbState } from './schema';
import { baseSession, KIM } from './test-session';

function sqlTables(sql: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of sql.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)) {
    const columns: string[] = [];
    for (const raw of (m[2] ?? '').split('\n')) {
      const line = raw.replace(/--.*$/, '').trim();
      if (!line || /^(PRIMARY|UNIQUE|CHECK|FOREIGN)\b/.test(line)) continue;
      // 한 줄에 여러 컬럼(mon, tue ...)이 있을 수 있다
      for (const part of line.split(/,\s*(?=[a-z_]+ (?:INTEGER|TEXT))/)) {
        const name = /^([a-z_]+)\s+(INTEGER|TEXT)/.exec(part.trim())?.[1];
        if (name) columns.push(name);
      }
    }
    out.set(m[1] as string, columns);
  }
  return out;
}

/** 모든 테이블에 행이 하나 이상 생기도록 명령을 적용한다 */
function fullState(): DbState {
  const s = baseSession();
  s.run(
    [
      { type: 'settings.update', key: 'store_phone', value: '02-000-0000' },
      { type: 'holiday.set', date: '2026-12-25', name: '성탄절' },
      { type: 'storeDay.set', date: '2026-11-27', kind: 'closed' },
      { type: 'dayOverride.set', customerId: KIM, date: '2026-11-25', quantity: 2 },
      {
        type: 'price.addCustomerVersion',
        customerId: KIM,
        effectiveFrom: '2026-12-01',
        mode: 'inherit',
      },
      {
        type: 'adjustment.add',
        customerId: KIM,
        month: '2026-11',
        kind: 'amount',
        value: -1000,
        publicLabel: '할인',
      },
      { type: 'invoice.issue', customerId: KIM, month: '2026-11' },
      { type: 'payment.add', customerId: KIM, paidOn: '2026-12-01', amount: 1000 },
    ],
    { retroactive: true },
  );
  return s.state;
}

describe('schema.ts ↔ 0001_init.sql', () => {
  const tables = sqlTables(initSql);

  it('테이블 목록이 같다', () => {
    expect([...tables.keys()].sort()).toEqual([...TABLE_NAMES].sort());
  });

  it('명령이 만드는 행의 컬럼이 SQL 컬럼과 정확히 같다', () => {
    const state = fullState();
    for (const t of TABLE_NAMES) {
      if (t === 'meta') continue; // 앱(Rust)만 쓴다
      const row = state[t][0];
      expect(row, `${t}에 행이 없음`).toBeDefined();
      expect(Object.keys(row as object).sort(), t).toEqual([...(tables.get(t) ?? [])].sort());
    }
  });

  it('기본키 컬럼이 SQL 컬럼 안에 있다', () => {
    for (const t of TABLE_NAMES) {
      for (const k of PRIMARY_KEYS[t]) expect(tables.get(t)).toContain(k);
    }
  });
});
