/** 설정: 일반(가게 정보 · 일하는 방식 · 화면 · 정보) / 기준 가격 / 공휴일 / 백업 */
import { formatBizNo, formatPhone, getSetting, type SettingKey } from '@siwon/commands';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { DataTable, TableScroll, Td, Th } from '../components/ui/data-table';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { PageHead } from '../components/ui/page-head';
import { Segmented } from '../components/ui/segmented';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { cn } from '../lib/cn';
import { dayLabel } from '../lib/format';
import { savedZoom, setZoom, ZOOM_LEVELS, type ZoomLevel } from '../lib/zoom';
import { useApply } from '../ui/apply';
import { DateField } from '../ui/DateField';
import { Modal } from '../ui/Modal';
import { useUpdate } from '../updater/context';
import { BackupSettings } from './BackupSettings';
import { PlanSettings } from './PlanSettings';

type Tab = 'general' | 'plans' | 'holidays' | 'backup';

const SELECT_CLASS =
  'h-11 cursor-pointer rounded-lg border border-solid border-zinc-200 bg-white px-3 text-[15px] font-medium text-zinc-950';

export function Settings() {
  const [tab, setTab] = useState<Tab>('general');
  return (
    <div className="flex min-h-0 flex-col gap-5">
      <PageHead title="설정" />
      <Segmented
        label="설정 분류"
        className="self-start"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'general', label: '일반' },
          { value: 'plans', label: '기준 가격' },
          { value: 'holidays', label: '공휴일' },
          { value: 'backup', label: '백업' },
        ]}
      />
      {tab === 'general' && <General />}
      {tab === 'plans' && <PlanSettings />}
      {tab === 'holidays' && <Holidays />}
      {tab === 'backup' && <BackupSettings />}
    </div>
  );
}

