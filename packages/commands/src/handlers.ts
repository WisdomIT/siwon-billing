/**
 * 명령 하나 → 검증 + 행 단위 변경(Mutation) 목록.
 * 상태를 직접 바꾸지 않는다. 같은 batch 안의 다음 명령은 앞 명령을 적용한 상태를 본다.
 */
import { dates, resolveVersion, type QuantityMode, type Weekday, type YM } from '@siwon/engine';
import { computeMonth } from './bridge';
import { buildInvoiceSnapshot } from './snapshot';
import { CommandError } from './errors';
import type { PlanComposition } from './defaultPlans';
import { formatBizNo, formatPhone } from './phone';
import { findRow, nextId, put, remove, type Mutation } from './mutation';
import type {
  CustomerPriceVersionRow,
  CustomerRow,
  DbState,
  InvoiceRow,
  PatternVersionRow,
  PricePlanRow,
  ReceiptStyle,
  StoreDayExceptionRow,
} from './schema';
import type { Clock, Command, CustomerFields, Quantities, SettingKey } from './types';
import { getCustomer, int, oneOf, optionalText, pickId, requiredText, ym, ymd } from './validate';

export interface HandlerContext extends Clock {
  /** 이 명령의 command_log.seq. 새 버전의 created_seq로 쓴다 */
  seq: number;
}

export interface Handled {
  /** id 등을 채운 명령. command_log.payload_json에 저장되고 다시 실행할 때 쓴다 */
  resolved: Command;
  mutations: Mutation[];
}

const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const RECEIPT_STYLES: readonly ReceiptStyle[] = ['auto', 'receipt', 'statement'];
/** 대체 배달은 원래 날짜에서 이 범위 안 (엔진 달력 여유 범위 CALENDAR_MARGIN_DAYS와 같음) */
const MAX_MOVE_DAYS = 14;
const MAX_QUANTITY = 10_000;
const MAX_PRICE = 10_000_000;
const MAX_AMOUNT = 1_000_000_000;

function quantitiesRow(q: unknown): Pick<PatternVersionRow, Weekday> {
  if (typeof q !== 'object' || q === null) {
    throw new CommandError('INVALID_INPUT', '배달 요일과 수량을 골라 주세요.');
  }
  for (const k of Object.keys(q)) oneOf(k, WEEKDAYS, '요일');
  const src = q as Quantities;
  const row = {} as Pick<PatternVersionRow, Weekday>;
  for (const w of WEEKDAYS) {
    row[w] = src[w] === undefined ? 0 : int(src[w], '수량', { min: 0, max: MAX_QUANTITY });
  }
  return row;
}

const QUANTITY_MODES: readonly QuantityMode[] = ['fixed', 'daily'];

function quantityMode(value: unknown): QuantityMode {
  return oneOf(value, QUANTITY_MODES, '인원 방식');
}

