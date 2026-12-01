/** 설정: 가게 정보 · 기준 가격 · 마감 시각 · 끝전 · 지난 날짜 보호 · 공휴일 · 정보 */
import { formatBizNo, formatPhone, getSetting, type SettingKey } from '@siwon/commands';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { dayLabel } from '../lib/format';
import { useApply } from '../ui/apply';
import { useUpdate } from '../updater/context';
import { DateField } from '../ui/DateField';
import { PlanSettings } from './PlanSettings';

export function Settings() {
  const state = useData();
  const { apply } = useApply();
  const update = useUpdate();
  const today = localClock().today;
  const [storeName, setStoreName] = useState(getSetting(state, 'store_name'));
  const [storePhone, setStorePhone] = useState(getSetting(state, 'store_phone'));
  const [storeAccount, setStoreAccount] = useState(getSetting(state, 'store_account'));
  const [storeBizNo, setStoreBizNo] = useState(getSetting(state, 'store_biz_no'));
  const [year, setYear] = useState(today.slice(0, 4));
  const [holDate, setHolDate] = useState('');
  const [holName, setHolName] = useState('');

  const set = (key: SettingKey, value: string, summary: string) =>
    apply([{ type: 'settings.update', key, value }], summary);

  const holidays = state.holidays
    .filter((h) => h.date.startsWith(year))
    .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <section className="page">
      <h2>설정</h2>

      <h3>가게 정보 (영수증에 나와요)</h3>
      <div className="form-grid">
        <label>
          가게 이름
          <input value={storeName} onChange={(e) => setStoreName(e.target.value)} />
        </label>
        <label>
          전화번호
          <input
            value={storePhone}
            inputMode="tel"
            onChange={(e) => setStorePhone(formatPhone(e.target.value))}
          />
        </label>
        <label>
          입금 계좌
          <input
            value={storeAccount}
            placeholder="예: 농협 000-0000-0000 (예금주 홍길동)"
            onChange={(e) => setStoreAccount(e.target.value)}
          />
        </label>
        <label>
          사업자등록번호 (거래명세서에 나와요)
          <input
            value={storeBizNo}
            inputMode="numeric"
            onChange={(e) => setStoreBizNo(formatBizNo(e.target.value))}
          />
        </label>
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={
            storeName === getSetting(state, 'store_name') &&
            storePhone === getSetting(state, 'store_phone') &&
            storeAccount === getSetting(state, 'store_account') &&
            storeBizNo === getSetting(state, 'store_biz_no')
          }
          onClick={() =>
            void apply(
              [
                { type: 'settings.update', key: 'store_name', value: storeName },
                { type: 'settings.update', key: 'store_phone', value: storePhone },
                { type: 'settings.update', key: 'store_account', value: storeAccount },
                { type: 'settings.update', key: 'store_biz_no', value: storeBizNo },
              ],
              '가게 정보 고침',
            )
          }
        >
          가게 정보 저장
        </button>
      </div>

      <PlanSettings />

      <h3>일하는 방식</h3>
      <div className="form-grid">
        <label>
          당일 변경 마감 시각
          <select
            value={getSetting(state, 'same_day_cutoff')}
            onChange={(e) =>
              void set('same_day_cutoff', e.target.value, `당일 마감 ${e.target.value}`)
            }
          >
            {['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <small>이 시각 전에 바꾸면 '오늘부터', 지나면 '내일부터'가 먼저 골라져요.</small>
        </label>
        <label>
          끝전 정리
          <select
            value={getSetting(state, 'rounding_unit')}
            onChange={(e) =>
              void set(
                'rounding_unit',
                e.target.value,
                e.target.value === '0' ? '끝전 정리 안 함' : `끝전 ${e.target.value}원 단위로 내림`,
              )
            }
          >
            <option value="0">정리 안 함</option>
            <option value="10">10원 단위 내림</option>
            <option value="100">100원 단위 내림</option>
            <option value="1000">1,000원 단위 내림</option>
          </select>
        </label>
        <label className="span2 check">
          <input
            type="checkbox"
            checked={getSetting(state, 'auto_lock') === '1'}
            onChange={(e) =>
              void set(
                'auto_lock',
                e.target.checked ? '1' : '0',
                e.target.checked ? '지난 날짜 보호 켬' : '지난 날짜 보호 끔',
              )
            }
          />
          지난 날짜 보호: 어제까지의 배달 내역이 바뀌면 한 번 더 물어보기
        </label>
      </div>

      <h3>공휴일</h3>
      <p className="muted">
        공휴일이라고 배달이 저절로 빠지지는 않아요. 월 표에서 "쉬나요?"라고 여쭤봐요.
      </p>
      <div className="inline">
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="연도">
          {[...new Set([today.slice(0, 4), ...state.holidays.map((h) => h.date.slice(0, 4))])]
            .sort()
            .map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
        </select>
      </div>
      <ul className="timeline">
        {holidays.map((h) => (
          <li key={h.date}>
            <span>
              {dayLabel(h.date)} {h.name}
              {h.source === 'manual' && <span className="badge">직접 넣음</span>}
            </span>
            <button
              className="small-btn"
              onClick={() =>
                void apply(
                  [{ type: 'holiday.clear', date: h.date }],
                  `${dayLabel(h.date, false)} 공휴일 지움`,
                )
              }
            >
              지우기
            </button>
          </li>
        ))}
        {holidays.length === 0 && <li className="muted">이 해의 공휴일이 없어요.</li>}
      </ul>
      <div className="inline">
        <DateField value={holDate} onChange={setHolDate} label="공휴일 날짜" />
        <input
          value={holName}
          placeholder="예: 임시공휴일"
          onChange={(e) => setHolName(e.target.value)}
          aria-label="공휴일 이름"
        />
        <button
          disabled={!holDate || !holName.trim()}
          onClick={() =>
            void apply(
              [{ type: 'holiday.set', date: holDate, name: holName }],
              `${dayLabel(holDate, false)} ${holName} 추가`,
            ).then((ok) => {
              if (ok) {
                setHolDate('');
                setHolName('');
              }
            })
          }
        >
          공휴일 추가
        </button>
      </div>

      <h3>정보</h3>
      <div className="inline">
        {update.version && <span>지금 버전 {update.version}</span>}
        <button onClick={update.checkNow} disabled={update.checking}>
          업데이트 확인
        </button>
      </div>
    </section>
  );
}
