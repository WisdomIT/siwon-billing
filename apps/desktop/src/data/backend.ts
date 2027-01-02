/**
 * Rust(Tauri) 저장소 호출. 화면은 테이블에 직접 쓰지 않고, 명령 계층이 만든 변경만 여기로 넘긴다.
 */
import { invoke } from '@tauri-apps/api/core';
import type { DbState, Mutation } from '@siwon/commands';
import type { BackupList, DataSummary } from '../lib/backups';
import { memoryBackend } from './memoryBackend';

/** Tauri 창 안인지. 브라우저 개발 모드에서만 메모리 저장소를 쓴다. */
const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const memory = !inTauri && import.meta.env.DEV ? memoryBackend : null;

/** Rust `AppError`와 같은 모양. message는 사장님께 그대로 보여 줄 문장 */
export interface BackendError {
  code: string;
  message: string;
  detail: string;
}

const FALLBACK = '잠시 문제가 생겼어요. 앱을 껐다가 다시 열어 주세요.';

export function toBackendError(e: unknown): BackendError {
  if (typeof e === 'object' && e !== null && 'code' in e && 'message' in e) {
    const o = e as Partial<BackendError>;
    return {
      code: String(o.code),
      message: String(o.message || FALLBACK),
      detail: String(o.detail ?? ''),
    };
  }
  return { code: 'UNKNOWN', message: FALLBACK, detail: String(e) };
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toBackendError(e);
  }
}

export function loadState(): Promise<DbState> {
  return memory ? memory.loadState() : call<DbState>('load_state');
}

/** 한 트랜잭션으로 저장. 반환값 = 저장 후 다음 seq */
export function applyMutations(expectedNextSeq: number, mutations: Mutation[]): Promise<number> {
  if (memory)
    return memory.applyMutations(expectedNextSeq, mutations).catch((e) => {
      throw toBackendError(e);
    });
  return call<number>('apply_mutations', { expectedNextSeq, mutations });
}

/** 지금 백업. 반환값 = 백업 파일 경로 */
export function backupNow(reason: string): Promise<string> {
  return memory ? memory.backupNow(reason) : call<string>('backup_now', { reason });
}

/** 백업 폴더와 그 안의 백업 파일 (최근 것이 먼저) */
export function listBackups(): Promise<BackupList> {
  return memory ? memory.listBackups() : call<BackupList>('list_backups');
}

export function openBackupFolder(): Promise<void> {
  if (memory) return Promise.resolve();
  return call<void>('open_backup_folder');
}

/** 지금 데이터의 요약 */
export function dataSummary(): Promise<DataSummary> {
  return memory ? memory.dataSummary() : call<DataSummary>('data_summary');
}

/** 백업 파일을 검사하고 요약을 읽는다. 읽을 수 없는 파일이면 오류 */
export function inspectBackup(path: string): Promise<DataSummary> {
  return memory ? memory.inspectBackup(path) : call<DataSummary>('inspect_backup', { path });
}

/** 백업에서 복원 (지금 데이터는 먼저 백업된다). 끝나면 restartApp을 부른다 */
export function restoreBackup(path: string): Promise<string> {
  return memory ? memory.restoreBackup() : call<string>('restore_backup', { path });
}

/** 고른 위치에 백업 파일 만들기 */
export function exportBackup(path: string): Promise<void> {
  return memory
    ? memory.restoreBackup().then(() => undefined)
    : call<void>('export_backup', { path });
}

const BACKUP_FILTER = [{ name: '백업 파일', extensions: ['db'] }];

/** 폴더 고르기. 고르지 않으면 null */
export async function pickFolder(title: string): Promise<string | null> {
  if (memory) return memory.unavailable();
  const { open } = await import('@tauri-apps/plugin-dialog');
  return open({ directory: true, multiple: false, title });
}

/** 복원할 백업 파일 고르기. 고르지 않으면 null */
export async function pickBackupFile(): Promise<string | null> {
  if (memory) return memory.unavailable();
  const { open } = await import('@tauri-apps/plugin-dialog');
  return open({
    multiple: false,
    directory: false,
    title: '백업 파일 선택',
    filters: BACKUP_FILTER,
  });
}

/** 백업 파일을 저장할 위치 고르기. 고르지 않으면 null */
export async function pickBackupTarget(defaultName: string): Promise<string | null> {
  if (memory) return memory.unavailable();
  const { save } = await import('@tauri-apps/plugin-dialog');
  return save({ title: '백업 파일 만들기', defaultPath: defaultName, filters: BACKUP_FILTER });
}

/** 앱 다시 시작 (복원한 뒤) */
export async function restartApp(): Promise<void> {
  if (memory) {
    window.location.reload();
    return;
  }
  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}

export interface OutFile {
  name: string;
  data: Uint8Array;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** 영수증 파일 저장: 문서 폴더/시원국반찬 영수증/YYYY-MM/. 반환값 = 저장한 폴더 */
export function saveReceiptFiles(month: string, files: OutFile[]): Promise<string> {
  if (memory) return memory.saveReceiptFiles(month, files);
  return call<string>('save_receipt_files', {
    month,
    files: files.map((f) => ({ name: f.name, dataB64: toBase64(f.data) })),
  });
}

/** 지금 창의 인쇄 창을 연다 (인쇄할 내용은 receiptExport가 붙여 둔다) */
export function printWindow(): Promise<void> {
  if (memory) {
    window.print();
    return Promise.resolve();
  }
  return call<void>('print_window');
}

/** 저장한 영수증 폴더를 파일 탐색기로 열기 */
export function openReceiptFolder(path: string): Promise<void> {
  if (memory) return Promise.resolve();
  return call<void>('open_receipt_folder', { path });
}

/** DB를 아예 열지 못한 상태(백업할 데이터에 접근할 수 없음) */
const NO_DATABASE = new Set(['OPEN_FAILED', 'SCHEMA_TOO_NEW', 'MIGRATION_FAILED', 'LOAD_FAILED']);

/**
 * 업데이트 설치 직전 백업 (RELEASE_UPDATE.md §5). 백업에 실패하면 설치하지 않는다.
 * 단, DB를 열지 못한 상태라면 업데이트가 해결책일 수 있으므로 백업 없이 진행한다.
 */
export async function backupBeforeUpdate(version: string): Promise<void> {
  try {
    await backupNow(`pre-update-v${version}`);
  } catch (e) {
    if (NO_DATABASE.has(toBackendError(e).code)) return;
    throw e;
  }
}
