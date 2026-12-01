/** 설정: 가게 정보 · 기본 단가 · 마감 시각 · 끝전 · 지난 날짜 보호 · 공휴일 */
import { getSetting, type SettingKey } from '@siwon/commands';
import { useState } from 'react';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { priceOn } from '../lib/prices';
import { dayLabel, won } from '../lib/format';
import { useApply } from '../ui/apply';
import { useUpdate } from '../updater/context';
import { defaultStartDate, StartDatePicker } from '../ui/StartDatePicker';

export function Settings() {
  const state = useData();
  const { apply } = useApply();
  const update = useUpdate();
  const today = localClock().today;
  const [storeName, setStoreName] = useState(getSetting(state, 'store_name'));
  const [storePhone, setStorePhone] = useState(getSetting(state, 'store_phone'));
  const [newPrice, setNewPrice] = useState('');
  const [priceFrom, setPriceFrom] = useState(() => defaultStartDate(state));
  const [year, setYear] = useState(today.slice(0, 4));
  const [holDate, setHolDate] = useState('');
  const [holName, setHolName] = useState('');

  const price = priceOn(state, today);

  const set = (key: SettingKey, value: string, summary: string) =>
    apply([{ type: 'settings.update', key, value }], summary);

  const prices = [...state.store_price_versions].sort(
    (a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_seq - a.created_seq,
  );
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
          <input value={storePhone} onChange={(e) => setStorePhone(e.target.value)} />
        </label>
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={
            storeName === getSetting(state, 'store_name') &&
            storePhone === getSetting(state, 'store_phone')
          }
          onClick={() =>
            void apply(
              [
                { type: 'settings.update', key: 'store_name', value: storeName },
                { type: 'settings.update', key: 'store_phone', value: storePhone },
              ],
              '가게 정보 고침',
            )
          }
        >
          가게 정보 저장
        </button>
      </div>

      <h3>가게 기본 단가</h3>
      <p>
        지금 <strong>{price === null ? '정해지지 않음' : won(price)}</strong>
        <span className="muted"> (고객마다 따로 정한 가격은 그대로예요)</span>
      </p>
      <ul className="timeline">
        {prices.map((p) => (
          <li key={p.id}>
            <span>
              {p.effective_from <= '2000-01-01' ? '처음부터' : `${dayLabel(p.effective_from)}부터`}{' '}
              {won(p.unit_price)}
            </span>
          </li>
        ))}
      </ul>
      <div className="form-grid">
        <label>
          새 기본 단가 (원)
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
          />
        </label>
      </div>
      <StartDatePicker value={priceFrom} onChange={setPriceFrom} />
      <div className="actions">
        <button
          className="primary"
          disabled={newPrice.trim() === ''}
          onClick={() =>
            void apply(
              [
                {
                  type: 'price.addStoreVersion',
                  effectiveFrom: priceFrom,
                  unitPrice: Number(newPrice),
                },
              ],
              `${dayLabel(priceFrom, false)}부터 기본 단가 ${won(Number(newPrice))}`,
              { confirm: true },
            ).then((ok) => ok && setNewPrice(''))
          }
        >
          기본 단가 바꾸기 (미리보기)
        </button>
      </div>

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
        <input
          type="date"
          value={holDate}
          onChange={(e) => setHolDate(e.target.value)}
          aria-label="공휴일 날짜"
        />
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
