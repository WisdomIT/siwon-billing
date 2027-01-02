/** 백업 목록을 화면 말로 바꾸기 (STORAGE_BACKUP.md "자동 백업"). 파일은 Rust가 다룬다 */
import type { YMD } from '@siwon/engine';
import { dayLabel, monthLabel } from './format';

/** Rust `BackupFile` */
export interface BackupFile {
  path: string;
  name: string;
  /** 'YYYY-MM-DD HH:MM:SS' (만든 PC의 현지 시각) */
  createdAt: string;
  /** start, manual, pre-issue-2026-12, pre-update-v0.3.0 … */
  reason: string;
  size: number;
}

export interface BackupList {
  dir: string;
  files: BackupFile[];
}

/** Rust `DataSummary`: 복원 전에 비교해 보여 주는 값 */
export interface DataSummary {
  customers: number;
  lastInvoiceMonth: string | null;
  lastChangeAt: string | null;
}

/** 만든 이유 */
export function backupReasonLabel(reason: string): string {
  if (reason === 'start') return '앱 시작';
  if (reason === 'manual') return '직접 백업';
  if (reason === 'pre-restore') return '복원 전';
  if (reason.startsWith('pre-update')) return '앱 업데이트 전';
  if (reason.startsWith('pre-migrate')) return '앱 업데이트 후 첫 실행';
  const issue = /^pre-issue-(\d{4}-\d{2})$/.exec(reason);
  if (issue?.[1]) return `${monthLabel(issue[1])} 영수증 발행 전`;
  return '그 밖의 백업';
}

/** 얼마나 보관하는지 */
export function backupKeepLabel(reason: string): string {
  return reason === 'start' ? '최근 30개' : '계속 보관';
}

/** '2027-01-13 09:00:12' → '1월 13일 (수) 오전 9:00' */
export function backupTimeLabel(createdAt: string): string {
  const [date = '', time = ''] = createdAt.split(' ');
  const [h = 0, m = 0] = time.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${dayLabel(date)} ${h < 12 ? '오전' : '오후'} ${hour}:${String(m).padStart(2, '0')}`;
}

/** [백업 파일 만들기]의 기본 파일 이름 */
export function backupFileName(today: YMD): string {
  return `시원국반찬 백업 ${today}.db`;
}
