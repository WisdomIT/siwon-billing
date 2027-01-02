/**
 * 개발용 메모리 저장소: Tauri 밖(브라우저 `pnpm --filter desktop exec vite`)에서 화면을 확인할 때만 쓴다.
 * 실제 앱(Tauri)에서는 쓰이지 않는다. `?demo`를 붙이면 TEST_CASES 공통 전제 데이터로 시작한다.
 * Rust `apply_mutations`처럼 seq와 이전 값을 확인한다.
 */
import {
  applyMutations,
  defaultPlanRows,
  emptyState,
  mutationKey,
  nextSeq,
  prepareBatch,
  type DbState,
  type Mutation,
} from '@siwon/commands';
import type { BackupFile, BackupList, DataSummary } from '../lib/backups';

let state: DbState = emptyState();
let seeded = false;

function seed(): void {
  if (seeded) return;
  seeded = true;
  state = {
    ...state,
    // 실제 DB는 마이그레이션 0005가 가격표를 넣는다
    ...defaultPlanRows('2026-12-01T09:00:00+09:00'),
    holidays: [
      { date: '2026-12-25', name: '성탄절', source: 'bundled' },
      { date: '2027-01-01', name: '신정', source: 'bundled' },
    ],
  };
  if (!new URLSearchParams(window.location.search).has('demo')) return;
  const p = prepareBatch(
    state,
    {
      id: 'demo',
      origin: 'import',
      summary: '예시 데이터',
      commands: [
        {
          type: 'customer.create',
          customerType: 'household',
          name: '김씨네',
          phone: '010-0000-0001',
          initialPattern: { effectiveFrom: '2026-03-01', quantities: { mon: 1, wed: 1, fri: 1 } },
          initialPrice: { mode: 'plan', planId: 5 }, // 국1 반찬4 · 주3회
        },
        {
          type: 'customer.create',
          customerType: 'household',
          name: '박씨네',
          initialPattern: { effectiveFrom: '2026-03-01', quantities: { tue: 1, thu: 1 } },
          initialPrice: { mode: 'plan', planId: 3 }, // 국1 반찬4 · 주2회
        },
        {
          type: 'customer.create',
          customerType: 'company',
          name: 'A회사',
          initialPattern: {
            effectiveFrom: '2026-11-01',
            quantities: { mon: 30, wed: 30, fri: 20 },
          },
          initialPrice: { mode: 'fixed', unitPrice: 6000 }, // 이 고객만 다른 가격
        },
        {
          // 매일 주문받는 곳 (TEST_CASES "매일 주문받는 곳"의 B회사와 같은 모양)
          type: 'customer.create',
          customerType: 'company',
          name: 'B회사',
          initialPattern: {
            effectiveFrom: '2026-12-01',
            quantities: { mon: 30, tue: 30, wed: 30, thu: 30, fri: 30 },
            quantityMode: 'daily',
          },
          initialPrice: { mode: 'plan', planId: 11 }, // 회사 기본
        },
      ],
    },
    { today: '2026-12-01', now: '2026-12-01T09:00:00+09:00' },
  );
  state = p.nextState;
}

export const memoryBackend = {
  async loadState(): Promise<DbState> {
    seed();
    return state;
  },
  async applyMutations(expectedNextSeq: number, mutations: Mutation[]): Promise<number> {
    if (nextSeq(state) !== expectedNextSeq) {
      throw { code: 'OUT_OF_SYNC', message: '저장된 데이터가 화면과 달라요.', detail: 'seq' };
    }
    for (const m of mutations) {
      const rows = state[m.table] as readonly object[];
      const key = mutationKey(m);
      const current =
        rows.find((r) =>
          Object.entries(key).every(([k, v]) => (r as Record<string, unknown>)[k] === v),
        ) ?? null;
      if (JSON.stringify(current) !== JSON.stringify(m.before)) {
        // 키 순서 차이로 오탐하지 않도록 값만 비교
        const same =
          current !== null &&
          m.before !== null &&
          Object.entries(m.before).every(([k, v]) => (current as Record<string, unknown>)[k] === v);
        if (!same) {
          throw { code: 'OUT_OF_SYNC', message: '저장된 데이터가 화면과 달라요.', detail: m.table };
        }
      }
    }
    state = applyMutations(state, mutations);
    return nextSeq(state);
  },
  async backupNow(reason: string): Promise<string> {
    return `(브라우저 개발용: 백업 안 함) ${reason}`;
  },
  /** 브라우저 개발용: 화면을 볼 수 있게 꾸민 목록 */
  async listBackups(): Promise<BackupList> {
    const file = (createdAt: string, reason: string): BackupFile => {
      const name = `siwon-billing_${createdAt.replace(/[-:]/g, '').replace(' ', '_')}_${reason}.db`;
      return { path: `(브라우저 개발용)/${name}`, name, createdAt, reason, size: 245_760 };
    };
    return {
      dir: '(브라우저 개발용: 백업 폴더 없음)',
      files: [
        file('2027-01-02 09:00:00', 'start'),
        file('2027-01-01 08:55:12', 'start'),
        file('2026-12-31 09:01:40', 'start'),
        file('2026-12-30 09:03:05', 'start'),
        file('2026-12-29 09:00:31', 'start'),
        file('2026-12-28 08:58:47', 'start'),
        file('2026-12-26 09:02:19', 'start'),
        file('2026-12-20 09:03:00', 'pre-update-v0.3.0'),
        file('2026-12-01 10:12:00', 'pre-issue-2026-11'),
      ],
    };
  },
  async dataSummary(): Promise<DataSummary> {
    const issued = state.invoices.filter((i) => i.status === 'issued').map((i) => i.month);
    const changes = state.command_log.map((c) => c.created_at);
    return {
      customers: state.customers.filter((c) => !c.archived_at).length,
      lastInvoiceMonth: issued.sort().at(-1) ?? null,
      lastChangeAt: changes.sort().at(-1) ?? null,
    };
  },
  async inspectBackup(path: string): Promise<DataSummary> {
    const stamp = /_(\d{4})(\d{2})(\d{2})_/.exec(path);
    return {
      customers: 4,
      lastInvoiceMonth: '2026-11',
      lastChangeAt: stamp ? `${stamp[1]}-${stamp[2]}-${stamp[3]}T09:00:00` : null,
    };
  },
  async restoreBackup(): Promise<string> {
    throw {
      code: 'DEMO',
      message: '브라우저 미리보기에서는 백업 파일을 다룰 수 없어요. 앱에서 해 주세요.',
      detail: '',
    };
  },
  async unavailable(): Promise<null> {
    return this.restoreBackup().then(() => null);
  },
  /** 브라우저 개발용: 파일마다 내려받기 */
  async saveReceiptFiles(month: string, files: { name: string; data: Uint8Array }[]) {
    for (const f of files) {
      const type = 'application/pdf';
      const url = URL.createObjectURL(new Blob([f.data.slice()], { type }));
      const a = document.createElement('a');
      a.href = url;
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    return `(브라우저 개발용: 내려받기) ${month}`;
  },
};
