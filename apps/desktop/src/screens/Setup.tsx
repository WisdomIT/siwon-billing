/** 첫 실행: 가게 정보만 받는다. 기준 가격은 가격표가 처음부터 들어 있다(HISTORY D70) */
import { formatPhone, type Command } from '@siwon/commands';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { won } from '../lib/format';
import { activePlans, planPriceOn } from '../lib/prices';
import { useApply } from '../ui/apply';

export function Setup() {
  const state = useData();
  const { apply } = useApply();
  const [name, setName] = useState('시원국반찬');
  const [phone, setPhone] = useState('');
  const [showPlans, setShowPlans] = useState(false);
  const today = localClock().today;
  const plans = activePlans(state);
  const household = plans.filter((p) => p.kind === 'household').length;
  const company = plans.filter((p) => p.kind === 'company').length;

  const submit = () =>
    apply(
      [
        { type: 'settings.update', key: 'store_name', value: name },
        ...(phone.trim()
          ? [{ type: 'settings.update', key: 'store_phone', value: phone } as Command]
          : []),
      ],
      '처음 설정',
    );

  return (
    <div className="flex min-h-screen items-start justify-center bg-zinc-50 px-5 py-12">
      <div className="flex w-full max-w-[520px] flex-col gap-5">
        <div>
          <span className="text-[15px] font-semibold text-zinc-600">시원국반찬 빌링</span>
          <h1 className="m-0 text-2xl font-bold">처음 설정</h1>
        </div>
        <Card>
          <div className="flex flex-col gap-4 p-4">
            <Field label="가게 이름" hint="영수증에 표시돼요.">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="전화번호" hint="입력하지 않아도 돼요.">
              <Input
                value={phone}
                inputMode="tel"
                placeholder="숫자만 입력"
                onChange={(e) => setPhone(formatPhone(e.target.value))}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-4 py-3">
            <span className="text-[15px]">
              기준 가격 {plans.length}개{' '}
              <span className="text-zinc-600">
                가정 {household} · 회사 {company}
              </span>
            </span>
            <Button size="sm" aria-expanded={showPlans} onClick={() => setShowPlans((v) => !v)}>
              {showPlans ? '가격표 접기' : '가격표 보기'}
            </Button>
          </div>
          {showPlans && (
            <ul className="m-0 max-h-72 list-none overflow-y-auto border-t border-zinc-200 p-0">
              {plans.map((p) => {
                const price = planPriceOn(state, p.id, today);
                return (
                  <li
                    key={p.id}
                    className="flex items-baseline justify-between gap-4 border-t border-zinc-200 px-4 py-2 text-[15px] first:border-t-0"
                  >
                    <span>{p.name}</span>
                    <strong>{price === null ? '—' : won(price)}</strong>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="m-0 border-t border-zinc-200 px-4 py-2.5 text-sm text-zinc-600">
            기준 가격은 시작한 뒤 설정 › 기준 가격에서 변경하거나 추가할 수 있어요.
          </p>
        </Card>
        <Button
          variant="primary"
          className="h-12 justify-center text-base"
          disabled={name.trim() === ''}
          onClick={() => void submit()}
        >
          시작
        </Button>
      </div>
    </div>
  );
}
