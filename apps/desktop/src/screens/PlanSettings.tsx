/** 설정 > 기준 가격: 목록 · 가격 바꾸기(시작일·미리보기) · 이름 바꾸기 · 쓰지 않기 · 새로 만들기 */
import { customerRules, type PricePlanRow } from '@siwon/commands';
import { resolveVersion } from '@siwon/engine';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, won } from '../lib/format';
import { activePlans, planPriceOn, priceOn } from '../lib/prices';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

export function PlanSettings() {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [editing, setEditing] = useState<{ plan: PricePlanRow; mode: 'price' | 'name' } | null>(
    null,
  );
  const [showArchived, setShowArchived] = useState(false);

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

  const create = async () => {
    const ok = await apply(
      [
        // 새 기준 가격은 '예전부터' 그 가격 (고객에게 고를 때 시작일과 상관없이 쓸 수 있게)
        {
          type: 'plan.create',
          name: newName,
          unitPrice: Number(newPrice),
          effectiveFrom: '2000-01-01',
        },
      ],
      `기준 가격 '${newName.trim()}' ${won(Number(newPrice))} 만듦`,
    );
    if (ok) {
      setNewName('');
      setNewPrice('');
    }
  };

  const storeBase = state.store_price_versions.length ? priceOn(state, today) : null;

  return (
    <>
      <h3>기준 가격 (1회·1인분 가격)</h3>
      <p className="muted">
        고객마다 이 중 하나를 골라요. 가격을 바꾸면 그 기준 가격을 고른 고객 모두에게 시작일부터
        적용돼요.
      </p>
      <table className="list-table plans">
        <thead>
          <tr>
            <th>이름</th>
            <th className="num">지금 가격</th>
            <th className="num">고른 고객</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {plans.map((p) => {
            const price = planPriceOn(state, p.id, today);
            const next = upcoming(p.id);
            return (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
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
                    aria-label={`${p.name} 이름 바꾸기`}
                    onClick={() => setEditing({ plan: p, mode: 'name' })}
                  >
                    <Pencil size={18} aria-hidden />
                  </button>
                  <button
                    onClick={() =>
                      void apply(
                        [{ type: 'plan.archive', id: p.id }],
                        `기준 가격 '${p.name}' 쓰지 않기`,
                        {
                          confirm: true,
                          title: `'${p.name}'을(를) 더 쓰지 않을까요? 새 고객에게 고를 수 없게 되고, 이미 고른 고객(${usage(p.id)}곳)은 그대로 이 가격이에요.`,
                        },
                      )
                    }
                  >
                    쓰지 않기
                  </button>
                </td>
              </tr>
            );
          })}
          {plans.length === 0 && (
            <tr>
              <td colSpan={4} className="muted empty-row">
                아직 기준 가격이 없어요. 아래에서 만들어 주세요.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="inline">
        <input
          value={newName}
          placeholder="새 기준 가격 이름 (예: 회사 주5회)"
          aria-label="새 기준 가격 이름"
          onChange={(e) => setNewName(e.target.value)}
        />
        <input
          type="number"
          min={0}
          inputMode="numeric"
          value={newPrice}
          placeholder="1회 가격(원)"
          aria-label="새 기준 가격 1회 가격"
          onChange={(e) => setNewPrice(e.target.value)}
        />
        <button disabled={!newName.trim() || !newPrice.trim()} onClick={() => void create()}>
          <Plus size={18} aria-hidden /> 만들기
        </button>
      </div>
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
          기준 가격을 고르지 않은 고객은 가게 기본 단가 {won(storeBase)}를 따라요.
        </p>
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
  const submit = async () => {
    const ok = await apply(
      [{ type: 'plan.update', id: plan.id, changes: { name } }],
      `기준 가격 '${plan.name}' → '${name.trim()}'`,
    );
    if (ok) onClose();
  };
  return (
    <Modal
      title="기준 가격 이름 바꾸기"
      onClose={onClose}
      actions={
        <>
          <button
            className="primary"
            disabled={!name.trim() || name === plan.name}
            onClick={() => void submit()}
          >
            저장
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <div className="form-grid">
        <label className="span2">
          이름
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
    </Modal>
  );
}
