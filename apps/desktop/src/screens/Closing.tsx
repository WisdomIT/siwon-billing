/**
 * 마감·영수증 (UX.md): 확인할 것 → 추가금·할인 → 영수증 미리보기 → 발행.
 * 금액은 항상 명령 계층의 스냅샷(엔진 결과). 발행 직전에 자동 백업한다 (STORAGE_BACKUP).
 */
import type { Command, InvoiceSnapshot } from '@siwon/commands';
import { renderReceiptHtml } from '@siwon/receipt';
import { dates, type YM } from '@siwon/engine';
import {
  Download,
  FileCheck2,
  FileDown,
  FolderOpen,
  PencilLine,
  RotateCcw,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { backupNow, openReceiptFolder, saveReceiptFiles, toBackendError } from '../data/backend';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import { matchesCustomer } from './Customers';
import {
  closingRows,
  correctionLabel,
  STATUS_TEXT,
  summarize,
  type ClosingRow,
} from '../lib/closing';
import { addMonths, dayLabel, monthLabel, won } from '../lib/format';
import { filesForMonth, filesForOne, RECEIPT_FONT_CSS } from '../lib/receiptExport';
import { AdjustmentEditor } from '../ui/AdjustmentEditor';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { Notice } from '../ui/Notice';
import { ReceiptFrame } from '../ui/ReceiptFrame';

const signed = (n: number) => `${n > 0 ? '+' : '−'}${won(Math.abs(n))}`;

interface Props {
  month: YM;
  /** 월 표의 그 칸을 열어 준다 (인분을 안 적은 날 적으러 가기) */
  onGoToCell: (customerId: number, date: string) => void;
}

export function Closing({ month, onGoToCell }: Props) {
  const state = useData();
  const { apply, notify } = useApply();
  const today = localClock().today;
  // 지금 시각은 발행 미리보기의 '발행일'에만 쓰인다. 날짜가 바뀔 때만 다시 계산한다
  const rows = useMemo(
    () => closingRows(state, month, { ...localClock(), today }),
    [state, month, today],
  );
  const sum = summarize(rows);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [issueOpen, setIssueOpen] = useState<ClosingRow[] | null>(null);
  const [reissue, setReissue] = useState<ClosingRow | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [saved, setSaved] = useState<{ path: string; text: string } | null>(null);
  const issuedSnaps = rows.flatMap((r) => (r.issued ? [r.issued] : []));

  const visible = rows.filter((r) => matchesCustomer(r.customer, query));
  const selected = rows.find((r) => r.customer.id === selectedId) ?? visible[0] ?? null;

  /** 발행 직전 백업. 실패하면 발행하지 않는다 */
  const backup = async (): Promise<boolean> => {
    try {
      await backupNow(`pre-issue-${month}`);
      return true;
    } catch (e) {
      notify(
        `발행 전에 백업을 만들지 못해서 발행하지 않았어요. ${toBackendError(e).message}`,
        'error',
      );
      return false;
    }
  };

  const issue = async (targets: ClosingRow[]) => {
    if (!(await backup())) return;
    const commands: Command[] = targets.map((r) => ({
      type: 'invoice.issue',
      customerId: r.customer.id,
      month,
    }));
    const summary =
      targets.length === 1
        ? `${targets[0]?.customer.name} ${monthLabel(month)} 청구서 발행`
        : `${monthLabel(month)} 청구서 ${targets.length}곳 발행`;
    if (await apply(commands, summary)) setIssueOpen(null);
  };

  /** 발행본만 파일로 만든다(미리보기는 저장하지 않음) */
  const saveFiles = async (
    make: () => Promise<{ name: string; data: Uint8Array }[]>,
    text: string,
  ) => {
    setSaved(null);
    setProgress({ done: 0, total: 1 });
    try {
      const files = await make();
      const path = await saveReceiptFiles(month, files);
      setSaved({ path, text: `${text} (${files.length}개 파일)` });
      notify(`영수증 파일을 만들었어요: ${text}`);
    } catch (e) {
      notify(
        typeof e === 'object' && e !== null && 'code' in e
          ? toBackendError(e).message
          : '영수증 파일을 만들지 못했어요. 앱을 껐다가 다시 열어 주세요.',
        'error',
      );
    } finally {
      setProgress(null);
    }
  };

  const saveOne = (snap: InvoiceSnapshot) =>
    void saveFiles(() => filesForOne(snap), `${snap.customer.name} ${monthLabel(month)}`);

  const saveMonth = () =>
    void saveFiles(
      () => filesForMonth(month, issuedSnaps, (done, total) => setProgress({ done, total })),
      `${monthLabel(month)} ${issuedSnaps.length}곳`,
    );

  const correctNextMonth = (r: ClosingRow) => {
    const value = r.diff - r.corrected;
    void apply(
      [
        {
          type: 'adjustment.add',
          customerId: r.customer.id,
          month: addMonths(month, 1),
          kind: 'amount',
          value,
          publicLabel: correctionLabel(month),
          internalMemo: `${monthLabel(month)} 발행 뒤 바뀐 금액`,
        },
      ],
      `${r.customer.name} ${correctionLabel(month)} ${signed(value)} (다음 달)`,
    );
  };

  return (
    <section className="page wide closing">
      <div className="page-head">
        <h2>{monthLabel(month)} 마감</h2>
        <p className="muted">
          발행함 {sum.issuedCount}곳 · 발행 전 {sum.ready.length}곳
          {sum.blocked.length > 0 ? ` · 인분 안 적은 곳 ${sum.blocked.length}곳` : ''} · 이 달 청구
          합계 {won(sum.monthTotal)}
        </p>
        <button
          className="primary"
          disabled={sum.ready.length === 0}
          onClick={() => setIssueOpen(sum.ready)}
        >
          <FileCheck2 size={20} aria-hidden />
          {sum.ready.length > 0 ? `발행 전 ${sum.ready.length}곳 모두 발행` : '모두 발행했어요'}
        </button>
        <button disabled={issuedSnaps.length === 0} onClick={saveMonth}>
          <FileDown size={20} aria-hidden /> 영수증 파일 만들기 ({issuedSnaps.length}곳)
        </button>
      </div>

      {saved && (
        <div className="saved-bar" role="status">
          <span>
            저장했어요: {saved.text}
            <br />
            <small className="muted">{saved.path}</small>
          </span>
          <button onClick={() => void openReceiptFolder(saved.path).catch(() => undefined)}>
            <FolderOpen size={18} aria-hidden /> 폴더 열기
          </button>
        </div>
      )}

      {(sum.warningCount > 0 ||
        sum.errors.length > 0 ||
        sum.changed.length > 0 ||
        sum.blocked.length > 0) && (
        <div className="check-box">
          <h3>
            <TriangleAlert size={20} aria-hidden className="icon" /> 발행 전에 확인할 것
          </h3>
          <ul>
            {rows.flatMap((r) => [
              ...(!r.invoice && r.missing[0]
                ? [
                    <li key={`${r.customer.id}-miss`}>
                      <button className="link" onClick={() => setSelectedId(r.customer.id)}>
                        {r.customer.name}
                      </button>{' '}
                      인분을 안 적은 날이 {r.missing.length}일 있어요 ({dayLabel(r.missing[0])}
                      {r.missing.length > 1 ? '부터' : ''}). 다 적어야 발행할 수 있어요.{' '}
                      <button onClick={() => onGoToCell(r.customer.id, r.missing[0]!)}>
                        <PencilLine size={16} aria-hidden /> 적으러 가기
                      </button>
                    </li>,
                  ]
                : []),
              ...(r.error
                ? [
                    <li key={`${r.customer.id}-err`}>
                      <button className="link" onClick={() => setSelectedId(r.customer.id)}>
                        {r.customer.name}
                      </button>{' '}
                      {r.error}
                    </li>,
                  ]
                : []),
              ...(r.status === 'changed'
                ? [
                    <li key={`${r.customer.id}-chg`}>
                      <button className="link" onClick={() => setSelectedId(r.customer.id)}>
                        {r.customer.name}
                      </button>{' '}
                      발행한 뒤 내용이 바뀌었어요
                    </li>,
                  ]
                : []),
              ...r.warnings.map((w, i) => (
                <li key={`${r.customer.id}-w${i}`}>
                  <button className="link" onClick={() => setSelectedId(r.customer.id)}>
                    {r.customer.name}
                  </button>{' '}
                  {w.date ? `${dayLabel(w.date)}: ` : ''}
                  {w.text}
                </li>
              )),
            ])}
          </ul>
        </div>
      )}

      <div className="closing-grid">
        <aside className="closing-list">
          <label className="search">
            <Search size={18} aria-hidden />
            <input
              value={query}
              placeholder="고객 찾기"
              aria-label="고객 찾기"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <ul>
            {visible.map((r) => {
              const amount = r.issued?.draft.total ?? r.current?.draft.total;
              return (
                <li key={r.customer.id}>
                  <button
                    className={r.customer.id === selected?.customer.id ? 'on' : ''}
                    onClick={() => setSelectedId(r.customer.id)}
                  >
                    <span className="name">{r.customer.name}</span>
                    <span className="amount">{amount === undefined ? '' : won(amount)}</span>
                    <span className={`status st-${r.status}`}>
                      {!r.invoice && r.missing.length > 0 ? '인분 안 적음' : STATUS_TEXT[r.status]}
                      {r.invoice && r.invoice.version > 1 ? ` (정정 ${r.invoice.version})` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
            {visible.length === 0 && <li className="muted">찾는 고객이 없어요.</li>}
          </ul>
        </aside>

        {selected ? (
          <Detail
            key={selected.customer.id}
            row={selected}
            month={month}
            onIssue={() => setIssueOpen([selected])}
            onGoToCell={(date) => onGoToCell(selected.customer.id, date)}
            onReissue={() => setReissue(selected)}
            onCorrect={() => correctNextMonth(selected)}
            onSave={() => selected.issued && saveOne(selected.issued)}
          />
        ) : (
          <p className="muted">이 달에 볼 고객이 없어요.</p>
        )}
      </div>

      {issueOpen && (
        <IssueDialog
          month={month}
          targets={issueOpen}
          onOk={() => void issue(issueOpen)}
          onCancel={() => setIssueOpen(null)}
        />
      )}
      {progress && (
        <Modal title="영수증 파일 만드는 중" onClose={() => undefined}>
          <p>
            잠시만 기다려 주세요… {progress.total > 1 && `${progress.done} / ${progress.total}`}
          </p>
          <progress value={progress.done} max={progress.total} className="progress" />
        </Modal>
      )}
      {reissue && (
        <ReissueDialog
          row={reissue}
          month={month}
          backup={backup}
          onClose={() => setReissue(null)}
        />
      )}
    </section>
  );
}

function Detail({
  row,
  month,
  onIssue,
  onGoToCell,
  onReissue,
  onCorrect,
  onSave,
}: {
  row: ClosingRow;
  month: YM;
  onIssue: () => void;
  onGoToCell: (date: string) => void;
  onReissue: () => void;
  onCorrect: () => void;
  onSave: () => void;
}) {
  const [show, setShow] = useState<'issued' | 'current'>('issued');
  const c = row.customer;
  const html =
    row.issued && (show === 'issued' || !row.current)
      ? renderReceiptHtml(row.issued, {}, RECEIPT_FONT_CSS)
      : row.current
        ? renderReceiptHtml(row.current, { preview: true }, RECEIPT_FONT_CSS)
        : null;
  const remaining = row.diff - row.corrected;
  const firstMissing = row.missing[0];

  return (
    <div className="closing-detail">
      <div className="detail-head">
        <h3>{c.name}</h3>
        <span className={`status st-${row.status}`}>{STATUS_TEXT[row.status]}</span>
        <span className="spacer" />
        {row.status === 'ready' && firstMissing === undefined && (
          <button onClick={onIssue}>
            <FileCheck2 size={20} aria-hidden /> 이 집만 발행
          </button>
        )}
        {!row.invoice && firstMissing !== undefined && (
          <button className="primary" onClick={() => onGoToCell(firstMissing)}>
            <PencilLine size={20} aria-hidden /> 인분 적으러 가기
          </button>
        )}
        {row.invoice && (
          <>
            <button onClick={onSave}>
              <Download size={18} aria-hidden /> 파일로 저장
            </button>
            <button onClick={onReissue}>
              <RotateCcw size={18} aria-hidden /> 다시 발행
            </button>
          </>
        )}
      </div>

      {row.error && <p className="error">{row.error}</p>}
      {firstMissing !== undefined && (
        <Notice>
          인분을 안 적은 날이 {row.missing.length}일 있어요 (
          {row.missing
            .slice(0, 5)
            .map((d) => dayLabel(d, false))
            .join(', ')}
          {row.missing.length > 5 ? ' …' : ''}). 안 적은 날은 0인분으로 계산돼요. 다 적어야{' '}
          {row.invoice ? '다시 발행' : '발행'}할 수 있어요. 주문이 없던 날은 그 칸을 눌러 0으로 두면
          돼요.
        </Notice>
      )}

      {row.status === 'changed' && row.issued && row.current && (
        <div className="changed-box">
          <Notice>
            발행한 뒤 내용이 바뀌었어요.{' '}
            {row.diff !== 0
              ? `발행한 금액 ${won(row.issued.draft.total)} → 지금 ${won(row.current.draft.total)}`
              : '금액은 같고 배달 날짜나 문구가 바뀌었어요.'}
          </Notice>
          <p className="muted">
            아직 고객에게 안 보냈으면 <strong>다시 발행</strong>, 이미 보냈으면{' '}
            <strong>다음 달에 정정</strong>하세요.
          </p>
          <div className="row-actions">
            <button onClick={onReissue}>
              <RotateCcw size={18} aria-hidden /> 다시 발행
            </button>
            {remaining !== 0 && (
              <button onClick={onCorrect}>다음 달에 정정 ({signed(remaining)})</button>
            )}
          </div>
        </div>
      )}
      {row.corrected !== 0 && row.status !== 'changed' && (
        <p className="muted">
          바뀐 금액은 {monthLabel(addMonths(month, 1))} 청구서에 정정({signed(row.corrected)})으로
          넣었어요.
        </p>
      )}

      <h4>추가금·할인</h4>
      <AdjustmentEditor customer={c} month={month} locked={row.invoice !== null} />

      <div className="receipt-head">
        <h4>{row.issued ? '영수증' : '영수증 미리보기'}</h4>
        {row.issued && row.status === 'changed' && (
          <div className="segmented" role="group" aria-label="볼 영수증">
            <button className={show === 'issued' ? 'on' : ''} onClick={() => setShow('issued')}>
              발행한 것
            </button>
            <button className={show === 'current' ? 'on' : ''} onClick={() => setShow('current')}>
              지금 계산
            </button>
          </div>
        )}
      </div>
      {html ? (
        <ReceiptFrame html={html} title={`${c.name} 영수증`} />
      ) : (
        <p className="muted">계산할 수 없어서 영수증을 만들 수 없어요.</p>
      )}
    </div>
  );
}

function IssueDialog({
  month,
  targets,
  onOk,
  onCancel,
}: {
  month: YM;
  targets: ClosingRow[];
  onOk: () => void;
  onCancel: () => void;
}) {
  const total = targets.reduce((n, r) => n + (r.current?.draft.total ?? 0), 0);
  const warned = targets.filter((r) => r.warnings.length > 0);
  const one = targets.length === 1 ? targets[0] : undefined;
  const { last } = dates.monthRange(month);
  const early = localClock().today < last;
  return (
    <Modal
      title={
        one
          ? `${one.customer.name} ${monthLabel(month)} 청구서 발행`
          : `${monthLabel(month)} 청구서 발행`
      }
      onClose={onCancel}
      actions={
        <>
          <button className="primary" onClick={onOk} data-autofocus>
            발행
          </button>
          <button onClick={onCancel}>취소</button>
        </>
      }
    >
      <p>
        {one ? '' : `${targets.length}곳, `}청구 합계 <strong>{won(total)}</strong>을 발행해요.
      </p>
      <ul className="impact-list">
        <li>발행하면 영수증 금액이 그대로 고정돼요.</li>
        <li>발행한 뒤 고칠 일이 생기면 [다시 발행]이나 [다음 달에 정정]을 쓰면 돼요.</li>
        <li>발행 직전에 자동으로 백업해요.</li>
      </ul>
      {early && (
        <Notice>
          아직 {monthLabel(month)}이 끝나지 않았어요({dayLabel(last)}까지). 남은 날의 배달도 지금
          정해진 대로 들어가요.
        </Notice>
      )}
      {warned.length > 0 && (
        <Notice>
          확인할 것이 남은 곳이 있어요: {warned.map((r) => r.customer.name).join(', ')}
        </Notice>
      )}
    </Modal>
  );
}

function ReissueDialog({
  row,
  month,
  backup,
  onClose,
}: {
  row: ClosingRow;
  month: YM;
  backup: () => Promise<boolean>;
  onClose: () => void;
}) {
  const { apply } = useApply();
  const [mode, setMode] = useState<'reissue' | 'void'>('reissue');
  const [reason, setReason] = useState('');
  const name = row.customer.name;
  const invoice = row.invoice;

  const submit = async () => {
    if (!invoice || !reason.trim()) return;
    if (!(await backup())) return;
    const ok =
      mode === 'reissue'
        ? await apply(
            [{ type: 'invoice.reissue', customerId: row.customer.id, month, reason }],
            `${name} ${monthLabel(month)} 청구서 다시 발행`,
          )
        : await apply(
            [{ type: 'invoice.void', invoiceId: invoice.id, reason }],
            `${name} ${monthLabel(month)} 청구서 없앰`,
          );
    if (ok) onClose();
  };

  return (
    <Modal
      title={`${name} ${monthLabel(month)} 청구서 고치기`}
      onClose={onClose}
      actions={
        <>
          <button className="primary" disabled={!reason.trim()} onClick={() => void submit()}>
            {mode === 'reissue' ? '다시 발행' : '청구서 없애기'}
          </button>
          <button onClick={onClose}>취소</button>
        </>
      }
    >
      <div className="segmented big" role="group" aria-label="어떻게 고칠까요">
        <button className={mode === 'reissue' ? 'on' : ''} onClick={() => setMode('reissue')}>
          지금 내용으로 다시 발행
        </button>
        <button className={mode === 'void' ? 'on' : ''} onClick={() => setMode('void')}>
          이 달 청구서 없애기
        </button>
      </div>
      <p className="muted">
        {mode === 'reissue'
          ? `새 영수증에는 '정정본 (v${(invoice?.version ?? 1) + 1})'이 찍혀요. 먼저 보낸 영수증은 무효가 돼요.`
          : '이 달 청구서를 무효로 해요. 잔액에서도 빠져요. 나중에 다시 발행할 수 있어요.'}
      </p>
      {row.current && row.issued && mode === 'reissue' && (
        <p>
          {won(row.issued.draft.total)} → <strong>{won(row.current.draft.total)}</strong>
        </p>
      )}
      <label className="block-label">
        이유 (화면에만 보여요)
        <input
          value={reason}
          maxLength={200}
          placeholder="예: 12/9 배달 빠진 것 반영"
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </Modal>
  );
}
