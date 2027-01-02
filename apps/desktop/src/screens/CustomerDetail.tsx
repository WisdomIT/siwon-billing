/** 고객 상세 (UX.md): 기본 정보 · 배달 요일 이력 · 단가 이력 · [바꾸기] */
import {
  computeMonth,
  customerRules,
  formatBizNo,
  formatPhone,
  type CustomerRow,
} from '@siwon/commands';
import { dates, resolveVersion } from '@siwon/engine';
import { useState, type ReactNode } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { PageHead } from '../components/ui/page-head';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { customerPriceLabel } from '../lib/prices';
import { dayLabel, fullDayLabel, monthLabel, won } from '../lib/format';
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
      <Card className="flex flex-col items-start gap-4 p-6">
        <p className="m-0">고객을 찾지 못했어요.</p>
        <Button onClick={onBack}>{backLabel}</Button>
      </Card>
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
  const [editing, setEditing] = useState(false);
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
  // 최근 것이 위: 오늘까지 시작한 것 중 맨 위가 지금 쓰는 것
  const currentPatternRow = patterns.find((p) => p.effective_from <= today);
  const currentPriceRow = prices.find((p) => p.effective_from <= today);
  const thisMonth = dates.monthOf(today);
  const monthCharge = (() => {
    try {
      const r = computeMonth(state, customer.id, thisMonth);
      const n = r.calendar.days.reduce((sum, d) => sum + d.quantity, 0);
      return `${n}${customer.unit_label} · ${won(r.draft.total)}`;
    } catch {
      return '계산 안 됨';
    }
  })();

  const dirty =
    name !== customer.name ||
    phone !== (customer.phone ?? '') ||
    address !== (customer.address ?? '') ||
    bizNo !== (customer.biz_no ?? '') ||
    contact !== (customer.contact_name ?? '') ||
    memo !== (customer.memo ?? '');

  const cancelEdit = () => {
    setName(customer.name);
    setPhone(customer.phone ?? '');
    setAddress(customer.address ?? '');
    setBizNo(customer.biz_no ?? '');
    setContact(customer.contact_name ?? '');
    setMemo(customer.memo ?? '');
    setEditing(false);
  };

  const save = async () => {
    if (!dirty) return setEditing(false);
    const ok = await apply(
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
      `${name} 정보 수정`,
    );
    if (ok) setEditing(false);
  };

  const removePattern = (id: number, from: string) =>
    apply(
      [{ type: 'pattern.removeVersion', versionId: id }],
      `${customer.name} ${dayLabel(from, false)}부터 배달 요일 기록 삭제`,
      { confirm: true, title: `${dayLabel(from, false)}부터 바뀌는 배달 요일 기록을 삭제할까요?` },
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

  if (wizard) return <ChangeWizard customer={customer} onClose={() => setWizard(false)} />;

  const priceText = (p: (typeof prices)[number]) =>
    p.mode === 'fixed' && p.unit_price !== null
      ? `이 고객만 ${won(p.unit_price)}`
      : p.mode === 'plan'
        ? (state.price_plans.find((x) => x.id === p.plan_id)?.name ?? '기준 가격')
        : '가게 기본 단가';

  return (
    <div className="flex flex-col gap-5">
      <PageHead
        crumbs={[{ label: backLabel, onClick: onBack }]}
        title={customer.name}
        meta={
          <span className="inline-flex items-center gap-2">
            {customer.type === 'company' ? '회사' : '가정'}
            {customer.archived_at && <Badge>보관</Badge>}
          </span>
        }
        actions={
          customer.archived_at ? (
            <Button
              onClick={() =>
                void apply(
                  [{ type: 'customer.restore', id: customer.id }],
                  `${customer.name} 다시 사용`,
                )
              }
            >
              다시 사용
            </Button>
          ) : (
            <>
              <Button
                onClick={() =>
                  void apply(
                    [{ type: 'customer.archive', id: customer.id }],
                    `${customer.name} 보관`,
                    {
                      confirm: true,
                      title: `${customer.name}을(를) 보관할까요? 월 표에서 빠지고 지난 기록은 그대로 남아요. 배달을 멈추는 날이 있다면 먼저 [배달·가격 변경]에서 배달 요일을 모두 꺼 주세요.`,
                    },
                  )
                }
              >
                보관
              </Button>
              <Button variant={editing ? 'outline' : 'primary'} onClick={() => setWizard(true)}>
                배달·가격 변경
              </Button>
            </>
          )
        }
      />

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5">
          <Card>
            <CardHeader
              title="기본 정보"
              className={editing ? '' : 'border-b-0'}
              action={
                !editing && (
                  <Button size="sm" onClick={() => setEditing(true)}>
                    수정
                  </Button>
                )
              }
            />
            {editing ? (
              <div className="flex flex-col gap-4 p-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="이름" hint="영수증에 표시돼요.">
                    <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Field label="전화번호">
                    <Input
                      value={phone}
                      inputMode="tel"
                      onChange={(e) => setPhone(formatPhone(e.target.value))}
                    />
                  </Field>
                </div>
                <Field label="주소">
                  <Input value={address} onChange={(e) => setAddress(e.target.value)} />
                </Field>
                {customer.type === 'company' && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="사업자번호">
                      <Input
                        value={bizNo}
                        inputMode="numeric"
                        onChange={(e) => setBizNo(formatBizNo(e.target.value))}
                      />
                    </Field>
                    <Field label="담당자">
                      <Input value={contact} onChange={(e) => setContact(e.target.value)} />
                    </Field>
                  </div>
                )}
                <Field label="메모" hint="영수증에는 표시되지 않아요.">
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-solid border-zinc-200 bg-white px-3 py-2 text-base text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-950"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                  />
                </Field>
                <div className="flex flex-row-reverse flex-wrap gap-2">
                  <Button variant="primary" disabled={!name.trim()} onClick={() => void save()}>
                    저장
                  </Button>
                  <Button onClick={cancelEdit}>취소</Button>
                </div>
              </div>
            ) : (
              <dl className="m-0">
                <Kv k="이름" v={customer.name} />
                <Kv k="전화번호" v={customer.phone} />
                <Kv k="주소" v={customer.address} />
                {customer.type === 'company' && (
                  <>
                    <Kv k="사업자번호" v={customer.biz_no} />
                    <Kv k="담당자" v={customer.contact_name} />
                  </>
                )}
                <Kv k="메모" v={customer.memo} />
              </dl>
            )}
          </Card>

          <Card>
            <CardHeader title="지금 배달" className="border-b-0" />
            <dl className="m-0">
              <Kv
                k="배달 요일"
                v={
                  currentPattern
                    ? patternText(currentPattern.quantities, customer.type, customer.unit_label)
                    : '시작 전'
                }
              />
              {customer.type === 'company' && (
                <Kv
                  k="인원 방식"
                  v={currentPattern?.quantityMode === 'daily' ? '당일 주문' : '고정'}
                />
              )}
              <Kv k="기준 가격" v={customerPriceLabel(state, customer.id, today).label} />
              <Kv k={`${monthLabel(thisMonth)} 청구`} v={monthCharge} />
            </dl>
          </Card>
        </div>

        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5">
          <HistoryCard
            title="배달 요일 변경 기록"
            items={patterns.map((p) => ({
              key: p.id,
              text: patternText(qtyOf(p), customer.type, customer.unit_label),
              from: p.effective_from,
              current: p === currentPatternRow,
              future: p.effective_from > today,
              action:
                patterns.length > 1 && !customer.archived_at ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="잘못 입력한 기록 삭제"
                    aria-label={`${dayLabel(p.effective_from, false)}부터의 배달 요일 기록 삭제`}
                    onClick={() => void removePattern(p.id, p.effective_from)}
                  >
                    삭제
                  </Button>
                ) : undefined,
            }))}
            empty="아직 배달 요일을 정하지 않았어요."
          />
          <HistoryCard
            title="기준 가격 변경 기록"
            items={prices.map((p) => ({
              key: p.id,
              text: priceText(p),
              from: p.effective_from,
              current: p === currentPriceRow,
              future: p.effective_from > today,
            }))}
            empty="처음부터 가게 기본 단가로 계산돼요."
          />
        </div>
      </div>
    </div>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-t border-zinc-200 px-4 py-2.5 text-[15px]">
      <dt className="shrink-0 text-zinc-600">{k}</dt>
      <dd className="m-0 text-right font-medium break-words whitespace-pre-wrap">
        {v === null || v === undefined || v === '' ? (
          <span className="font-normal text-zinc-400">없음</span>
        ) : (
          v
        )}
      </dd>
    </div>
  );
}

