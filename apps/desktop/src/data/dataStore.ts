/**
 * 앱 데이터 흐름 (M3 화면이 사용): 불러오기 → 명령 준비(미리보기) → 확인 → 저장 → 상태 교체.
 * 금액·달력은 항상 @siwon/commands(엔진)로 계산한다. 화면에서 따로 계산하지 않는다.
 */
import {
  assertConfirmed,
  emptyState,
  prepareBatch,
  prepareRedo,
  prepareUndo,
  type Batch,
  type Clock,
  type Confirmations,
  type DbState,
  type Prepared,
} from '@siwon/commands';
import { applyMutations, loadState } from './backend';

const pad = (n: number) => String(n).padStart(2, '0');

/** 지금 로컬 시각. 명령 계층은 시계를 보지 않으므로 여기서 만들어 넘긴다. */
export function localClock(at = new Date()): Clock {
  const today = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const offset = -at.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const tz = `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
  return { today, now: `${today}T${time}${tz}` };
}

type Listener = (state: DbState) => void;

export class DataStore {
  private current: DbState = emptyState();
  private listeners = new Set<Listener>();
  private saving = false;

  get state(): DbState {
    return this.current;
  }

  /** 저장 중이면 true (업데이트 안내 등이 끼어들지 않도록 `isBusy`에 연결) */
  get busy(): boolean {
    return this.saving;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async load(): Promise<void> {
    this.set(await loadState());
  }

  /** 미리보기. 저장하지 않는다. 검증 실패는 CommandError로 던진다. */
  prepare(batch: Batch, clock = localClock()): Prepared {
    return prepareBatch(this.current, batch, clock);
  }

  prepareUndo(clock = localClock()): Prepared {
    return prepareUndo(this.current, clock);
  }

  prepareRedo(clock = localClock()): Prepared {
    return prepareRedo(this.current, clock);
  }

  /** 확인을 받은 준비 결과를 저장. 저장에 실패하면 상태는 그대로다. */
  async commit(prepared: Prepared, confirm: Confirmations = {}): Promise<void> {
    assertConfirmed(prepared, confirm);
    if (this.saving) throw new Error('앞의 내용을 저장하는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
    this.saving = true;
    try {
      await applyMutations(prepared.expectedNextSeq, prepared.mutations);
      this.set(prepared.nextState);
    } finally {
      this.saving = false;
    }
  }

  private set(state: DbState) {
    this.current = state;
    this.listeners.forEach((fn) => fn(state));
  }
}

export const dataStore = new DataStore();
