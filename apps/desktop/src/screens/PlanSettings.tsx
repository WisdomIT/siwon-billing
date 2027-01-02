/**
 * 설정 > 기준 가격: 가정 기준 가격 표 · 그 밖의 기준 가격 · 가격 제안 기준 ·
 * 가격 변경(시작일·미리보기) · 이름·구성 변경 · 사용 중지 · 새 기준 가격
 */
import {
  compositionName,
  customerRules,
  getSetting,
  type PlanComposition,
  type PlanKind,
  type PricePlanRow,
} from '@siwon/commands';
import { resolveVersion } from '@siwon/engine';
import { Plus, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { ChangeSummary } from '../components/ui/change-summary';
import { DataTable, TableScroll, Td, Th } from '../components/ui/data-table';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, won } from '../lib/format';
import {
  similarPlans,
  suggestPlanPrice,
  type PlanSuggestion,
  type PricedPlan,
} from '../lib/planSuggest';
import { activePlans, isComposed, planPriceOn, priceOn } from '../lib/prices';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';
import { PriceRaise } from './PriceRaise';

const SELECT_CLASS =
  'h-11 cursor-pointer rounded-lg border border-solid border-zinc-200 bg-white px-3 text-[15px] font-medium text-zinc-950';

/** 오늘 그 기준 가격을 쓰는 고객 수 */
function useUsage() {
  const state = useData();
  const today = localClock().today;
  return (planId: number) =>
    state.customers.filter((c) => {
      if (c.archived_at) return false;
      const v = resolveVersion(customerRules(state, c.id).priceVersions, today);
      return v?.mode === 'plan' && v.planId === planId;
    }).length;
}

