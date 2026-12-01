/** 고객 상세 (UX.md): 기본 정보 · 배달 요일 이력 · 단가 이력 · [바꾸기] */
import { customerRules, formatBizNo, formatPhone, type CustomerRow } from '@siwon/commands';
import { ArrowLeft } from 'lucide-react';
import { resolveVersion } from '@siwon/engine';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { customerPriceLabel } from '../lib/prices';
import { dayLabel, won } from '../lib/format';
import { useApply } from '../ui/apply';
import { patternText } from '../ui/PatternEditor';
import { ChangeWizard } from './ChangeWizard';

export function CustomerDetail({
  customerId,
  backLabel,
  onBack,
}: {
  customerId: number;
  backLabel: string;
  onBack: () => void;
}) {
  const state = useData();
  const customer = state.customers.find((c) => c.id === customerId);
  if (!customer) {
    return (
      <section className="page">
        <p>고객을 찾지 못했어요.</p>
        <button onClick={onBack}>{backLabel}</button>
      </section>
    );
  }
  return <Detail key={customer.id} customer={customer} backLabel={backLabel} onBack={onBack} />;
}

function Detail({
  customer,
  backLabel,
  onBack,
}: {
  customer: CustomerRow;
  backLabel: string;
  onBack: () => void;
}) {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const [wizard, setWizard] = useState(false);
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone ?? '');
  const [address, setAddress] = useState(customer.address ?? '');
  const [bizNo, setBizNo] = useState(customer.biz_no ?? '');
  const [contact, setContact] = useState(customer.contact_name ?? '');
  const [memo, setMemo] = useState(customer.memo ?? '');

  const rules = customerRules(state, customer.id);
  const patterns = state.pattern_versions
    .filter((p) => p.customer_id === customer.id)
    .sort(
      (a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_seq - a.created_seq,
    );
  const prices = state.customer_price_versions
    .filter((p) => p.customer_id === customer.id)
    .sort(
      (a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_seq - a.created_seq,
    );
  const currentPattern = resolveVersion(rules.patternVersions, today);
  const currentPatternRow = patterns.find(
    (p) =>
      p.effective_from === currentPattern?.effectiveFrom &&
      p.created_seq === currentPattern.createdSeq,
  );

  const dirty =
    name !== customer.name ||
    phone !== (customer.phone ?? '') ||
    address !== (customer.address ?? '') ||
    bizNo !== (customer.biz_no ?? '') ||
    contact !== (customer.contact_name ?? '') ||
    memo !== (customer.memo ?? '');

  const save = () =>
    apply(
      [
        {
          type: 'customer.update',
          id: customer.id,
          changes: {
            name,
            phone: phone || null,
            address: address || null,
            bizNo: bizNo || null,
            contactName: contact || null,
            memo: memo || null,
          },
        },
      ],
      `${name} 정보 고침`,
    );

  const removePattern = (id: number, from: string) =>
    apply(
      [{ type: 'pattern.removeVersion', versionId: id }],
      `${customer.name} ${dayLabel(from, false)}부터 배달 요일 기록 지움`,
      { confirm: true, title: `${dayLabel(from, false)}부터 바뀌는 배달 요일을 지울까요?` },
    );

  const qtyOf = (p: (typeof patterns)[number]) => ({
    ...(p.mon && { mon: p.mon }),
    ...(p.tue && { tue: p.tue }),
    ...(p.wed && { wed: p.wed }),
    ...(p.thu && { thu: p.thu }),
    ...(p.fri && { fri: p.fri }),
    ...(p.sat && { sat: p.sat }),
    ...(p.sun && { sun: p.sun }),
  });

  return (
    <section className="page">
      <div className="page-head">
        <button onClick={onBack}>
          <ArrowLeft size={20} aria-hidden /> {backLabel}
        </button>
        <h2>
          {customer.name} {customer.archived_at && <span className="badge">보관함</span>}
        </h2>
      </div>

      <div className="cards">
        <div className="card">
          <h3>지금 배달</h3>
          <p className="big">
            {currentPattern
              ? patternText(currentPattern.quantities, customer.type, customer.unit_label)
              : '아직 시작 전'}
          </p>
          <p>
            기준 가격: <strong>{customerPriceLabel(state, customer.id, today).label}</strong>
          </p>
          {!customer.archived_at && (
            <button className="primary" onClick={() => setWizard(true)}>
              바꾸기 (요일·인분·가격)
            </button>
          )}
        </div>

        <div className="card">
          <h3>배달 요일이 바뀐 기록</h3>
          <ul className="timeline">
            {patterns.map((p) => (
              <li key={p.id} className={p.effective_from > today ? 'future' : ''}>
                <span>
                  <strong>{dayLabel(p.effective_from)}</strong>부터{' '}
                  {patternText(qtyOf(p), customer.type, customer.unit_label)}
                  {p === currentPatternRow && <span className="badge">지금</span>}
                  {p.effective_from > today && <span className="badge future">예정</span>}
                </span>
                {patterns.length > 1 && !customer.archived_at && (
                  <button
                    className="small-btn"
                    onClick={() => void removePattern(p.id, p.effective_from)}
                  >
                    잘못 넣었어요 (지우기)
                  </button>
                )}
              </li>
            ))}
          </ul>
          <h3>기준 가격이 바뀐 기록</h3>
          {prices.length === 0 ? (
            <p className="muted">처음부터 가게 기본 단가를 따라요.</p>
          ) : (
            <ul className="timeline">
              {prices.map((p) => (
                <li key={p.id}>
                  <span>
                    <strong>{dayLabel(p.effective_from)}</strong>부터{' '}
                    {p.mode === 'fixed' && p.unit_price !== null
                      ? `이 고객만 ${won(p.unit_price)}`
                      : p.mode === 'plan'
                        ? (state.price_plans.find((x) => x.id === p.plan_id)?.name ?? '기준 가격')
                        : '가게 기본 단가'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <h3>기본 정보</h3>
      <div className="form-grid">
        <label>
          이름 (영수증에 나와요)
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          전화번호
          <input
            value={phone}
            inputMode="tel"
            onChange={(e) => setPhone(formatPhone(e.target.value))}
          />
        </label>
        <label className="span2">
          주소
          <input value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        {customer.type === 'company' && (
          <>
            <label>
              사업자번호
              <input
                value={bizNo}
                inputMode="numeric"
                onChange={(e) => setBizNo(formatBizNo(e.target.value))}
              />
            </label>
            <label>
              담당자
              <input value={contact} onChange={(e) => setContact(e.target.value)} />
            </label>
          </>
        )}
        <label className="span2">
          메모 (화면에만 보여요)
          <textarea rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} />
        </label>
      </div>
      <div className="actions">
        <button className="primary" disabled={!dirty || !name.trim()} onClick={() => void save()}>
          정보 저장
        </button>
        {customer.archived_at ? (
          <button
            onClick={() =>
              void apply(
                [{ type: 'customer.restore', id: customer.id }],
                `${customer.name} 다시 사용`,
              )
            }
          >
            다시 사용하기
          </button>
        ) : (
          <button
            onClick={() =>
              void apply([{ type: 'customer.archive', id: customer.id }], `${customer.name} 보관`, {
                confirm: true,
                title: `${customer.name}을(를) 보관할까요? 월 표에서 빠지고 지난 기록은 그대로 남아요. 배달을 멈추는 날이 있다면 먼저 [바꾸기]에서 '배달 없음'으로 바꿔 주세요.`,
              })
            }
          >
            보관하기 (목록에서 빼기)
          </button>
        )}
      </div>
      {wizard && <ChangeWizard customer={customer} onClose={() => setWizard(false)} />}
    </section>
  );
}
