/**
 * 설정 > 기준 가격: 가정 가격표(줄 = 국·반찬, 칸 = 주 횟수) · 그 밖의 기준 가격 목록 ·
 * 가격 바꾸기(시작일·미리보기) · 이름·구성 바꾸기 · 쓰지 않기 · 새로 만들기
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
import { Pencil, Plus, TrendingUp } from 'lucide-react';
import { useState } from 'react';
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

export function PlanSettings() {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const [form, setForm] = useState<CompositionForm>(EMPTY_FORM);
  /** 이름을 직접 고치기 전에는 구성에서 만든 이름을 쓴다 */
  const [typedName, setTypedName] = useState<string | null>(null);
  const [newPrice, setNewPrice] = useState('');
  const [editing, setEditing] = useState<{
    plan: PricePlanRow;
    mode: 'menu' | 'price' | 'name';
  } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [raising, setRaising] = useState(false);

  const plans = activePlans(state);
  const archived = state.price_plans.filter((p) => p.archived_at);
  const usage = (planId: number) =>
    state.customers.filter((c) => {
      if (c.archived_at) return false;
      const v = resolveVersion(customerRules(state, c.id).priceVersions, today);
      return v?.mode === 'plan' && v.planId === planId;
    }).length;
  const upcoming = (planId: number) =>
    state.price_plan_versions
      .filter((v) => v.plan_id === planId && v.effective_from > today)
      .sort((a, b) => a.effective_from.localeCompare(b.effective_from));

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
  const fallbackSidePrice = Number(getSetting(state, 'side_price'));
  const suggestion = suggestPlanPrice(priced, composition, fallbackSidePrice);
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
        // 새 기준 가격은 '예전부터' 그 가격 (고객에게 고를 때 시작일과 상관없이 쓸 수 있게)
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
    if (ok) {
      setForm(EMPTY_FORM);
      setTypedName(null);
      setNewPrice('');
    }
  };
  const archive = (p: PricePlanRow) =>
    apply([{ type: 'plan.archive', id: p.id }], `기준 가격 '${p.name}' 쓰지 않기`, {
      confirm: true,
      title: `'${p.name}'을(를) 더 쓰지 않을까요? 새 고객에게 선택할 수 없게 되고, 이미 선택한 고객(${usage(p.id)}곳)은 그대로 이 가격이에요.`,
    });

  // 가정 가격표: 국·반찬·주 횟수가 모두 있는 가정용 기준 가격
  const grid = plans.filter((p) => p.kind === 'household').filter(isComposed);
  const others = plans.filter((p) => !grid.some((g) => g.id === p.id));
  const weeks = [...new Set(grid.map((p) => p.per_week))].sort((a, b) => a - b);
  const dishes = [
    ...new Map(grid.map((p) => [`${p.soup_count}/${p.side_count}`, p])).values(),
  ].sort((a, b) => a.soup_count - b.soup_count || a.side_count - b.side_count);

  const storeBase = state.store_price_versions.length ? priceOn(state, today) : null;

  return (
    <>
      <h3>기준 가격 (1회·1인분 가격)</h3>
      <div className="row-actions start">
        <button disabled={plans.length === 0 && !storeBase} onClick={() => setRaising(true)}>
          <TrendingUp size={18} aria-hidden /> 가격 한꺼번에 올리기
        </button>
      </div>
      <p className="muted">
        고객마다 이 중 하나를 선택해요. 가격을 바꾸면 그 기준 가격을 선택한 고객 모두에게 시작일부터
        적용돼요.
      </p>
      {grid.length > 0 && (
        <>
          <h4>가정 가격표</h4>
          <div className="plan-grid-scroll">
            <table className="list-table plan-grid">
              <thead>
                <tr>
                  <th>구성</th>
                  {weeks.map((w) => (
                    <th key={w} className="num">
                      주 {w}회
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dishes.map((d) => (
                  <tr key={`${d.soup_count}/${d.side_count}`}>
                    <th scope="row">
                      국 {d.soup_count} · 반찬 {d.side_count}
                    </th>
                    {weeks.map((w) => {
                      const p = grid.find(
                        (x) =>
                          x.soup_count === d.soup_count &&
                          x.side_count === d.side_count &&
                          x.per_week === w,
                      );
                      if (!p)
                        return (
                          <td key={w} className="num">
                            <button
                              className="link small"
                              aria-label={`국 ${d.soup_count} 반찬 ${d.side_count} 주 ${w}회 가격 추가`}
                              onClick={() => {
                                setForm({
                                  kind: 'household',
                                  soup: String(d.soup_count),
                                  side: String(d.side_count),
                                  week: String(w),
                                });
                                setTypedName(null);
                              }}
                            >
                              추가
                            </button>
                          </td>
                        );
                      const price = planPriceOn(state, p.id, today);
                      const n = usage(p.id);
                      return (
                        <td key={w} className="num">
                          <button
                            className="grid-cell"
                            aria-label={`${p.name} ${price === null ? '' : won(price)}`}
                            onClick={() => setEditing({ plan: p, mode: 'menu' })}
                          >
                            <strong>{price === null ? '—' : won(price)}</strong>
                            <span className="muted small">
                              {[n > 0 ? `${n}곳` : '', upcoming(p.id).length > 0 ? '변경 예정' : '']
                                .filter(Boolean)
                                .join(' · ') || ' '}
                            </span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">가격을 누르면 가격·이름·구성을 바꿀 수 있어요.</p>
        </>
      )}
      {grid.length > 0 && <h4>그 밖의 기준 가격</h4>}
      <table className="list-table plans">
        <thead>
          <tr>
            <th>이름</th>
            <th className="num">지금 가격</th>
            <th className="num">선택한 고객</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {others.map((p) => {
            const price = planPriceOn(state, p.id, today);
            const next = upcoming(p.id);
            return (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                  <span className="muted small"> {kindText(p.kind)}</span>
                  {next.map((v) => (
                    <div key={v.id} className="muted small">
                      {dayLabel(v.effective_from)}부터 {won(v.unit_price)} 예정
                    </div>
                  ))}
                </td>
                <td className="num">{price === null ? '—' : won(price)}</td>
                <td className="num">{usage(p.id)}곳</td>
                <td className="row-actions">
                  <button onClick={() => setEditing({ plan: p, mode: 'price' })}>
                    가격 바꾸기
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={`${p.name} 이름·구성 바꾸기`}
                    onClick={() => setEditing({ plan: p, mode: 'name' })}
                  >
                    <Pencil size={18} aria-hidden />
                  </button>
                  <button onClick={() => void archive(p)}>쓰지 않기</button>
                </td>
              </tr>
            );
          })}
          {others.length === 0 && (
            <tr>
              <td colSpan={4} className="muted empty-row">
                {plans.length === 0
                  ? '아직 기준 가격이 없어요. 아래에서 추가해 주세요.'
                  : '구성이 없는 기준 가격은 아직 없어요.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <h4>새 기준 가격</h4>
      <p className="muted small">
        국·반찬·주 횟수는 비워 둘 수 있어요. 비워 두면 이름과 가격만 있는 기준 가격이 돼요.
      </p>
      <div className="inline plan-new">
        <CompositionFields form={form} onChange={setForm} idPrefix="new-plan" />
        <label>
          이름
          <input
            value={newName}
            placeholder="예: 특별 구성"
            onChange={(e) => setTypedName(e.target.value)}
          />
        </label>
        <label>
          1회 가격(원)
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={newPrice}
            placeholder={suggestion ? String(suggestion.price) : ''}
            onChange={(e) => setNewPrice(e.target.value)}
          />
        </label>
        <button disabled={!newName.trim() || !newPrice.trim()} onClick={() => void create()}>
          <Plus size={18} aria-hidden /> 추가
        </button>
      </div>
      {suggestion && newPrice.trim() === '' && (
        <p className="suggest-line">
          제안 가격 <strong>{won(suggestion.price)}</strong> — {suggestionReason(suggestion)}{' '}
          <button className="small-btn" onClick={() => setNewPrice(String(suggestion.price))}>
            이 가격 적용
          </button>
        </p>
      )}
      {!suggestion && !exists && similar.length > 0 && (
        <p className="muted small">
          이 구성은 제안할 가격이 없어요. 참고:{' '}
          {similar.map((p) => `${p.name} ${won(p.unitPrice)}`).join(', ')}
        </p>
      )}
      {exists && (
        <p className="muted small">
          같은 구성의 기준 가격이 이미 있어요. 가격표에서 그 가격을 눌러 바꿀 수 있어요.
        </p>
      )}
      <SidePriceSetting />
      {archived.length > 0 && (
        <>
          <button className="link small" onClick={() => setShowArchived((v) => !v)}>
            쓰지 않는 기준 가격 {archived.length}개 {showArchived ? '숨기기' : '보기'}
          </button>
          {showArchived && (
            <ul className="timeline">
              {archived.map((p) => (
                <li key={p.id}>
                  <span>{p.name}</span>
                  <button
                    className="small-btn"
                    onClick={() =>
                      void apply(
                        [{ type: 'plan.restore', id: p.id }],
                        `기준 가격 '${p.name}' 다시 쓰기`,
                      )
                    }
                  >
                    다시 쓰기
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {storeBase !== null && (
        <p className="muted small">
          기준 가격을 선택하지 않은 고객은 가게 기본 단가 {won(storeBase)}를 따라요.
        </p>
      )}
      {raising && <PriceRaise onClose={() => setRaising(false)} />}
      {editing?.mode === 'menu' && (
        <Modal
          title={editing.plan.name}
          onClose={() => setEditing(null)}
          actions={<button onClick={() => setEditing(null)}>닫기</button>}
        >
          <p>
            지금 1회{' '}
            <strong>
              {(() => {
                const price = planPriceOn(state, editing.plan.id, today);
                return price === null ? '—' : won(price);
              })()}
            </strong>{' '}
            · 선택한 고객 {usage(editing.plan.id)}곳
          </p>
          {upcoming(editing.plan.id).map((v) => (
            <p key={v.id} className="muted small">
              {dayLabel(v.effective_from)}부터 {won(v.unit_price)} 예정
            </p>
          ))}
          <div className="row-actions start">
            <button
              className="primary"
              data-autofocus
              onClick={() => setEditing({ plan: editing.plan, mode: 'price' })}
            >
              가격 바꾸기
            </button>
            <button onClick={() => setEditing({ plan: editing.plan, mode: 'name' })}>
              이름·구성 바꾸기
            </button>
            <button
              onClick={() => {
                const p = editing.plan;
                setEditing(null);
                void archive(p);
              }}
            >
              쓰지 않기
            </button>
          </div>
        </Modal>
      )}
      {editing?.mode === 'price' && (
        <PlanPriceDialog plan={editing.plan} onClose={() => setEditing(null)} />
      )}
      {editing?.mode === 'name' && (
        <PlanNameDialog plan={editing.plan} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function PlanPriceDialog({ plan, onClose }: { plan: PricePlanRow; onClose: () => void }) {
  const state = useData();
  const { apply } = useApply();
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
      title={`'${plan.name}' 가격 바꾸기`}
      onClose={onClose}
      actions={
        <>
          <button className="primary" disabled={!price.trim()} onClick={() => void submit()}>
            미리보기
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <p>
        지금 1회 <strong>{current === null ? '—' : won(current)}</strong>
      </p>
      <div className="form-grid">
        <label className="span2">
          새 1회 가격 (원)
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>
      </div>
      <StartDatePicker value={from} onChange={setFrom} />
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
      title="기준 가격 이름·구성 바꾸기"
      onClose={onClose}
      actions={
        <>
          <button className="primary" disabled={!name.trim() || same} onClick={() => void submit()}>
            저장
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <div className="inline plan-new">
        <CompositionFields form={form} onChange={changeForm} idPrefix="edit-plan" />
      </div>
      <div className="form-grid">
        <label className="span2">
          이름
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <p className="muted small">
        구성은 분류예요. 바꿔도 가격과 이미 선택한 고객의 청구 금액은 달라지지 않아요.
      </p>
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
    <div className="inline side-price">
      <label>
        반찬 1개 추가 가격(원)
        <input
          className="count wide"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
        />
      </label>
      <button
        disabled={value.trim() === '' || value === saved}
        onClick={() =>
          void apply(
            [{ type: 'settings.update', key: 'side_price', value }],
            `반찬 1개 추가 가격 ${won(Number(value))}`,
          )
        }
      >
        저장
      </button>
      <span className="muted small">
        가격 제안에 쓰는 값이에요. 가격표에 반찬 수만 다른 가격이 있으면 그 차이를 먼저 써요.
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
    <label>
      {label}
      <input
        id={`${idPrefix}-${key}`}
        className="count"
        inputMode="numeric"
        value={form[key]}
        placeholder="—"
        onChange={(e) =>
          onChange({ ...form, [key]: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) })
        }
      />
    </label>
  );
  return (
    <>
      <label>
        구분
        <select
          value={form.kind}
          onChange={(e) => onChange({ ...form, kind: e.target.value as PlanKind | '' })}
        >
          <option value="household">가정</option>
          <option value="company">회사</option>
          <option value="">구분 없음</option>
        </select>
      </label>
      {count('soup', '국')}
      {count('side', '반찬')}
      {count('week', '주 횟수')}
    </>
  );
}
