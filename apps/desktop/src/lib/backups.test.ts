import { describe, expect, it } from 'vitest';
import { backupFileName, backupKeepLabel, backupReasonLabel, backupTimeLabel } from './backups';

describe('백업 목록 표시', () => {
  it('만든 이유를 화면 말로 바꾼다', () => {
    expect(backupReasonLabel('start')).toBe('앱 시작');
    expect(backupReasonLabel('manual')).toBe('직접 백업');
    expect(backupReasonLabel('pre-restore')).toBe('복원 전');
    expect(backupReasonLabel('pre-issue-2026-12')).toBe('2026년 12월 영수증 발행 전');
    expect(backupReasonLabel('pre-update-v0.4.0')).toBe('앱 업데이트 전');
    expect(backupReasonLabel('pre-migrate-v0.4.0')).toBe('앱 업데이트 후 첫 실행');
    expect(backupReasonLabel('something-else')).toBe('그 밖의 백업');
  });

  it('앱 시작 백업만 개수를 정해 보관한다', () => {
    expect(backupKeepLabel('start')).toBe('최근 30개');
    expect(backupKeepLabel('pre-issue-2026-12')).toBe('계속 보관');
  });

  it('만든 시각은 날짜와 오전·오후로 보여 준다', () => {
    expect(backupTimeLabel('2027-01-13 09:00:12')).toBe('1월 13일 (수) 오전 9:00');
    expect(backupTimeLabel('2027-01-02 12:05:00')).toBe('1월 2일 (토) 오후 12:05');
    expect(backupTimeLabel('2027-01-02 00:30:00')).toBe('1월 2일 (토) 오전 12:30');
    expect(backupTimeLabel('2027-01-02 18:07:59')).toBe('1월 2일 (토) 오후 6:07');
  });

  it('백업 파일 이름에는 날짜가 들어간다', () => {
    expect(backupFileName('2027-01-02')).toBe('시원국반찬 백업 2027-01-02.db');
  });
});
