/**
 * 설정 > 기준 가격 > [가격 한꺼번에 올리기] (#24)
 * 얼마나 → 언제부터 → 가격을 따로 정한 고객을 어떻게 할지 → 줄마다 새 가격 확인 → 미리보기·적용.
 * 금액 합계는 화면에서 따로 계산하지 않고 엔진(computeMonth) 결과를 쓴다.
 */
import { computeMonth, type DbState } from '@siwon/commands';
import { dates } from '@siwon/engine';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel, monthLabel, startOptions, won } from '../lib/format';
import {
  affectedCustomers,
  parsePercent,
  raiseCommands,
  raiseRows,
  type RaiseRow,
  type RaiseRule,
  type RoundUnit,
} from '../lib/raise';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { Notice } from '../ui/Notice';
import { StartDatePicker } from '../ui/StartDatePicker';

type FixedChoice = 'all' | 'none' | 'pick';

/** 그 달 청구 합계 (쓰는 고객 전부). 계산이 안 되는 고객은 뺀다 */
function monthTotal(state: DbState, month: string): number {
  let sum = 0;
  for (const c of state.customers) {
    if (c.archived_at) continue;
    try {
      sum += computeMonth(state, c.id, month).draft.total;
    } catch {
      // 가격이 정해지지 않은 고객 등은 월 표에서 알려 준다
    }
  }
  return sum;
}