/** 그날 이 고객에게 적용되는 방식 (버전이 없으면 fixed) */
function quantityModeAt(state: DbState, customerId: number, date: string): QuantityMode {
  const versions = state.pattern_versions
    .filter((r) => r.customer_id === customerId)
    .map((r) => ({ effectiveFrom: r.effective_from, createdSeq: r.created_seq, row: r }));
  return resolveVersion(versions, date)?.row.quantity_mode ?? 'fixed';
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

/**
 * 매일 주문받는 곳은 오늘까지 수량을 다 적어야 발행할 수 있다 (BILLING_LOGIC §11).
 * 안 적은 날은 0으로 계산되므로, 빠뜨린 채 발행하면 덜 청구된다.
 */
function assertAllEntered(state: DbState, customer: CustomerRow, month: YM, today: string): void {
  const missing = computeMonth(state, customer.id, month)
    .calendar.unconfirmed.map((u) => u.date)
    .filter((d) => d <= today);
  if (!missing.length) return;
  const shown = missing.slice(0, 5).map(md).join(', ') + (missing.length > 5 ? ' …' : '');
  throw new CommandError(
    'UNCONFIRMED_DAYS',
    `${customer.name}: 인원 미입력 ${missing.length}일 (${shown}). 입력 후 발행해 주세요. 주문이 없던 날은 0을 입력해 주세요.`,
    missing.join(','),
  );
}

function customerFields(c: Partial<CustomerFields>, base: CustomerFields): CustomerFields {
  return {
    name: c.name === undefined ? base.name : requiredText(c.name, '고객 이름', 100),
    unitLabel: c.unitLabel === undefined ? base.unitLabel : requiredText(c.unitLabel, '단위', 10),
    phone: c.phone === undefined ? base.phone : phoneOrNull(optionalText(c.phone, '전화번호', 50)),
    address: c.address === undefined ? base.address : optionalText(c.address, '주소', 300),
    bizNo:
      c.bizNo === undefined ? base.bizNo : bizNoOrNull(optionalText(c.bizNo, '사업자번호', 30)),
    contactName:
      c.contactName === undefined ? base.contactName : optionalText(c.contactName, '담당자', 50),
    receiptStyle:
      c.receiptStyle === undefined
        ? base.receiptStyle
        : oneOf(c.receiptStyle, RECEIPT_STYLES, '영수증 모양'),
    memo: c.memo === undefined ? base.memo : optionalText(c.memo, '메모'),
    sortOrder: c.sortOrder === undefined ? base.sortOrder : int(c.sortOrder, '순서'),
  };
}

function toCustomerRow(
  id: number,
  type: CustomerRow['type'],
  f: CustomerFields,
  archivedAt: string | null,
  createdAt: string,
): CustomerRow {
  return {
    id,
    type,
    name: f.name,
    unit_label: f.unitLabel,
    phone: f.phone,
    address: f.address,
    biz_no: f.bizNo,
    contact_name: f.contactName,
    receipt_style: f.receiptStyle,
    memo: f.memo,
    sort_order: f.sortOrder,
    archived_at: archivedAt,
    created_at: createdAt,
  };
}

function fieldsOf(c: CustomerRow): CustomerFields {
  return {
    name: c.name,
    unitLabel: c.unit_label,
    phone: c.phone,
    address: c.address,
    bizNo: c.biz_no,
    contactName: c.contact_name,
    receiptStyle: c.receipt_style,
    memo: c.memo,
    sortOrder: c.sort_order,
  };
}

const phoneOrNull = (v: string | null) => (v === null ? null : formatPhone(v) || null);
const bizNoOrNull = (v: string | null) => (v === null ? null : formatBizNo(v) || null);

/** 고객 단가 행의 mode·단가·기준 가격 (기준 가격은 있어야 하고 보관되지 않아야 한다) */
function customerPriceFields(
  state: DbState,
  input: { mode: unknown; unitPrice?: unknown; planId?: unknown },
): Pick<CustomerPriceVersionRow, 'mode' | 'unit_price' | 'plan_id'> {
  const mode = oneOf(input.mode, ['inherit', 'plan', 'fixed'] as const, '단가 방식');
  if (mode === 'fixed') return { mode, unit_price: price(input.unitPrice), plan_id: null };
  if (mode === 'plan') {
    const plan = state.price_plans.find((p) => p.id === input.planId);
    if (!plan)
      throw new CommandError('NOT_FOUND', '기준 가격을 골라 주세요.', String(input.planId));
    if (plan.archived_at) {
      throw new CommandError(
        'ARCHIVED',
        `'${plan.name}'은(는) 더 쓰지 않는 기준 가격이에요. 다른 기준 가격을 골라 주세요.`,
      );
    }
    return { mode, unit_price: null, plan_id: plan.id };
  }
  return { mode, unit_price: null, plan_id: null };
}

function getPlan(state: DbState, id: unknown): PricePlanRow {
  const p = state.price_plans.find((r) => r.id === id);
  if (!p) throw new CommandError('NOT_FOUND', '기준 가격을 찾지 못했어요.', String(id));
  return p;
}

function planName(state: DbState, name: unknown, exceptId?: number): string {
  const n = requiredText(name, '기준 가격 이름', 30);
  if (state.price_plans.some((p) => p.id !== exceptId && !p.archived_at && p.name === n)) {
    throw new CommandError('CONFLICT', `'${n}' 기준 가격이 이미 있어요. 다른 이름을 써 주세요.`);
  }
  return n;
}

const PLAN_KINDS = ['household', 'company'] as const;

/** 구성 칸: 빠진 칸은 base 그대로, null은 비움. 숫자는 0 이상의 정수면 된다(제한 없음, #22) */
function planComposition(
  input: Partial<PlanComposition>,
  base: Pick<PricePlanRow, 'kind' | 'soup_count' | 'side_count' | 'per_week'>,
): Pick<PricePlanRow, 'kind' | 'soup_count' | 'side_count' | 'per_week'> {
  const count = (v: number | null | undefined, fallback: number | null, what: string) =>
    v === undefined ? fallback : v === null ? null : int(v, what, { min: 0, max: 99 });
  return {
    kind:
      input.kind === undefined
        ? base.kind
        : input.kind === null
          ? null
          : oneOf(input.kind, PLAN_KINDS, '가정/회사 구분'),
    soup_count: count(input.soupCount, base.soup_count, '국 개수'),
    side_count: count(input.sideCount, base.side_count, '반찬 개수'),
    per_week: count(input.perWeek, base.per_week, '주 횟수'),
  };
}

const NO_COMPOSITION = { kind: null, soup_count: null, side_count: null, per_week: null } as const;

/** 같은 구성(가정/회사·국·반찬·주 횟수)은 쓰는 것끼리 겹치면 안 된다. 구성이 없는 것은 비교하지 않는다 */
function assertCompositionFree(
  state: DbState,
  c: Pick<PricePlanRow, 'kind' | 'soup_count' | 'side_count' | 'per_week'>,
  exceptId?: number,
): void {
  if (c.soup_count === null && c.side_count === null && c.per_week === null) return;
  const hit = state.price_plans.find(
    (p) =>
      p.id !== exceptId &&
      !p.archived_at &&
      p.kind === c.kind &&
      p.soup_count === c.soup_count &&
      p.side_count === c.side_count &&
      p.per_week === c.per_week,
  );
  if (hit) {
    throw new CommandError(
      'CONFLICT',
      `같은 구성의 기준 가격 '${hit.name}'이(가) 이미 있어요. 그 기준 가격의 가격을 바꾸거나 구성을 다르게 해 주세요.`,
    );
  }
}

function price(value: unknown): number {
  return int(value, '단가', { min: 0, max: MAX_PRICE });
}

function activeInvoice(state: DbState, customerId: number, month: YM): InvoiceRow | null {
  return (
    state.invoices.find(
      (r) => r.customer_id === customerId && r.month === month && r.status === 'issued',
    ) ?? null
  );
}

/** 청구서 행 + 스냅샷 (BILLING_LOGIC §11). 이후 엔진·고객 정보가 바뀌어도 이 값으로 다시 출력한다. */
function buildInvoiceRow(
  state: DbState,
  customer: CustomerRow,
  month: YM,
  id: number,
  ctx: HandlerContext,
): InvoiceRow {
  const snapshot = buildInvoiceSnapshot(state, customer, month, ctx);
  assertAllEntered(state, customer, month, ctx.today);
  return {
    id,
    customer_id: customer.id,
    month,
    version: snapshot.version,
    status: 'issued',
    total: snapshot.draft.total,
    prev_balance: snapshot.prevBalance,
    snapshot_json: JSON.stringify(snapshot),
    engine_version: snapshot.engineVersion,
    issued_at: ctx.now,
    voided_at: null,
    void_reason: null,
  };
}

function settingValue(key: SettingKey, value: unknown): string {
  const v = typeof value === 'string' ? value.trim() : '';
  switch (key) {
    case 'store_name':
      return requiredText(v, '가게 이름', 50);
    case 'store_phone':
      return formatPhone(optionalText(v, '가게 전화번호', 50) ?? '');
    case 'store_account':
      return optionalText(v, '입금 계좌', 100) ?? '';
    case 'store_biz_no':
      return formatBizNo(optionalText(v, '사업자등록번호', 20) ?? '');
    case 'same_day_cutoff':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) {
        throw new CommandError('INVALID_INPUT', '마감 시각은 09:00처럼 적어 주세요.', v);
      }
      return v;
    case 'rounding_unit':
      return oneOf(v, ['0', '10', '100', '1000'], '끝전 정리 단위');
    case 'auto_lock':
      return oneOf(v, ['0', '1'], '지난 날짜 보호');
    case 'backup_dir':
      return optionalText(v, '백업 폴더', 1000) ?? '';
    case 'dismissed_holidays': {
      // "공휴일인데 쉬나요?"에 '배달함'으로 답한 날짜들 (쉼표로 구분, 정렬·중복 제거)
      const list = v ? v.split(',').map((d) => ymd(d.trim(), '공휴일')) : [];
      return [...new Set(list)].sort().join(',');
    }
    case 'side_price':
      return String(int(Number(v), '반찬 1개 추가 가격', { min: 0, max: MAX_PRICE }));
  }
}