function General() {
  const state = useData();
  const { apply, notify } = useApply();
  const update = useUpdate();
  const [storeName, setStoreName] = useState(getSetting(state, 'store_name'));
  const [storePhone, setStorePhone] = useState(getSetting(state, 'store_phone'));
  const [storeAccount, setStoreAccount] = useState(getSetting(state, 'store_account'));
  const [storeBizNo, setStoreBizNo] = useState(getSetting(state, 'store_biz_no'));
  const [zoom, setZoomState] = useState<ZoomLevel>(savedZoom);

  const set = (key: SettingKey, value: string, summary: string) =>
    apply([{ type: 'settings.update', key, value }], summary);

  const changeZoom = (z: ZoomLevel) => {
    setZoomState(z);
    void setZoom(z).catch(() => notify('화면 배율을 바꾸지 못했어요.', 'error'));
  };

  const autoLock = getSetting(state, 'auto_lock') === '1';
  const sameStore =
    storeName === getSetting(state, 'store_name') &&
    storePhone === getSetting(state, 'store_phone') &&
    storeAccount === getSetting(state, 'store_account') &&
    storeBizNo === getSetting(state, 'store_biz_no');

  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
        <Card>
          <CardHeader
            title="가게 정보"
            meta={<span className="text-sm text-zinc-600">영수증에 표시</span>}
          />
          <div className="flex flex-col gap-4 p-4">
            <Field label="가게 이름">
              <Input value={storeName} onChange={(e) => setStoreName(e.target.value)} />
            </Field>
            <Field label="전화번호">
              <Input
                value={storePhone}
                inputMode="tel"
                placeholder="숫자만 입력"
                onChange={(e) => setStorePhone(formatPhone(e.target.value))}
              />
            </Field>
            <Field label="입금 계좌">
              <Input
                value={storeAccount}
                placeholder="예: 농협 000-0000-0000 (예금주 홍길동)"
                onChange={(e) => setStoreAccount(e.target.value)}
              />
            </Field>
            <Field label="사업자등록번호" hint="거래명세서에 표시돼요.">
              <Input
                value={storeBizNo}
                inputMode="numeric"
                onChange={(e) => setStoreBizNo(formatBizNo(e.target.value))}
              />
            </Field>
            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={sameStore || storeName.trim() === ''}
                onClick={() =>
                  void apply(
                    [
                      { type: 'settings.update', key: 'store_name', value: storeName },
                      { type: 'settings.update', key: 'store_phone', value: storePhone },
                      { type: 'settings.update', key: 'store_account', value: storeAccount },
                      { type: 'settings.update', key: 'store_biz_no', value: storeBizNo },
                    ],
                    '가게 정보 수정',
                  )
                }
              >
                저장
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
        <Card>
          <CardHeader title="일하는 방식" />
          <div className="flex flex-col gap-4 p-4">
            <Field
              label="당일 마감 시각"
              hint="이 시각 전에 바꾸면 오늘부터, 지나면 내일부터가 먼저 선택돼요."
            >
              <select
                className={cn(SELECT_CLASS, 'w-32')}
                value={getSetting(state, 'same_day_cutoff')}
                onChange={(e) =>
                  void set('same_day_cutoff', e.target.value, `당일 마감 시각 ${e.target.value}`)
                }
              >
                {['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="끝전 정리" hint="영수증 합계를 이 단위로 내려요." group>
              <Segmented
                label="끝전 정리"
                className="self-start"
                value={getSetting(state, 'rounding_unit')}
                onChange={(v) =>
                  void set(
                    'rounding_unit',
                    v,
                    v === '0'
                      ? '끝전 정리 안 함'
                      : `끝전 ${Number(v).toLocaleString('ko-KR')}원 단위로 내림`,
                  )
                }
                options={[
                  { value: '0', label: '정리 안 함' },
                  { value: '10', label: '10원' },
                  { value: '100', label: '100원' },
                  { value: '1000', label: '1,000원' },
                ]}
              />
            </Field>
            <button
              type="button"
              role="switch"
              aria-checked={autoLock}
              className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg border border-solid border-zinc-200 bg-white px-3.5 py-3 text-left hover:not-disabled:bg-zinc-50"
              onClick={() =>
                void set(
                  'auto_lock',
                  autoLock ? '0' : '1',
                  autoLock ? '지난 날짜 보호 해제' : '지난 날짜 보호 설정',
                )
              }
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-[15px] font-semibold">지난 날짜 보호</span>
                <span className="text-sm font-normal text-zinc-600">
                  어제까지의 배달 내역을 바꿀 때 한 번 더 확인해요.
                </span>
              </span>
              <span
                aria-hidden
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full transition-colors',
                  autoLock ? 'bg-zinc-950' : 'bg-zinc-300',
                )}
              >
                <span
                  className={cn(
                    'absolute top-0.5 left-0.5 size-5 rounded-full bg-white transition-transform',
                    autoLock && 'translate-x-5',
                  )}
                />
              </span>
            </button>
          </div>
        </Card>

        <Card>
          <CardHeader title="화면" />
          <div className="flex flex-col gap-4 p-4">
            <Field
              label="화면 배율"
              hint="글자와 단추가 함께 커지거나 작아져요. 이 컴퓨터에만 적용돼요."
              group
            >
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label="화면 배율"
                  value={String(zoom)}
                  onChange={(v) => changeZoom(Number(v) as ZoomLevel)}
                  options={ZOOM_LEVELS.map((z) => ({ value: String(z), label: `${z}%` }))}
                />
                <Button size="sm" disabled={zoom === 100} onClick={() => changeZoom(100)}>
                  100%로 되돌리기
                </Button>
              </div>
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="정보" />
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span className="text-[15px]">
              {update.version ? `지금 버전 ${update.version}` : '버전 정보 없음'}
            </span>
            <Button size="sm" onClick={update.checkNow} disabled={update.checking}>
              업데이트 확인
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Holidays() {
  const state = useData();
  const { apply } = useApply();
  const today = localClock().today;
  const [year, setYear] = useState(today.slice(0, 4));
  const [adding, setAdding] = useState(false);
  const [holDate, setHolDate] = useState('');
  const [holName, setHolName] = useState('');

  const years = [
    ...new Set([today.slice(0, 4), ...state.holidays.map((h) => h.date.slice(0, 4))]),
  ].sort();
  const holidays = state.holidays
    .filter((h) => h.date.startsWith(year))
    .sort((a, b) => a.date.localeCompare(b.date));

  const add = async () => {
    const ok = await apply(
      [{ type: 'holiday.set', date: holDate, name: holName }],
      `${dayLabel(holDate, false)} ${holName.trim()} 추가`,
    );
    if (ok) {
      setYear(holDate.slice(0, 4));
      setAdding(false);
      setHolDate('');
      setHolName('');
    }
  };

  return (
    <>
      <Card className="flex max-w-[820px] min-h-0 flex-col overflow-hidden">
        <CardHeader
          title={`${year}년 공휴일 ${holidays.length}일`}
          action={
            <>
              <select
                className={cn(SELECT_CLASS, 'h-9')}
                value={year}
                aria-label="연도"
                onChange={(e) => setYear(e.target.value)}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}년
                  </option>
                ))}
              </select>
              <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
                <Plus size={16} aria-hidden /> 공휴일 추가
              </Button>
            </>
          }
        />
        {holidays.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-zinc-600">
            {year}년에 등록된 공휴일이 없어요.
          </p>
        ) : (
          <TableScroll className="max-h-[60vh] min-h-0">
            <DataTable className="min-w-[560px]">
              <thead>
                <tr>
                  <Th>날짜</Th>
                  <Th>이름</Th>
                  <Th>구분</Th>
                  <Th className="text-right">삭제</Th>
                </tr>
              </thead>
              <tbody>
                {holidays.map((h) => (
                  <tr key={h.date}>
                    <Td className="font-semibold whitespace-nowrap">{dayLabel(h.date)}</Td>
                    <Td>{h.name}</Td>
                    <Td>
                      <Badge>{h.source === 'manual' ? '직접 입력' : '기본'}</Badge>
                    </Td>
                    <Td className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${dayLabel(h.date, false)} ${h.name} 삭제`}
                        onClick={() =>
                          void apply(
                            [{ type: 'holiday.clear', date: h.date }],
                            `${dayLabel(h.date, false)} 공휴일 삭제`,
                          )
                        }
                      >
                        삭제
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </TableScroll>
        )}
        <p className="m-0 border-t border-zinc-200 px-4 py-2.5 text-sm text-zinc-600">
          공휴일이어도 배달은 자동으로 빠지지 않아요. 월 표에서 휴무 여부를 확인해요.
        </p>
      </Card>
      {adding && (
        <Modal
          title="공휴일 추가"
          onClose={() => setAdding(false)}
          actions={
            <>
              <Button
                variant="primary"
                disabled={!holDate || !holName.trim()}
                onClick={() => void add()}
              >
                추가
              </Button>
              <Button onClick={() => setAdding(false)}>취소</Button>
            </>
          }
        >
          <Field label="날짜" group>
            <div>
              <DateField value={holDate} onChange={setHolDate} label="공휴일 날짜" />
            </div>
          </Field>
          <Field label="이름">
            <Input
              value={holName}
              placeholder="예: 임시공휴일"
              onChange={(e) => setHolName(e.target.value)}
            />
          </Field>
        </Modal>
      )}
    </>
  );
}