export function PriceRaise({ onClose }: { onClose: () => void }) {
  const state = useData();
  const { apply, preview } = useApply();
  const { today } = localClock();
  const [kind, setKind] = useState<'amount' | 'percent'>('amount');
  const [amount, setAmount] = useState('');
  const [percent, setPercent] = useState('');
  const [unit, setUnit] = useState<RoundUnit>(500);
  const [rounding, setRounding] = useState<'ceil' | 'round'>('ceil');
  const [from, setFrom] = useState(
    () => startOptions(today).find((o) => o.key === 'nextMonth')?.date ?? today,
  );
  /** 가격을 따로 정한 고객: 답하기 전에는 적용할 수 없다 */
  const [fixedChoice, setFixedChoice] = useState<FixedChoice | null>(null);
  /** 뺀 줄 (기본은 모두 선택) */
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  /** 줄마다 고친 새 가격 */
  const [edited, setEdited] = useState<Record<string, string>>({});

  const bp = parsePercent(percent);
  const rule: RaiseRule | null =
    kind === 'amount'
      ? amount.trim() === '' || Number(amount) <= 0
        ? null
        : { kind: 'amount', amount: Number(amount) }
      : bp === null || bp <= 0
        ? null
        : { kind: 'percent', bp, unit, rounding };

  // 규칙을 아직 안 넣었으면 0원 인상으로 줄만 보여 준다
  const rows = raiseRows(state, from, rule ?? { kind: 'amount', amount: 0 });
  const fixedRows = rows.filter((r) => r.target.type === 'customer');
  const baseRows = rows.filter((r) => r.target.type !== 'customer');
  const shownFixed = fixedChoice === 'all' || fixedChoice === 'pick' ? fixedRows : [];
  const selected = new Set(
    [...baseRows, ...shownFixed].map((r) => r.key).filter((k) => !excluded.has(k)),
  );
  const editedPrices: Record<string, number> = {};
  for (const [k, v] of Object.entries(edited)) {
    if (v.trim() !== '' && Number.isInteger(Number(v)) && Number(v) >= 0)
      editedPrices[k] = Number(v);
  }
  const commands = rule ? raiseCommands(rows, selected, editedPrices, from) : [];
  const fixedAnswered = fixedRows.length === 0 || fixedChoice !== null;
  const ready = rule !== null && fixedAnswered && commands.length > 0;

  const month = dates.monthOf(from);
  const previewed = ready ? preview(commands, '가격 한꺼번에 올리기') : null;
  const after = previewed && 'prepared' in previewed ? previewed.prepared.nextState : null;
  const summary = `가격 한꺼번에 올리기: ${commands.length}개, ${dayLabel(from, false)}부터`;

  const toggle = (key: string) =>
    setExcluded((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const setAll = (list: RaiseRow[], on: boolean) =>
    setExcluded((s) => {
      const next = new Set(s);
      for (const r of list) {
        if (on) next.delete(r.key);
        else next.add(r.key);
      }
      return next;
    });

  const submit = async () => {
    const ok = await apply(commands, summary, { confirm: true });
    if (ok) onClose();
  };

  const table = (list: RaiseRow[], caption: string) => (
    <table className="list-table raise-table">
      <thead>
        <tr>
          <th>
            <label className="check">
              <input
                type="checkbox"
                aria-label={`${caption} 모두 선택`}
                checked={list.every((r) => selected.has(r.key))}
                onChange={(e) => setAll(list, e.target.checked)}
              />
              {caption}
            </label>
          </th>
          <th className="num">지금</th>
          <th className="num">새 가격</th>
          <th className="num">차이</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => {
          const on = selected.has(r.key);
          const next = editedPrices[r.key] ?? r.suggested;
          const diff = next - r.current;
          return (
            <tr key={r.key} className={on ? '' : 'off'}>
              <td>
                <label className="check">
                  <input type="checkbox" checked={on} onChange={() => toggle(r.key)} />
                  {r.label}
                </label>
                {on && r.scheduled.length > 0 && (
                  <div className="muted small">
                    {r.scheduled
                      .map((d) =>
                        d === from
                          ? `${dayLabel(d, false)}에 이미 예정된 가격 변경을 이 가격으로 대체`
                          : `${dayLabel(d, false)}부터는 이미 예정된 가격 적용`,
                      )
                      .join(' · ')}
                  </div>
                )}
              </td>
              <td className="num">{won(r.current)}</td>
              <td className="num">
                <input
                  className="price-edit"
                  inputMode="numeric"
                  disabled={!on || !rule}
                  aria-label={`${r.label} 새 가격`}
                  value={edited[r.key] ?? (rule ? String(r.suggested) : '')}
                  onChange={(e) =>
                    setEdited((m) => ({
                      ...m,
                      [r.key]: e.target.value.replace(/[^0-9]/g, '').slice(0, 7),
                    }))
                  }
                />
              </td>
              <td className="num">
                {!on || !rule
                  ? '—'
                  : diff === 0
                    ? '변동 없음'
                    : `${diff > 0 ? '+' : '−'}${won(Math.abs(diff))}`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <Modal
      title="가격 한꺼번에 올리기"
      onClose={onClose}
      wide
      actions={
        <>
          <button className="primary" disabled={!ready} onClick={() => void submit()}>
            미리보기
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <fieldset className="choices">
        <legend>인상 방식</legend>
        <label className="choice">
          <input
            type="radio"
            name="raise-kind"
            checked={kind === 'amount'}
            onChange={() => {
              setKind('amount');
              setEdited({});
            }}
          />
          정액
          <input
            className="price-edit"
            inputMode="numeric"
            data-autofocus
            disabled={kind !== 'amount'}
            aria-label="인상 금액(원)"
            placeholder="예: 500"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
              setEdited({});
            }}
          />
          원씩
        </label>
        <label className="choice">
          <input
            type="radio"
            name="raise-kind"
            checked={kind === 'percent'}
            onChange={() => {
              setKind('percent');
              setEdited({});
            }}
          />
          비율
          <input
            className="price-edit"
            inputMode="decimal"
            disabled={kind !== 'percent'}
            aria-label="인상 비율(%)"
            placeholder="예: 5"
            value={percent}
            onChange={(e) => {
              setPercent(e.target.value.replace(/[^0-9.]/g, '').slice(0, 6));
              setEdited({});
            }}
          />
          %
        </label>
      </fieldset>
      {kind === 'percent' && (
        <div className="inline raise-round">
          <label>
            정리 단위
            <select
              value={unit}
              onChange={(e) => {
                setUnit(Number(e.target.value) as RoundUnit);
                setEdited({});
              }}
            >
              <option value={100}>100원</option>
              <option value={500}>500원</option>
              <option value={1000}>1,000원</option>
            </select>
          </label>
          <label>
            정리 방식
            <select
              value={rounding}
              onChange={(e) => {
                setRounding(e.target.value as 'ceil' | 'round');
                setEdited({});
              }}
            >
              <option value="ceil">올림</option>
              <option value="round">반올림</option>
            </select>
          </label>
        </div>
      )}

      <StartDatePicker value={from} onChange={setFrom} label="언제부터 인상하나요?" />

      {fixedRows.length > 0 && (
        <fieldset className="choices ask-box">
          <legend>가격을 따로 정한 고객이 {fixedRows.length}곳 있어요. 함께 인상할까요?</legend>
          {(
            [
              ['all', '함께 인상'],
              ['none', '그대로 유지'],
              ['pick', '선택해서 인상'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name="raise-fixed"
                checked={fixedChoice === value}
                onChange={() => {
                  setFixedChoice(value);
                  // 선택해서 인상: 모두 뺀 상태에서 시작. 함께 인상: 모두 선택
                  setAll(fixedRows, value !== 'pick');
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}

      {table(baseRows, '기준 가격')}
      {shownFixed.length > 0 && table(shownFixed, '가격을 따로 정한 고객')}

      {!rule && <p className="muted">인상 금액이나 비율을 입력해 주세요.</p>}
      {rule && !fixedAnswered && (
        <Notice>가격을 따로 정한 고객을 함께 인상할지 선택해 주세요.</Notice>
      )}
      {rule && fixedAnswered && commands.length === 0 && (
        <p className="muted">바뀌는 가격이 없어요.</p>
      )}
      {previewed && 'message' in previewed && <p className="error">{previewed.message}</p>}
      {ready && after && (
        <p className="raise-summary">
          {dayLabel(from)}부터 가격 {commands.length}개 변경 · 고객{' '}
          <strong>{affectedCustomers(state, selected, from)}곳</strong>에 적용 · {monthLabel(month)}{' '}
          청구 합계 {won(monthTotal(state, month))} →{' '}
          <strong>{won(monthTotal(after, month))}</strong>
        </p>
      )}
      <p className="muted small">
        시작일 전의 배달과 이미 발행한 영수증은 바뀌지 않아요. 적용한 뒤 [실행 취소] 한 번으로 모두
        되돌릴 수 있어요.
      </p>
    </Modal>
  );
}