export function handle(state: DbState, cmd: Command, ctx: HandlerContext): Handled {
  const now = ctx.now;
  switch (cmd.type) {
    case 'customer.create': {
      const customerType = oneOf(cmd.customerType, ['household', 'company'] as const, '고객 종류');
      const id = pickId(cmd.id, state.customers, nextId(state, 'customers'));
      const fields = customerFields(
        { ...cmd, name: cmd.name },
        {
          name: '',
          unitLabel: customerType === 'company' ? '인분' : '회',
          phone: null,
          address: null,
          bizNo: null,
          contactName: null,
          receiptStyle: 'auto',
          memo: null,
          sortOrder: 0,
        },
      );
      const effectiveFrom = ymd(cmd.initialPattern?.effectiveFrom, '배달 시작');
      const patternVersionId = pickId(
        cmd.patternVersionId,
        state.pattern_versions,
        nextId(state, 'pattern_versions'),
      );
      const mutations: Mutation[] = [
        put(state, 'customers', toCustomerRow(id, customerType, fields, null, now)),
        put(state, 'pattern_versions', {
          id: patternVersionId,
          customer_id: id,
          effective_from: effectiveFrom,
          ...quantitiesRow(cmd.initialPattern.quantities),
          quantity_mode:
            cmd.initialPattern.quantityMode === undefined
              ? 'fixed'
              : quantityMode(cmd.initialPattern.quantityMode),
          created_seq: ctx.seq,
          created_at: now,
        }),
      ];
      let priceVersionId: number | undefined;
      if (cmd.initialPrice) {
        priceVersionId = pickId(
          cmd.priceVersionId,
          state.customer_price_versions,
          nextId(state, 'customer_price_versions'),
        );
        mutations.push(
          put(state, 'customer_price_versions', {
            id: priceVersionId,
            customer_id: id,
            effective_from: effectiveFrom,
            ...customerPriceFields(state, cmd.initialPrice),
            created_seq: ctx.seq,
            created_at: now,
          }),
        );
      }
      return {
        resolved: {
          ...cmd,
          id,
          patternVersionId,
          ...(priceVersionId !== undefined && { priceVersionId }),
        },
        mutations,
      };
    }

    case 'customer.update': {
      const c = getCustomer(state, cmd.id, { allowArchived: true });
      const f = customerFields(cmd.changes ?? {}, fieldsOf(c));
      return {
        resolved: cmd,
        mutations: [
          put(state, 'customers', toCustomerRow(c.id, c.type, f, c.archived_at, c.created_at)),
        ],
      };
    }

    case 'customer.archive': {
      const c = getCustomer(state, cmd.id, { allowArchived: true });
      if (c.archived_at) {
        throw new CommandError('CONFLICT', `'${c.name}'은(는) 이미 보관되어 있어요.`);
      }
      return { resolved: cmd, mutations: [put(state, 'customers', { ...c, archived_at: now })] };
    }

    case 'customer.restore': {
      const c = getCustomer(state, cmd.id, { allowArchived: true });
      if (!c.archived_at) {
        throw new CommandError('CONFLICT', `'${c.name}'은(는) 이미 사용 중인 고객이에요.`);
      }
      return { resolved: cmd, mutations: [put(state, 'customers', { ...c, archived_at: null })] };
    }

    case 'pattern.addVersion': {
      const c = getCustomer(state, cmd.customerId);
      const id = pickId(cmd.id, state.pattern_versions, nextId(state, 'pattern_versions'));
      const effectiveFrom = ymd(cmd.effectiveFrom, '바뀌는');
      // 방식을 말하지 않으면 그날 쓰던 방식을 그대로 잇는다(요일만 바꿨는데 방식이 바뀌면 안 된다)
      const mode =
        cmd.quantityMode === undefined
          ? quantityModeAt(state, c.id, effectiveFrom)
          : quantityMode(cmd.quantityMode);
      return {
        resolved: { ...cmd, id, quantityMode: mode },
        mutations: [
          put(state, 'pattern_versions', {
            id,
            customer_id: c.id,
            effective_from: effectiveFrom,
            ...quantitiesRow(cmd.quantities),
            quantity_mode: mode,
            created_seq: ctx.seq,
            created_at: now,
          }),
        ],
      };
    }

    case 'pattern.correctVersion': {
      const v = state.pattern_versions.find((r) => r.id === cmd.versionId);
      if (!v) throw new CommandError('NOT_FOUND', '고칠 배달 요일 기록을 찾지 못했어요.');
      getCustomer(state, v.customer_id);
      if (
        cmd.effectiveFrom === undefined &&
        cmd.quantities === undefined &&
        cmd.quantityMode === undefined
      ) {
        throw new CommandError('INVALID_INPUT', '고칠 내용을 넣어 주세요.');
      }
      return {
        resolved: cmd,
        mutations: [
          put(state, 'pattern_versions', {
            ...v,
            effective_from:
              cmd.effectiveFrom === undefined ? v.effective_from : ymd(cmd.effectiveFrom, '바뀌는'),
            ...(cmd.quantities !== undefined && quantitiesRow(cmd.quantities)),
            ...(cmd.quantityMode !== undefined && {
              quantity_mode: quantityMode(cmd.quantityMode),
            }),
          }),
        ],
      };
    }

    case 'pattern.removeVersion': {
      const v = state.pattern_versions.find((r) => r.id === cmd.versionId);
      if (!v) throw new CommandError('NOT_FOUND', '지울 배달 요일 기록을 찾지 못했어요.');
      getCustomer(state, v.customer_id);
      if (state.pattern_versions.filter((r) => r.customer_id === v.customer_id).length <= 1) {
        throw new CommandError(
          'CONFLICT',
          "마지막 남은 배달 요일은 지울 수 없어요. 배달을 멈추려면 '언제부터 바뀌나요?'에서 배달 없음으로 바꿔 주세요.",
        );
      }
      return {
        resolved: cmd,
        mutations: [remove(state, 'pattern_versions', { id: v.id })].filter(
          (m): m is Mutation => m !== null,
        ),
      };
    }

    case 'price.addStoreVersion': {
      const id = pickId(cmd.id, state.store_price_versions, nextId(state, 'store_price_versions'));
      return {
        resolved: { ...cmd, id },
        mutations: [
          put(state, 'store_price_versions', {
            id,
            effective_from: ymd(cmd.effectiveFrom, '바뀌는'),
            unit_price: price(cmd.unitPrice),
            created_seq: ctx.seq,
            created_at: now,
          }),
        ],
      };
    }

    case 'price.addCustomerVersion': {
      const c = getCustomer(state, cmd.customerId);
      const fields = customerPriceFields(state, cmd);
      const id = pickId(
        cmd.id,
        state.customer_price_versions,
        nextId(state, 'customer_price_versions'),
      );
      return {
        resolved: { ...cmd, id },
        mutations: [
          put(state, 'customer_price_versions', {
            id,
            customer_id: c.id,
            effective_from: ymd(cmd.effectiveFrom, '바뀌는'),
            ...fields,
            created_seq: ctx.seq,
            created_at: now,
          }),
        ],
      };
    }

    case 'plan.create': {
      const id = pickId(cmd.id, state.price_plans, nextId(state, 'price_plans'));
      const versionId = pickId(
        cmd.versionId,
        state.price_plan_versions,
        nextId(state, 'price_plan_versions'),
      );
      const sortOrder =
        cmd.sortOrder === undefined
          ? state.price_plans.reduce((m, p) => Math.max(m, p.sort_order), 0) + 1
          : int(cmd.sortOrder, '순서');
      const composition = planComposition(cmd, NO_COMPOSITION);
      assertCompositionFree(state, composition);
      return {
        resolved: { ...cmd, id, versionId },
        mutations: [
          put(state, 'price_plans', {
            id,
            name: planName(state, cmd.name),
            sort_order: sortOrder,
            archived_at: null,
            created_at: now,
            ...composition,
          }),
          put(state, 'price_plan_versions', {
            id: versionId,
            plan_id: id,
            effective_from: ymd(cmd.effectiveFrom, '가격이 시작되는'),
            unit_price: price(cmd.unitPrice),
            created_seq: ctx.seq,
            created_at: now,
          }),
        ],
      };
    }

    case 'plan.update': {
      const p = getPlan(state, cmd.id);
      const ch = cmd.changes ?? {};
      const composition = planComposition(ch, p);
      if (!p.archived_at) assertCompositionFree(state, composition, p.id);
      return {
        resolved: cmd,
        mutations: [
          put(state, 'price_plans', {
            ...p,
            name: ch.name === undefined ? p.name : planName(state, ch.name, p.id),
            sort_order: ch.sortOrder === undefined ? p.sort_order : int(ch.sortOrder, '순서'),
            ...composition,
          }),
        ],
      };
    }

    case 'plan.addVersion': {
      const p = getPlan(state, cmd.planId);
      const id = pickId(cmd.id, state.price_plan_versions, nextId(state, 'price_plan_versions'));
      return {
        resolved: { ...cmd, id },
        mutations: [
          put(state, 'price_plan_versions', {
            id,
            plan_id: p.id,
            effective_from: ymd(cmd.effectiveFrom, '바뀌는'),
            unit_price: price(cmd.unitPrice),
            created_seq: ctx.seq,
            created_at: now,
          }),
        ],
      };
    }

    case 'plan.archive':
    case 'plan.restore': {
      const p = getPlan(state, cmd.id);
      const archive = cmd.type === 'plan.archive';
      if (archive === (p.archived_at !== null)) {
        throw new CommandError(
          'CONFLICT',
          archive
            ? `'${p.name}'은(는) 이미 쓰지 않는 기준 가격이에요.`
            : `'${p.name}'은(는) 이미 쓰고 있어요.`,
        );
      }
      if (!archive) {
        planName(state, p.name, p.id); // 같은 이름이 새로 생겼으면 되살리지 않는다
        assertCompositionFree(state, p, p.id); // 같은 구성도 마찬가지
      }
      return {
        resolved: cmd,
        mutations: [put(state, 'price_plans', { ...p, archived_at: archive ? now : null })],
      };
    }

    case 'storeDay.set': {
      const date = ymd(cmd.date, '가게 일정');
      const kind = oneOf(cmd.kind, ['closed', 'move'] as const, '가게 일정 종류');
      const others = state.store_days.filter((r) => r.date !== date);
      const otherExceptions = state.store_day_exceptions.filter((e) => e.date !== date);
      if (
        others.some((r) => r.move_to === date) ||
        otherExceptions.some((e) => e.move_to === date)
      ) {
        throw new CommandError(
          'CONFLICT',
          `${date}은(는) 다른 날 배달을 옮겨 오기로 한 날이에요. 그 일정을 먼저 바꿔 주세요.`,
        );
      }
      // 옮길 날짜 검사: 원래 날짜와 다르고, 앞뒤 14일 안, 다른 가게 일정이 없는 날
      const checkTarget = (target: unknown, who: string): string => {
        const to = ymd(target, '옮길');
        const gap = Math.abs(dates.toDayNumber(to) - dates.toDayNumber(date));
        if (gap === 0) {
          throw new CommandError(
            'INVALID_INPUT',
            `${who}옮길 날짜가 원래 날짜와 같아요. 다른 날을 골라 주세요.`,
          );
        }
        if (gap > MAX_MOVE_DAYS) {
          throw new CommandError(
            'INVALID_INPUT',
            `${who}배달은 원래 날짜 앞뒤 ${MAX_MOVE_DAYS}일 안으로만 옮길 수 있어요. 더 멀면 그날은 안 받고, 옮길 날에 '이날만 바꾸기'로 넣어 주세요.`,
            `${date} → ${to}`,
          );
        }
        if (others.some((r) => r.date === to)) {
          throw new CommandError(
            'CONFLICT',
            `${who}${to}에는 이미 가게 일정(쉬는 날 또는 옮기기)이 있어요. 다른 날을 고르거나 그 일정을 먼저 바꿔 주세요.`,
          );
        }
        return to;
      };
      let moveTo: string | null = null;
      if (kind === 'move') {
        moveTo = checkTarget(cmd.moveTo, '');
      } else if (cmd.moveTo !== undefined) {
        throw new CommandError('INVALID_INPUT', '쉬는 날에는 옮길 날짜를 넣지 않아요.');
      }

      // 집마다 다르게: 기본과 다른 집만 남긴다(기본과 같으면 저장하지 않음)
      const seen = new Set<number>();
      const exceptions: StoreDayExceptionRow[] = [];
      for (const e of cmd.exceptions ?? []) {
        const c = getCustomer(state, e.customerId, { allowArchived: true });
        if (seen.has(c.id)) {
          throw new CommandError('INVALID_INPUT', `${c.name}이(가) 두 번 들어 있어요.`);
        }
        seen.add(c.id);
        const action = oneOf(e.action, ['skip', 'move'] as const, '받는 방법');
        if (action === 'skip') {
          if (kind !== 'closed')
            exceptions.push({ date, customer_id: c.id, action, move_to: null });
        } else {
          const to = checkTarget(e.moveTo, `${c.name}: `);
          if (!(kind === 'move' && to === moveTo)) {
            exceptions.push({ date, customer_id: c.id, action, move_to: to });
          }
        }
      }
      const keep = new Set(exceptions.map((e) => e.customer_id));
      const removed = state.store_day_exceptions
        .filter((e) => e.date === date && !keep.has(e.customer_id))
        .map((e) => remove(state, 'store_day_exceptions', { date, customer_id: e.customer_id }))
        .filter((m): m is Mutation => m !== null);
      const sdMutation = put(state, 'store_days', {
        date,
        kind,
        move_to: moveTo,
        public_note: optionalText(cmd.publicNote, '영수증 문구', 100),
        internal_memo: optionalText(cmd.internalMemo, '메모'),
      });
      return {
        resolved: cmd,
        mutations: [
          ...removed,
          sdMutation,
          ...exceptions.map((e) => put(state, 'store_day_exceptions', e)),
        ],
      };
    }

    case 'storeDay.clear': {
      const date = ymd(cmd.date, '가게 일정');
      // 집마다 다른 예외를 먼저 지운다 (store_days를 참조하므로)
      const exc = state.store_day_exceptions
        .filter((e) => e.date === date)
        .map((e) => remove(state, 'store_day_exceptions', { date, customer_id: e.customer_id }))
        .filter((m): m is Mutation => m !== null);
      const m = remove(state, 'store_days', { date });
      if (!m) throw new CommandError('NOT_FOUND', '지울 가게 일정이 없어요.');
      return { resolved: cmd, mutations: [...exc, m] };
    }

    case 'dayOverride.set': {
      const c = getCustomer(state, cmd.customerId);
      if (cmd.quantity === undefined && cmd.unitPrice === undefined) {
        throw new CommandError('INVALID_INPUT', '그날 수량이나 단가 중 하나는 넣어 주세요.');
      }
      return {
        resolved: cmd,
        mutations: [
          put(state, 'day_overrides', {
            customer_id: c.id,
            date: ymd(cmd.date, '바꿀'),
            quantity:
              cmd.quantity === undefined
                ? null
                : int(cmd.quantity, '수량', { min: 0, max: MAX_QUANTITY }),
            unit_price: cmd.unitPrice === undefined ? null : price(cmd.unitPrice),
            public_note: optionalText(cmd.publicNote, '영수증 문구', 100),
            internal_memo: optionalText(cmd.internalMemo, '메모'),
          }),
        ],
      };
    }

    case 'dayOverride.clear': {
      const m = remove(state, 'day_overrides', {
        customer_id: cmd.customerId,
        date: ymd(cmd.date, '바꿀'),
      });
      if (!m) throw new CommandError('NOT_FOUND', '그날 따로 바꾼 내용이 없어요.');
      getCustomer(state, cmd.customerId);
      return { resolved: cmd, mutations: [m] };
    }

    case 'adjustment.add': {
      const c = getCustomer(state, cmd.customerId, { allowArchived: true });
      const kind = oneOf(cmd.kind, ['percent', 'amount'] as const, '조정 종류');
      const id = pickId(cmd.id, state.adjustments, nextId(state, 'adjustments'));
      return {
        resolved: { ...cmd, id },
        mutations: [
          put(state, 'adjustments', {
            id,
            customer_id: c.id,
            month: ym(cmd.month, '조정할'),
            kind,
            value: adjustmentValue(kind, cmd.value),
            public_label: requiredText(cmd.publicLabel, '영수증에 보일 문구', 100),
            internal_memo: optionalText(cmd.internalMemo, '메모'),
            sort_order: cmd.sortOrder === undefined ? 0 : int(cmd.sortOrder, '순서'),
            created_at: now,
          }),
        ],
      };
    }

    case 'adjustment.update': {
      const a = state.adjustments.find((r) => r.id === cmd.id);
      if (!a) throw new CommandError('NOT_FOUND', '고칠 추가금·할인을 찾지 못했어요.');
      const ch = cmd.changes ?? {};
      const kind =
        ch.kind === undefined
          ? a.kind
          : oneOf(ch.kind, ['percent', 'amount'] as const, '조정 종류');
      return {
        resolved: cmd,
        mutations: [
          put(state, 'adjustments', {
            ...a,
            kind,
            value: adjustmentValue(kind, ch.value === undefined ? a.value : ch.value),
            public_label:
              ch.publicLabel === undefined
                ? a.public_label
                : requiredText(ch.publicLabel, '영수증에 보일 문구', 100),
            internal_memo:
              ch.internalMemo === undefined
                ? a.internal_memo
                : optionalText(ch.internalMemo, '메모'),
            sort_order: ch.sortOrder === undefined ? a.sort_order : int(ch.sortOrder, '순서'),
          }),
        ],
      };
    }

    case 'adjustment.remove': {
      const m = remove(state, 'adjustments', { id: cmd.id });
      if (!m) throw new CommandError('NOT_FOUND', '지울 추가금·할인을 찾지 못했어요.');
      return { resolved: cmd, mutations: [m] };
    }

    case 'invoice.issue': {
      const c = getCustomer(state, cmd.customerId, { allowArchived: true });
      const month = ym(cmd.month, '발행할');
      if (activeInvoice(state, c.id, month)) {
        throw new CommandError(
          'CONFLICT',
          `${c.name} ${month} 청구서는 이미 발행했어요. 고치려면 '다시 발행'을 눌러 주세요.`,
        );
      }
      const id = pickId(cmd.id, state.invoices, nextId(state, 'invoices'));
      return {
        resolved: { ...cmd, id },
        mutations: [put(state, 'invoices', buildInvoiceRow(state, c, month, id, ctx))],
      };
    }

    case 'invoice.reissue': {
      const c = getCustomer(state, cmd.customerId, { allowArchived: true });
      const month = ym(cmd.month, '다시 발행할');
      const reason = requiredText(cmd.reason, '다시 발행하는 이유', 200);
      const current = activeInvoice(state, c.id, month);
      if (!current) {
        throw new CommandError(
          'NOT_FOUND',
          `${c.name} ${month} 청구서가 아직 발행되지 않았어요. 먼저 발행해 주세요.`,
        );
      }
      const voided: InvoiceRow = {
        ...current,
        status: 'void',
        voided_at: now,
        void_reason: reason,
      };
      const m1 = put(state, 'invoices', voided);
      // 새 버전은 이전 버전을 무효로 한 상태에서 계산한다(이전 잔액에 자기 자신이 들어가지 않도록)
      const afterVoid: DbState = {
        ...state,
        invoices: state.invoices.map((r) => (r.id === current.id ? voided : r)),
      };
      const id = pickId(cmd.id, state.invoices, nextId(state, 'invoices'));
      return {
        resolved: { ...cmd, id },
        mutations: [m1, put(afterVoid, 'invoices', buildInvoiceRow(afterVoid, c, month, id, ctx))],
      };
    }

    case 'invoice.void': {
      const inv = state.invoices.find((r) => r.id === cmd.invoiceId);
      if (!inv) throw new CommandError('NOT_FOUND', '청구서를 찾지 못했어요.');
      if (inv.status !== 'issued') {
        throw new CommandError('CONFLICT', '이미 무효로 한 청구서예요.');
      }
      return {
        resolved: cmd,
        mutations: [
          put(state, 'invoices', {
            ...inv,
            status: 'void',
            voided_at: now,
            void_reason: requiredText(cmd.reason, '무효로 하는 이유', 200),
          }),
        ],
      };
    }

    case 'payment.add': {
      const c = getCustomer(state, cmd.customerId, { allowArchived: true });
      const id = pickId(cmd.id, state.payments, nextId(state, 'payments'));
      return {
        resolved: { ...cmd, id },
        mutations: [
          put(state, 'payments', {
            id,
            customer_id: c.id,
            paid_on: ymd(cmd.paidOn, '받은'),
            amount: int(cmd.amount, '받은 금액', {
              min: -MAX_AMOUNT,
              max: MAX_AMOUNT,
              nonZero: true,
            }),
            method: optionalText(cmd.method, '받은 방법', 30),
            memo: optionalText(cmd.memo, '메모'),
            created_at: now,
          }),
        ],
      };
    }

    case 'payment.update': {
      const p = state.payments.find((r) => r.id === cmd.id);
      if (!p) throw new CommandError('NOT_FOUND', '고칠 입금 기록을 찾지 못했어요.');
      const ch = cmd.changes ?? {};
      return {
        resolved: cmd,
        mutations: [
          put(state, 'payments', {
            ...p,
            paid_on: ch.paidOn === undefined ? p.paid_on : ymd(ch.paidOn, '받은'),
            amount:
              ch.amount === undefined
                ? p.amount
                : int(ch.amount, '받은 금액', { min: -MAX_AMOUNT, max: MAX_AMOUNT, nonZero: true }),
            method: ch.method === undefined ? p.method : optionalText(ch.method, '받은 방법', 30),
            memo: ch.memo === undefined ? p.memo : optionalText(ch.memo, '메모'),
          }),
        ],
      };
    }

    case 'payment.remove': {
      const m = remove(state, 'payments', { id: cmd.id });
      if (!m) throw new CommandError('NOT_FOUND', '지울 입금 기록을 찾지 못했어요.');
      return { resolved: cmd, mutations: [m] };
    }

    case 'holiday.set': {
      return {
        resolved: cmd,
        mutations: [
          put(state, 'holidays', {
            date: ymd(cmd.date, '공휴일'),
            name: requiredText(cmd.name, '공휴일 이름', 50),
            source: 'manual',
          }),
        ],
      };
    }

    case 'holiday.clear': {
      const m = remove(state, 'holidays', { date: ymd(cmd.date, '공휴일') });
      if (!m) throw new CommandError('NOT_FOUND', '지울 공휴일이 없어요.');
      return { resolved: cmd, mutations: [m] };
    }

    case 'settings.update': {
      const key = oneOf(
        cmd.key,
        [
          'store_name',
          'store_phone',
          'store_account',
          'store_biz_no',
          'same_day_cutoff',
          'rounding_unit',
          'auto_lock',
          'backup_dir',
          'dismissed_holidays',
          'side_price',
        ] as const,
        '설정 항목',
      );
      const value = settingValue(key, cmd.value);
      if (findRow(state, 'settings', { key })?.value === value) {
        return { resolved: cmd, mutations: [] };
      }
      return { resolved: { ...cmd, value }, mutations: [put(state, 'settings', { key, value })] };
    }
  }
  const unknownType: never = cmd;
  throw new CommandError('INVALID_INPUT', '알 수 없는 작업이에요.', JSON.stringify(unknownType));
}

function adjustmentValue(kind: 'percent' | 'amount', value: unknown): number {
  return kind === 'percent'
    ? int(value, '비율', { min: -10_000, max: 10_000, nonZero: true })
    : int(value, '금액', { min: -MAX_AMOUNT, max: MAX_AMOUNT, nonZero: true });
}
