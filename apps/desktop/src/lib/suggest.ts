/** 왼쪽 "오늘 할 일" 목록 계산 */
import { computeMonth, getSetting, type CommandLogRow, type DbState } from '@siwon/commands';
import { dates, type YM, type YMD } from '@siwon/engine';

export interface HolidaySuggestion {
  date: YMD;
  name: string;
  /** 그날 배달이 있는 고객 수 */
  customers: number;
}

/**
 * "○일 ○○인데 쉬나요?" — 이 달 공휴일 중 가게 일정이 없고, '배달함'으로 답하지 않았고,
 * 실제로 배달이 있는 날만 (BILLING_LOGIC §5: 공휴일은 제안만)
 */
export function holidaySuggestions(state: DbState, month: YM): HolidaySuggestion[] {
  const dismissed = new Set(getSetting(state, 'dismissed_holidays').split(',').filter(Boolean));
  const storeDays = new Set(state.store_days.map((s) => s.date));
  const candidates = state.holidays.filter(
    (h) => dates.monthOf(h.date) === month && !storeDays.has(h.date) && !dismissed.has(h.date),
  );
  if (!candidates.length) return [];
  const active = state.customers.filter((c) => !c.archived_at);
  const counts = new Map<YMD, number>();
  for (const c of active) {
    try {
      for (const d of computeMonth(state, c.id, month).calendar.days) {
        if (d.quantity > 0) counts.set(d.date, (counts.get(d.date) ?? 0) + 1);
      }
    } catch {
      // 계산할 수 없는 고객은 건너뛴다
    }
  }
  return candidates
    .map((h) => ({ date: h.date, name: h.name, customers: counts.get(h.date) ?? 0 }))
    .filter((s) => s.customers > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface WarningItem {
  customerId: number;
  name: string;
  date: YMD;
  text: string;
}

/** 확인이 필요한 칸: 옮겨 와서 합쳐진 날, 쉬는 날에 배달하는 날 */
export function monthWarnings(state: DbState, month: YM): WarningItem[] {
  const out: WarningItem[] = [];
  for (const c of state.customers.filter((x) => !x.archived_at)) {
    try {
      for (const w of computeMonth(state, c.id, month).calendar.warnings) {
        out.push({
          customerId: c.id,
          name: c.name,
          date: w.date,
          text: w.code === 'MERGED' ? '옮겨 온 배달과 겹쳐 합쳐졌어요' : '쉬는 날인데 배달해요',
        });
      }
    } catch {
      // 계산 오류는 월 표에서 보여 준다
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface RecentChange {
  batchId: string;
  summary: string;
  at: string;
  origin: CommandLogRow['origin'];
}

/** 최근 변경 (되돌리지 않은 것, 최신순) */
export function recentChanges(state: DbState, limit = 5): RecentChange[] {
  const seen = new Map<string, RecentChange & { seq: number }>();
  for (const r of state.command_log) {
    if (r.undone_at) continue;
    const prev = seen.get(r.batch_id);
    if (!prev || r.seq > prev.seq) {
      seen.set(r.batch_id, {
        batchId: r.batch_id,
        summary: r.summary,
        at: r.created_at,
        origin: r.origin,
        seq: r.seq,
      });
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, limit)
    .map(({ seq: _seq, ...rest }) => {
      void _seq;
      return rest;
    });
}