interface HistoryItem {
  key: number;
  text: string;
  from: string;
  current: boolean;
  future: boolean;
  action?: ReactNode;
}

/** 변경 기록: 최근 3건만 보이고, 나머지는 [이전 기록 N건 보기]로 펼친다 */
function HistoryCard({
  title,
  items,
  empty,
}: {
  title: string;
  items: HistoryItem[];
  empty: string;
}) {
  const SHOWN = 3;
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, SHOWN);
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={title}
        className="border-b-0"
        meta={items.length > 0 && <Badge>{items.length}건</Badge>}
      />
      {items.length === 0 ? (
        <p className="m-0 border-t border-zinc-200 px-4 py-3 text-[15px] text-zinc-600">{empty}</p>
      ) : (
        <ul className="m-0 max-h-96 list-none overflow-y-auto p-0">
          {shown.map((it) => (
            <li
              key={it.key}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-zinc-200 px-4 py-2.5"
            >
              <div className="flex min-w-0 flex-col">
                <span className={it.current ? 'text-[15px] font-semibold' : 'text-[15px]'}>
                  {it.text}
                </span>
                <span className="text-[13px] text-zinc-600">{fullDayLabel(it.from)}부터</span>
              </div>
              <div className="flex items-center gap-2">
                {it.current && <Badge>지금</Badge>}
                {it.future && <Badge>예정</Badge>}
                {it.action}
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > SHOWN && (
        <div className="border-t border-zinc-200 px-2 py-2">
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)}>
            {open ? '최근 기록만 보기' : `이전 기록 ${items.length - SHOWN}건 보기`}
          </Button>
        </div>
      )}
    </Card>
  );
}