export function PlanSettings() {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const usage = useUsage();
  const [editing, setEditing] = useState<{
    plan: PricePlanRow;
    mode: 'menu' | 'price' | 'name';
  } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [raising, setRaising] = useState(false);
  const [creating, setCreating] = useState(false);

  const plans = activePlans(state);
  const archived = state.price_plans.filter((p) => p.archived_at);
  const upcoming = (planId: number) =>
    state.price_plan_versions
      .filter((v) => v.plan_id === planId && v.effective_from > today)
      .sort((a, b) => a.effective_from.localeCompare(b.effective_from));

  const archive = (p: PricePlanRow) =>
    apply([{ type: 'plan.archive', id: p.id }], `기준 가격 '${p.name}' 사용 중지`, {
      confirm: true,
      title: `'${p.name}'의 사용을 중지할까요? 새 고객에게 선택할 수 없게 되고, 이미 선택한 고객(${usage(p.id)}곳)은 그대로 이 가격이에요.`,
    });

  // 가정: 국·반찬·주 횟수가 모두 있는 가정용 기준 가격 (국 → 반찬 → 주 횟수 순)
  const household = plans
    .filter((p) => p.kind === 'household')
    .filter(isComposed)
    .sort(
      (a, b) =>
        a.soup_count - b.soup_count || a.side_count - b.side_count || a.per_week - b.per_week,
    );
  const others = plans.filter((p) => !household.some((g) => g.id === p.id));
  const storeBase = state.store_price_versions.length ? priceOn(state, today) : null;

  const nameCell = (p: PricePlanRow, withKind: boolean) => (
    <Td>
      <span className="font-semibold">{p.name}</span>
      {withKind && kindText(p.kind) && (
        <span className="text-sm text-zinc-600"> {kindText(p.kind)}</span>
      )}
      {upcoming(p.id).map((v) => (
        <div key={v.id} className="text-[13px] text-zinc-600">
          {dayLabel(v.effective_from)}부터 {won(v.unit_price)} 예정
        </div>
      ))}
    </Td>
  );
  const tailCells = (p: PricePlanRow) => {
    const price = planPriceOn(state, p.id, today);
    const n = usage(p.id);
    return (
      <>
        <Td className="text-right font-semibold whitespace-nowrap">
          {price === null ? '—' : won(price)}
        </Td>
        <Td className="text-right whitespace-nowrap">{n > 0 ? `${n}곳` : ''}</Td>
        <Td className="text-right">
          <Button
            size="sm"
            aria-label={`${p.name} 변경`}
            onClick={() => setEditing({ plan: p, mode: 'menu' })}
          >
            변경
          </Button>
        </Td>
      </>
    );
  };

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <Card className="flex min-h-0 flex-col overflow-hidden">
        <CardHeader
          title={`가정 ${household.length}개`}
          meta={<span className="text-sm text-zinc-600">1회·1인분 가격</span>}
          action={
            <>
              <Button
                size="sm"
                disabled={plans.length === 0 && !storeBase}
                onClick={() => setRaising(true)}
              >
                <TrendingUp size={16} aria-hidden /> 가격 한꺼번에 올리기
              </Button>
              <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
                <Plus size={16} aria-hidden /> 새 기준 가격
              </Button>
            </>
          }
        />
        {household.length === 0 ? (
          <p className="m-0 px-4 py-8 text-center text-zinc-600">가정 기준 가격이 없어요.</p>
        ) : (
          <TableScroll className="max-h-[52vh] min-h-0">
            <DataTable className="min-w-[720px]">
              <thead>
                <tr>
                  <Th>이름</Th>
                  <Th className="text-right">국</Th>
                  <Th className="text-right">반찬</Th>
                  <Th className="text-right">주 횟수</Th>
                  <Th className="text-right">가격</Th>
                  <Th className="text-right">적용 고객</Th>
                  <Th className="text-right">변경</Th>
                </tr>
              </thead>
              <tbody>
                {household.map((p) => (
                  <tr key={p.id}>
                    {nameCell(p, false)}
                    <Td className="text-right whitespace-nowrap">{p.soup_count}개</Td>
                    <Td className="text-right whitespace-nowrap">{p.side_count}개</Td>
                    <Td className="text-right whitespace-nowrap">{p.per_week}회</Td>
                    {tailCells(p)}
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </TableScroll>
        )}
      </Card>

      <div className="flex flex-wrap items-start gap-5">
        <Card className="min-w-0 flex-[1.4_1_420px] overflow-hidden">
          <CardHeader title={`그 밖의 기준 가격 ${others.length}개`} />
          {others.length === 0 ? (
            <p className="m-0 px-4 py-8 text-center text-zinc-600">
              회사용이나 구성이 없는 기준 가격이 없어요.
            </p>
          ) : (
            <TableScroll className="max-h-72">
              <DataTable className="min-w-[420px]">
                <thead>
                  <tr>
                    <Th>이름</Th>
                    <Th className="text-right">가격</Th>
                    <Th className="text-right">적용 고객</Th>
                    <Th className="text-right">변경</Th>
                  </tr>
                </thead>
                <tbody>
                  {others.map((p) => (
                    <tr key={p.id}>
                      {nameCell(p, true)}
                      {tailCells(p)}
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </TableScroll>
          )}
          {storeBase !== null && (
            <p className="m-0 border-t border-zinc-200 px-4 py-2.5 text-sm text-zinc-600">
              기준 가격을 선택하지 않은 고객은 가게 기본 단가 {won(storeBase)}가 적용돼요.
            </p>
          )}
        </Card>
        <Card className="min-w-0 flex-[1_1_300px]">
          <CardHeader title="가격 제안 기준" />
          <SidePriceSetting />
        </Card>
      </div>

      {archived.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader
            title={`사용 중지한 기준 가격 ${archived.length}개`}
            action={
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={showArchived}
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived ? '접기' : '보기'}
              </Button>
            }
            className={showArchived ? '' : 'border-b-0'}
          />
          {showArchived && (
            <ul className="m-0 max-h-64 list-none overflow-y-auto p-0">
              {archived.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-3 border-t border-zinc-200 px-4 py-2 first:border-t-0"
                >
                  <span>{p.name}</span>
                  <Button
                    size="sm"
                    onClick={() =>
                      void apply(
                        [{ type: 'plan.restore', id: p.id }],
                        `기준 가격 '${p.name}' 다시 사용`,
                      )
                    }
                  >
                    다시 사용
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {raising && <PriceRaise onClose={() => setRaising(false)} />}
      {creating && <PlanCreateDialog onClose={() => setCreating(false)} />}
      {editing?.mode === 'menu' && (
        <Modal
          title={editing.plan.name}
          subtitle="기준 가격 변경"
          onClose={() => setEditing(null)}
          actions={<Button onClick={() => setEditing(null)}>닫기</Button>}
        >
          <dl className="m-0 overflow-hidden rounded-lg border border-zinc-200">
            <Kv
              k="지금 1회 가격"
              v={(() => {
                const price = planPriceOn(state, editing.plan.id, today);
                return price === null ? '—' : won(price);
              })()}
            />
            <Kv k="적용 고객" v={`${usage(editing.plan.id)}곳`} />
            {upcoming(editing.plan.id).map((v) => (
              <Kv
                key={v.id}
                k={`${dayLabel(v.effective_from)}부터`}
                v={`${won(v.unit_price)} 예정`}
              />
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              data-autofocus
              onClick={() => setEditing({ plan: editing.plan, mode: 'price' })}
            >
              가격 변경
            </Button>
            <Button onClick={() => setEditing({ plan: editing.plan, mode: 'name' })}>
              이름·구성 변경
            </Button>
            <Button
              onClick={() => {
                const p = editing.plan;
                setEditing(null);
                void archive(p);
              }}
            >
              사용 중지
            </Button>
          </div>
        </Modal>
      )}
      {editing?.mode === 'price' && (
        <PlanPriceDialog plan={editing.plan} onClose={() => setEditing(null)} />
      )}
      {editing?.mode === 'name' && (
        <PlanNameDialog plan={editing.plan} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-t border-zinc-200 px-4 py-2.5 text-[15px] first:border-t-0">
      <dt className="text-zinc-600">{k}</dt>
      <dd className="m-0 text-right font-medium">{v}</dd>
    </div>
  );
}

/** 새 기준 가격: 구성 → 이름(자동) → 가격(제안) */
function PlanCreateDialog({ onClose }: { onClose: () => void }) {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const [form, setForm] = useState<CompositionForm>(EMPTY_FORM);
  /** 이름을 직접 수정하기 전에는 구성에서 만든 이름을 쓴다 */
  const [typedName, setTypedName] = useState<string | null>(null);
  const [newPrice, setNewPrice] = useState('');

  const plans = activePlans(state);
  const composition = formComposition(form);
  const newName = typedName ?? compositionName(composition);
  // 가격 제안: 같은 국·주 횟수에서 반찬 수만 다른 기준 가격 ± 반찬 1개 값 (오늘 가격 기준)
  const priced: PricedPlan[] = plans.filter(isComposed).flatMap((p) => {
    const unitPrice = planPriceOn(state, p.id, today);
    return unitPrice === null
      ? []
      : [
          {
            name: p.name,
            kind: p.kind,
            soupCount: p.soup_count,
            sideCount: p.side_count,
            perWeek: p.per_week,
            unitPrice,
          },
        ];
  });
  const suggestion = suggestPlanPrice(priced, composition, Number(getSetting(state, 'side_price')));
  const similar = suggestion ? [] : similarPlans(priced, composition);
  const exists = plans.some(
    (p) =>
      isComposed(p) &&
      p.kind === composition.kind &&
      p.soup_count === composition.soupCount &&
      p.side_count === composition.sideCount &&
      p.per_week === composition.perWeek,
  );
  const create = async () => {
    const ok = await apply(
      [
        // 새 기준 가격은 '예전부터' 그 가격 (고객에게 선택할 때 시작일과 상관없이 쓸 수 있게)
        {
          type: 'plan.create',
          name: newName,
          unitPrice: Number(newPrice),
          effectiveFrom: '2000-01-01',
          ...composition,
        },
      ],
      `기준 가격 '${newName.trim()}' ${won(Number(newPrice))} 추가`,
    );
    if (ok) onClose();
  };

  return (
    <Modal
      title="새 기준 가격"
      onClose={onClose}
      actions={
        <>
          <Button
            variant="primary"
            disabled={!newName.trim() || !newPrice.trim()}
            onClick={() => void create()}
          >
            추가
          </Button>
          <Button onClick={onClose}>취소</Button>
        </>
      }
    >
      <Field
        label="구성"
        hint="국·반찬·주 횟수는 비워 둘 수 있어요. 비워 두면 이름과 가격만 있는 기준 가격이 돼요."
        group
      >
        <div className="flex flex-wrap gap-3">
          <CompositionFields form={form} onChange={setForm} idPrefix="new-plan" />
        </div>
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field label="이름" className="min-w-52 flex-1">
          <Input
            value={newName}
            placeholder="예: 특별 구성"
            onChange={(e) => setTypedName(e.target.value)}
          />
        </Field>
        <Field label="1회 가격 (원)" className="w-40">
          <Input
            inputMode="numeric"
            className="text-right"
            value={newPrice}
            placeholder={suggestion ? String(suggestion.price) : ''}
            onChange={(e) => setNewPrice(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
          />
        </Field>
      </div>
      {suggestion && newPrice.trim() === '' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-100 px-4 py-3 text-[15px]">
          <span>
            제안 가격 <strong>{won(suggestion.price)}</strong>
            <span className="block text-sm text-zinc-600">{suggestionReason(suggestion)}</span>
          </span>
          <Button size="sm" onClick={() => setNewPrice(String(suggestion.price))}>
            이 가격 적용
          </Button>
        </div>
      )}
      {!suggestion && !exists && similar.length > 0 && (
        <p className="m-0 text-sm text-zinc-600">
          이 구성은 제안할 가격이 없어요. 참고:{' '}
          {similar.map((p) => `${p.name} ${won(p.unitPrice)}`).join(', ')}
        </p>
      )}
      {exists && (
        <p className="m-0 text-sm text-zinc-600">
          같은 구성의 기준 가격이 이미 있어요. 표에서 그 기준 가격의 [변경]을 눌러 주세요.
        </p>
      )}
    </Modal>
  );
}

function PlanPriceDialog({ plan, onClose }: { plan: PricePlanRow; onClose: () => void }) {
  const state = useData();
  const { apply } = useApply();
  const usage = useUsage();
  const [price, setPrice] = useState('');
  const [from, setFrom] = useState(() => defaultStartDate(state));
  const current = planPriceOn(state, plan.id, from);
  const submit = async () => {
    const ok = await apply(
      [{ type: 'plan.addVersion', planId: plan.id, effectiveFrom: from, unitPrice: Number(price) }],
      `'${plan.name}' ${dayLabel(from, false)}부터 ${won(Number(price))}`,
      { confirm: true },
    );
    if (ok) onClose();
  };
  return (
    <Modal
      title="가격 변경"
      subtitle={`${plan.name} · 적용 고객 ${usage(plan.id)}곳`}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" disabled={!price.trim()} onClick={() => void submit()}>
            미리보기
          </Button>
          <Button onClick={onClose}>취소</Button>
        </>
      }
    >
      <Field label="새 1회 가격 (원)" className="w-44">
        <Input
          inputMode="numeric"
          className="text-right"
          data-autofocus
          value={price}
          onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
        />
      </Field>
      <StartDatePicker value={from} onChange={setFrom} />
      {price.trim() !== '' && (
        <ChangeSummary
          label={`${dayLabel(from, false)}부터 1회 가격`}
          from={current === null ? '—' : won(current)}
          to={won(Number(price))}
        />
      )}
    </Modal>
  );
}

function PlanNameDialog({ plan, onClose }: { plan: PricePlanRow; onClose: () => void }) {
  const { apply } = useApply();
  const [name, setName] = useState(plan.name);
  const [form, setForm] = useState<CompositionForm>({
    kind: plan.kind ?? '',
    soup: plan.soup_count === null ? '' : String(plan.soup_count),
    side: plan.side_count === null ? '' : String(plan.side_count),
    week: plan.per_week === null ? '' : String(plan.per_week),
  });
  const composition = formComposition(form);
  const same =
    name === plan.name &&
    composition.kind === plan.kind &&
    composition.soupCount === plan.soup_count &&
    composition.sideCount === plan.side_count &&
    composition.perWeek === plan.per_week;
  // 이름이 예전 구성에서 만든 이름 그대로면 구성을 바꿀 때 이름도 따라 바꾼다
  const wasAuto =
    plan.name ===
    compositionName({
      soupCount: plan.soup_count,
      sideCount: plan.side_count,
      perWeek: plan.per_week,
    });
  const changeForm = (f: CompositionForm) => {
    setForm(f);
    const auto = compositionName(formComposition(f));
    if (wasAuto && auto) setName(auto);
  };
  const submit = async () => {
    const ok = await apply(
      [{ type: 'plan.update', id: plan.id, changes: { name, ...composition } }],
      name.trim() === plan.name
        ? `기준 가격 '${plan.name}' 구성 변경`
        : `기준 가격 '${plan.name}' → '${name.trim()}'`,
    );
    if (ok) onClose();
  };
  return (
    <Modal
      title="이름·구성 변경"
      subtitle={plan.name}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" disabled={!name.trim() || same} onClick={() => void submit()}>
            저장
          </Button>
          <Button onClick={onClose}>취소</Button>
        </>
      }
    >
      <Field
        label="구성"
        hint="구성은 분류예요. 바꿔도 가격과 이미 선택한 고객의 청구 금액은 달라지지 않아요."
        group
      >
        <div className="flex flex-wrap gap-3">
          <CompositionFields form={form} onChange={changeForm} idPrefix="edit-plan" />
        </div>
      </Field>
      <Field label="이름">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
    </Modal>
  );
}

/** "국1 반찬5 · 주3회(22,000원)에 반찬 1개(4,000원)를 더한 가격" */
function suggestionReason(s: PlanSuggestion): string {
  const n = Math.abs(s.sideDiff);
  const each = n === 1 ? won(s.sidePrice) : `${won(s.sidePrice)}씩`;
  return `${s.base.name}(${won(s.base.unitPrice)})${s.sideDiff > 0 ? '에' : '에서'} 반찬 ${n}개(${each})를 ${s.sideDiff > 0 ? '더한' : '뺀'} 가격`;
}

/** 반찬 1개 추가 가격: 가격표에서 읽을 수 없을 때만 쓰인다 */
function SidePriceSetting() {
  const state = useData();
  const { apply } = useApply();
  const saved = getSetting(state, 'side_price');
  const [value, setValue] = useState(saved);
  return (
    <div className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="반찬 1개 가격 (원)" className="w-40">
          <Input
            inputMode="numeric"
            className="text-right"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
          />
        </Field>
        <Button
          disabled={value.trim() === '' || value === saved}
          onClick={() =>
            void apply(
              [{ type: 'settings.update', key: 'side_price', value }],
              `반찬 1개 가격 ${won(Number(value))}`,
            )
          }
        >
          저장
        </Button>
      </div>
      <span className="text-sm text-zinc-600">
        새 기준 가격의 제안 가격에 쓰는 값이에요. 반찬 수만 다른 기준 가격이 있으면 그 차이를 먼저
        써요.
      </span>
    </div>
  );
}

interface CompositionForm {
  kind: PlanKind | '';
  soup: string;
  side: string;
  week: string;
}

const EMPTY_FORM: CompositionForm = { kind: 'household', soup: '', side: '', week: '' };

function formComposition(f: CompositionForm): PlanComposition {
  const n = (v: string) => (v.trim() === '' ? null : Number(v));
  return {
    kind: f.kind === '' ? null : f.kind,
    soupCount: n(f.soup),
    sideCount: n(f.side),
    perWeek: n(f.week),
  };
}

function kindText(kind: PlanKind | null): string {
  return kind === 'household' ? '가정' : kind === 'company' ? '회사' : '';
}

function CompositionFields({
  form,
  onChange,
  idPrefix,
}: {
  form: CompositionForm;
  onChange: (f: CompositionForm) => void;
  idPrefix: string;
}) {
  const count = (key: 'soup' | 'side' | 'week', label: string) => (
    <Field label={label} className="w-20">
      <Input
        id={`${idPrefix}-${key}`}
        inputMode="numeric"
        className="text-right"
        value={form[key]}
        placeholder="—"
        onChange={(e) =>
          onChange({ ...form, [key]: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) })
        }
      />
    </Field>
  );
  return (
    <>
      <Field label="구분">
        <select
          className={SELECT_CLASS}
          value={form.kind}
          onChange={(e) => onChange({ ...form, kind: e.target.value as PlanKind | '' })}
        >
          <option value="household">가정</option>
          <option value="company">회사</option>
          <option value="">구분 없음</option>
        </select>
      </Field>
      {count('soup', '국')}
      {count('side', '반찬')}
      {count('week', '주 횟수')}
    </>
  );
}
