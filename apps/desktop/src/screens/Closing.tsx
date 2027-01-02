/**
 * 마감·영수증 (UX.md): 확인할 것 → 추가금·할인 → 영수증 미리보기 → 발행.
 * 금액은 항상 명령 계층의 스냅샷(엔진 결과). 발행 직전에 자동 백업한다 (STORAGE_BACKUP).
 */
import type { Command, InvoiceSnapshot } from '@siwon/commands';
import { renderReceiptHtml } from '@siwon/receipt';
import { dates, type YM } from '@siwon/engine';
import { Check, CircleAlert, FileCheck2, FolderOpen, Printer, Search, Wallet } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { ChangeSummary } from '../components/ui/change-summary';
import { ChoiceList } from '../components/ui/choice-list';
import { DataTable, TableScroll, Td, Th, TotalTd } from '../components/ui/data-table';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { NoticeBar } from '../components/ui/notice-bar';
import { PageHead } from '../components/ui/page-head';
import { Segmented } from '../components/ui/segmented';
import { backupNow, openReceiptFolder, toBackendError } from '../data/backend';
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
import { RECEIPT_FONT_CSS } from '../lib/receiptExport';
import { AdjustmentEditor, adjustmentText } from '../ui/AdjustmentEditor';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';
import { Notice } from '../ui/Notice';
import { PrintDialog } from '../ui/PrintDialog';
import { ReceiptFrame } from '../ui/ReceiptFrame';

const signed = (n: number) => `${n > 0 ? '+' : '−'}${won(Math.abs(n))}`;

type StatusFilter = 'all' | 'todo' | 'issued';

const CHECK = 'm-0 size-5 shrink-0 cursor-pointer accent-zinc-950 disabled:cursor-default';

/** 상태 이름. 인원 미입력이 남은 곳은 발행 전이라도 따로 알린다 */
function statusOf(r: ClosingRow): { text: string; alert: boolean } {
  if (!r.invoice && r.missing.length > 0) return { text: '인원 미입력', alert: true };
  const version = r.invoice && r.invoice.version > 1 ? ` (정정 ${r.invoice.version})` : '';
  return { text: STATUS_TEXT[r.status] + version, alert: false };
}

/** 그 달 배달 수량 (발행했으면 발행본, 아니면 지금 계산) */
function quantityOf(r: ClosingRow): string {
  const snap = r.issued ?? r.current;
  if (!snap) return '';
  return `${snap.days.reduce((n, d) => n + d.quantity, 0)}${r.customer.unit_label}`;
}

interface Props {
  month: YM;
  /** 월 표의 그 칸을 열어 준다 (인원 미입력일 입력하러 가기) */
  onGoToCell: (customerId: number, date: string) => void;
  onGoPayments: () => void;
}

export function Closing({ month, onGoToCell, onGoPayments }: Props) {
  const state = useData();
  const { apply, notify } = useApply();
  const today = localClock().today;
  // 지금 시각은 발행 미리보기의 '발행일'에만 쓰인다. 날짜가 바뀔 때만 다시 계산한다
  const rows = useMemo(
    () => closingRows(state, month, { ...localClock(), today }),
    [state, month, today],
  );
  const sum = summarize(rows);
  const [openId, setOpenId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [issueOpen, setIssueOpen] = useState<ClosingRow[] | null>(null);
  const [correctId, setCorrectId] = useState<number | null>(null);
  const [adjustId, setAdjustId] = useState<number | null>(null);
  /** 출력에서 뺀 고객 (기본은 발행한 곳 모두 선택) */
  const [unselected, setUnselected] = useState<ReadonlySet<number>>(new Set());
  const [printing, setPrinting] = useState<InvoiceSnapshot[] | null>(null);
  const [saved, setSaved] = useState<{ path: string; text: string } | null>(null);
  const [allChecks, setAllChecks] = useState(false);

  const todo = rows.filter((r) => !r.invoice && r.status !== 'empty');
  const issuedRows = rows.filter((r) => r.invoice);
  const visible = rows
    .filter((r) => (filter === 'all' ? true : filter === 'issued' ? !!r.invoice : todo.includes(r)))
    .filter((r) => matchesCustomer(r.customer, query));
  const visiblePrintable = visible.filter((r) => r.issued);
  const byId = (id: number | null) => rows.find((r) => r.customer.id === id) ?? null;
  const printable = issuedRows.filter((r) => r.issued);
  const selected = printable.filter((r) => !unselected.has(r.customer.id));
  const selectedSnaps = selected.flatMap((r) => (r.issued ? [r.issued] : []));
  const toggle = (ids: number[], on: boolean) =>
    setUnselected((set) => {
      const next = new Set(set);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  const opened = byId(openId);
  const correcting = byId(correctId);
  const adjusting = byId(adjustId);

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
        ? `${targets[0]?.customer.name} ${monthLabel(month)} 영수증 발행`
        : `${monthLabel(month)} 영수증 ${targets.length}곳 발행`;
    if (await apply(commands, summary)) setIssueOpen(null);
  };

  /** 발행 전에 확인할 것: 고객별 한 줄 */
  const checks: { key: string; row: ClosingRow; text: string; date?: string }[] = rows.flatMap(
    (r) => [
      ...(!r.invoice && r.missing[0]
        ? [
            {
              key: `${r.customer.id}-miss`,
              row: r,
              text: `인원 미입력 ${r.missing.length}일 (${dayLabel(r.missing[0])}${r.missing.length > 1 ? '부터' : ''})`,
              date: r.missing[0],
            },
          ]
        : []),
      ...(r.error ? [{ key: `${r.customer.id}-err`, row: r, text: r.error }] : []),
      ...(r.status === 'changed'
        ? [{ key: `${r.customer.id}-chg`, row: r, text: '발행한 뒤 내용이 바뀌었어요' }]
        : []),
      ...r.warnings.map((w, i) => ({
        key: `${r.customer.id}-w${i}`,
        row: r,
        text: `${w.date ? `${dayLabel(w.date)}: ` : ''}${w.text}`,
      })),
    ],
  );
  const CHECKS_SHOWN = 3;
  const shownChecks = allChecks ? checks : checks.slice(0, CHECKS_SHOWN);
  const done = todo.length === 0 && issuedRows.length > 0;

  return (
    <div className="flex min-h-0 flex-col gap-5">
      <PageHead
        title="마감"
        meta={
          done
            ? `${monthLabel(month)} · 발행 완료`
            : `${monthLabel(month)} · 영수증 발행 전 ${todo.length}곳`
        }
      />

      {saved && (
        <NoticeBar
          icon={<Check size={18} aria-hidden />}
          action={
            <Button
              size="sm"
              onClick={() => void openReceiptFolder(saved.path).catch(() => undefined)}
            >
              <FolderOpen size={16} aria-hidden /> 폴더 열기
            </Button>
          }
        >
          PDF 저장 완료: {saved.text}
          <span className="block text-sm font-normal break-all text-zinc-600">{saved.path}</span>
        </NoticeBar>
      )}

      <div className="flex min-h-0 flex-wrap items-start gap-5">
        <Card className="flex min-h-0 min-w-0 flex-[2_1_560px] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3">
            <label className="flex h-11 min-w-48 flex-1 basis-56 items-center gap-2 rounded-lg border border-solid border-zinc-200 bg-white px-3 text-zinc-500 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-zinc-950 sm:max-w-72">
              <Search size={18} aria-hidden />
              <input
                type="search"
                className="w-full border-0 bg-transparent p-0 text-[15px] text-zinc-950 outline-none"
                value={query}
                placeholder="고객 검색"
                aria-label="고객 검색"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <Segmented
              label="발행 상태"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `전체 ${rows.length}` },
                { value: 'todo', label: `발행 전 ${todo.length}` },
                { value: 'issued', label: `발행 완료 ${issuedRows.length}` },
              ]}
            />
          </div>
          {visible.length === 0 ? (
            <p className="m-0 px-4 py-10 text-center text-zinc-600">
              {query ? `'${query}'에 맞는 고객이 없어요.` : '여기에 맞는 고객이 없어요.'}
            </p>
          ) : (
            <TableScroll className="max-h-[62vh] min-h-0">
              <DataTable className="min-w-[540px]">
                <thead>
                  <tr>
                    <Th>
                      <label className="flex cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          className={CHECK}
                          aria-label="출력할 영수증 전체 선택"
                          disabled={visiblePrintable.length === 0}
                          checked={
                            visiblePrintable.length > 0 &&
                            visiblePrintable.every((r) => !unselected.has(r.customer.id))
                          }
                          onChange={(e) =>
                            toggle(
                              visiblePrintable.map((r) => r.customer.id),
                              e.target.checked,
                            )
                          }
                        />
                        고객
                      </label>
                    </Th>
                    <Th className="text-right">수량</Th>
                    <Th className="text-right">금액</Th>
                    <Th>상태</Th>
                    <Th className="text-right">영수증</Th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const amount = r.issued?.draft.total ?? r.current?.draft.total;
                    const st = statusOf(r);
                    return (
                      <tr key={r.customer.id}>
                        <Td>
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              className={CHECK}
                              aria-label={`${r.customer.name} 영수증 출력 선택`}
                              disabled={!r.issued}
                              checked={!!r.issued && !unselected.has(r.customer.id)}
                              onChange={(e) => toggle([r.customer.id], e.target.checked)}
                            />
                            <div>
                              <div className="font-semibold">{r.customer.name}</div>
                              <div className="text-sm text-zinc-600">
                                {r.customer.type === 'company' ? '회사' : '가정'}
                              </div>
                            </div>
                          </div>
                        </Td>
                        <Td className="text-right whitespace-nowrap">{quantityOf(r)}</Td>
                        <Td className="text-right font-semibold whitespace-nowrap">
                          {amount === undefined ? '' : won(amount)}
                        </Td>
                        <Td>
                          <Badge alert={st.alert}>{st.text}</Badge>
                          {r.invoice && (
                            <div className="mt-0.5 text-[13px] text-zinc-600">
                              {dayLabel(r.invoice.issued_at.slice(0, 10), false)} 발행
                            </div>
                          )}
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex gap-1.5">
                            <Button
                              size="sm"
                              aria-label={`${r.customer.name} 영수증 ${r.invoice ? '보기' : '미리보기'}`}
                              onClick={() => setOpenId(r.customer.id)}
                            >
                              {r.invoice ? '보기' : '미리보기'}
                            </Button>
                            {r.invoice && (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`${r.customer.name} 영수증 정정`}
                                onClick={() => setCorrectId(r.customer.id)}
                              >
                                정정
                              </Button>
                            )}
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <TotalTd colSpan={2}>{monthLabel(month)} 청구 합계</TotalTd>
                    <TotalTd className="text-right whitespace-nowrap">
                      {won(sum.monthTotal)}
                    </TotalTd>
                    <TotalTd colSpan={2} />
                  </tr>
                </tfoot>
              </DataTable>
            </TableScroll>
          )}
        </Card>

        <Card className="min-w-0 flex-[1_1_300px]">
          <CardHeader
            title={done ? `발행 완료 ${issuedRows.length} / ${issuedRows.length}` : '발행 전 확인'}
          />
          <div className="flex flex-col gap-4 p-4">
            {!done && (
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {sum.blocked.length === 0 && <OkRow>인원 미입력 없음</OkRow>}
                {sum.errors.length === 0 && <OkRow>계산 안 되는 고객 없음</OkRow>}
              </ul>
            )}
            {checks.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-zinc-200">
                <ul className="m-0 max-h-72 list-none overflow-y-auto p-0">
                  {shownChecks.map((c) => (
                    <li
                      key={c.key}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-zinc-200 px-3 py-2.5 first:border-t-0"
                    >
                      <CircleAlert
                        size={18}
                        aria-hidden
                        className={c.date ? 'shrink-0 text-alert' : 'shrink-0 text-zinc-500'}
                      />
                      <div className="min-w-0 flex-1 basis-40 text-[15px]">
                        <div className="font-semibold">{c.row.customer.name}</div>
                        <div className="text-sm text-zinc-700">{c.text}</div>
                      </div>
                      {c.date !== undefined ? (
                        <Button size="sm" onClick={() => onGoToCell(c.row.customer.id, c.date!)}>
                          인원 입력
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            c.row.status === 'changed'
                              ? setCorrectId(c.row.customer.id)
                              : setOpenId(c.row.customer.id)
                          }
                        >
                          {c.row.status === 'changed' ? '정정' : '보기'}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {checks.length > CHECKS_SHOWN && (
                  <div className="border-t border-zinc-200 px-2 py-1.5">
                    <Button variant="ghost" size="sm" onClick={() => setAllChecks((v) => !v)}>
                      {allChecks ? '접기' : `${checks.length - CHECKS_SHOWN}건 더 보기`}
                    </Button>
                  </div>
                )}
              </div>
            )}
            <div
              className={
                done
                  ? 'flex items-baseline justify-between gap-3'
                  : 'flex items-baseline justify-between gap-3 border-t border-zinc-200 pt-3.5'
              }
            >
              <span className="text-[15px] text-zinc-700">청구 합계</span>
              <span className="text-xl font-bold">{won(sum.monthTotal)}</span>
            </div>
            {printable.length > 0 && (
              <div className="flex items-baseline justify-between gap-3 text-[15px]">
                <span className="text-zinc-700">출력할 영수증</span>
                <span className="font-semibold">
                  {selected.length}곳 <span className="text-zinc-600">/ {printable.length}곳</span>
                </span>
              </div>
            )}
            {!done && (
              <Button
                variant="primary"
                className="justify-center"
                disabled={sum.ready.length === 0}
                onClick={() => setIssueOpen(sum.ready)}
              >
                <FileCheck2 size={18} aria-hidden /> 영수증 {sum.ready.length}곳 발행
              </Button>
            )}
            {printable.length > 0 && (
              <Button
                variant={done ? 'primary' : 'outline'}
                className="justify-center"
                disabled={selected.length === 0}
                onClick={() => setPrinting(selectedSnaps)}
              >
                <Printer size={18} aria-hidden /> 영수증 출력 ({selected.length})
              </Button>
            )}
            {done && (
              <Button className="justify-center" onClick={onGoPayments}>
                <Wallet size={18} aria-hidden /> 수금으로 이동
              </Button>
            )}
            {!done && (
              <p className="m-0 text-[13px] text-zinc-600">
                발행 전에 확인 창이 열려요. 발행한 영수증은 수정되지 않고, 고칠 때는 다시 발행하거나
                다음 달에 정정해요.
              </p>
            )}
          </div>
        </Card>
      </div>

      {opened && (
        <ReceiptDialog
          key={`receipt-${opened.customer.id}`}
          row={opened}
          month={month}
          rows={visible.some((r) => r === opened) ? visible : rows}
          onSelect={setOpenId}
          onClose={() => setOpenId(null)}
          onIssue={() => setIssueOpen([opened])}
          onGoToCell={(date) => onGoToCell(opened.customer.id, date)}
          onCorrect={() => setCorrectId(opened.customer.id)}
          onAdjust={() => setAdjustId(opened.customer.id)}
          onPrint={() => opened.issued && setPrinting([opened.issued])}
        />
      )}
      {adjusting && (
        <Modal
          title="추가금·할인"
          subtitle={`${adjusting.customer.name} · ${monthLabel(month)}`}
          onClose={() => setAdjustId(null)}
          actions={<Button onClick={() => setAdjustId(null)}>닫기</Button>}
        >
          <AdjustmentEditor
            customer={adjusting.customer}
            month={month}
            locked={adjusting.invoice !== null}
          />
        </Modal>
      )}
      {issueOpen && (
        <IssueDialog
          month={month}
          targets={issueOpen}
          onOk={() => void issue(issueOpen)}
          onCancel={() => setIssueOpen(null)}
        />
      )}
      {correcting && (
        <CorrectDialog
          key={`correct-${correcting.customer.id}`}
          row={correcting}
          month={month}
          backup={backup}
          onClose={() => setCorrectId(null)}
        />
      )}
      {printing && (
        <PrintDialog
          month={month}
          snaps={printing}
          onClose={() => setPrinting(null)}
          onSaved={(path, text) => setSaved({ path, text })}
        />
      )}
    </div>
  );
}

function OkRow({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5 text-[15px]">
      <Check size={18} aria-hidden className="shrink-0 text-zinc-500" />
      {children}
    </li>
  );
}

/** 영수증 미리보기 창: 왼쪽에 종이, 오른쪽에 추가금·할인과 알림 */
function ReceiptDialog({
  row,
  month,
  rows,
  onSelect,
  onClose,
  onIssue,
  onGoToCell,
  onCorrect,
  onAdjust,
  onPrint,
}: {
  row: ClosingRow;
  month: YM;
  /** [영수증 선택]에 보일 고객들 */
  rows: ClosingRow[];
  onSelect: (customerId: number) => void;
  onClose: () => void;
  onIssue: () => void;
  onGoToCell: (date: string) => void;
  onCorrect: () => void;
  onAdjust: () => void;
  onPrint: () => void;
}) {
  const state = useData();
  const [show, setShow] = useState<'issued' | 'current'>('issued');
  const c = row.customer;
  const html =
    row.issued && (show === 'issued' || !row.current)
      ? renderReceiptHtml(row.issued, {}, RECEIPT_FONT_CSS)
      : row.current
        ? renderReceiptHtml(row.current, { preview: true }, RECEIPT_FONT_CSS)
        : null;
  const firstMissing = row.missing[0];
  const adjustments = state.adjustments
    .filter((a) => a.customer_id === c.id && a.month === month)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  const index = rows.findIndex((r) => r === row);
  const canIssue = row.status === 'ready' && firstMissing === undefined;

  return (
    <Modal
      title={row.invoice ? '영수증' : '영수증 미리보기'}
      subtitle={`${c.name} · ${monthLabel(month)}`}
      onClose={onClose}
      wide
      actions={
        <>
          {canIssue && (
            <Button variant="primary" onClick={onIssue}>
              이 고객만 발행
            </Button>
          )}
          {!row.invoice && firstMissing !== undefined && (
            <Button variant="primary" onClick={() => onGoToCell(firstMissing)}>
              인원 입력
            </Button>
          )}
          {row.invoice && (
            <Button variant={row.status === 'changed' ? 'primary' : 'outline'} onClick={onCorrect}>
              정정
            </Button>
          )}
          <Button onClick={onClose}>닫기</Button>
          {row.invoice && (
            <Button variant="ghost" className="mr-auto" onClick={onPrint}>
              <Printer size={18} aria-hidden /> 출력
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[1_1_380px] overflow-hidden rounded-lg border border-zinc-200 bg-white">
          {html ? (
            <ReceiptFrame html={html} title={`${c.name} 영수증`} />
          ) : (
            <p className="m-0 p-5 text-zinc-600">계산할 수 없어서 영수증을 만들 수 없어요.</p>
          )}
        </div>
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-4">
          {rows.length > 1 && (
            <Field label={`영수증 선택 (${index + 1} / ${rows.length})`}>
              <select
                className="h-11 w-full cursor-pointer rounded-lg border border-solid border-zinc-200 bg-white px-3 text-[15px] font-medium text-zinc-950"
                value={c.id}
                onChange={(e) => onSelect(Number(e.target.value))}
              >
                {rows.map((r) => (
                  <option key={r.customer.id} value={r.customer.id}>
                    {r.customer.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {row.error && <Notice>{row.error}</Notice>}
          {firstMissing !== undefined && (
            <Notice>
              인원 미입력 {row.missing.length}일 (
              {row.missing
                .slice(0, 5)
                .map((d) => dayLabel(d, false))
                .join(', ')}
              {row.missing.length > 5 ? ' …' : ''}). 미입력일은 0으로 계산돼요. 모두 입력해야{' '}
              {row.invoice ? '다시 발행' : '발행'}할 수 있어요. 주문이 없던 날은 0을 입력해 주세요.
            </Notice>
          )}
          {row.status === 'changed' && row.issued && row.current && (
            <>
              <Notice>
                발행한 뒤 내용이 바뀌었어요.{' '}
                {row.diff !== 0
                  ? `발행한 금액 ${won(row.issued.draft.total)} → 지금 ${won(row.current.draft.total)}`
                  : '금액은 같고 배달 날짜나 문구가 바뀌었어요.'}
              </Notice>
              <Field label="표시할 영수증" group>
                <Segmented
                  label="표시할 영수증"
                  className="self-start"
                  value={show}
                  onChange={setShow}
                  options={[
                    { value: 'issued', label: '발행한 영수증' },
                    { value: 'current', label: '지금 계산' },
                  ]}
                />
              </Field>
            </>
          )}
          {row.corrected !== 0 && row.status !== 'changed' && (
            <p className="m-0 text-sm text-zinc-700">
              바뀐 금액은 {monthLabel(addMonths(month, 1))} 영수증에 정정({signed(row.corrected)})
              으로 추가했어요.
            </p>
          )}

          <Field label="추가금·할인" group>
            <div className="overflow-hidden rounded-lg border border-zinc-200">
              {adjustments.length === 0 ? (
                <p className="m-0 px-3 py-2.5 text-[15px] text-zinc-600">없음</p>
              ) : (
                <ul className="m-0 max-h-44 list-none overflow-y-auto p-0">
                  {adjustments.map((a) => (
                    <li
                      key={a.id}
                      className="flex items-center justify-between gap-3 border-t border-zinc-200 px-3 py-2.5 text-[15px] first:border-t-0"
                    >
                      <span className="min-w-0">{a.public_label}</span>
                      <span className="font-semibold whitespace-nowrap">{adjustmentText(a)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="border-t border-zinc-200 px-1.5 py-1.5">
                <Button variant="ghost" size="sm" onClick={onAdjust}>
                  추가금·할인 수정
                </Button>
              </div>
            </div>
          </Field>

          {!row.invoice && (
            <p className="m-0 text-sm text-zinc-700">
              발행하면 영수증 금액이 고정돼요. 고칠 때는 다시 발행하거나 다음 달에 정정해요.
            </p>
          )}
        </div>
      </div>
    </Modal>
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
      title="영수증 발행"
      subtitle={
        one
          ? `${one.customer.name} · ${monthLabel(month)}`
          : `${monthLabel(month)} · ${targets.length}곳`
      }
      onClose={onCancel}
      actions={
        <>
          <Button variant="primary" onClick={onOk} data-autofocus>
            발행
          </Button>
          <Button onClick={onCancel}>취소</Button>
        </>
      }
    >
      <div className="flex items-baseline justify-between gap-4 rounded-lg bg-zinc-100 px-4 py-3">
        <span className="text-[15px] text-zinc-700">청구 합계</span>
        <strong className="text-xl">{won(total)}</strong>
      </div>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-[15px]">
        <li>발행하면 영수증 금액이 고정돼요.</li>
        <li>발행한 뒤 고칠 때는 [정정]에서 다시 발행하거나 다음 달에 정정해요.</li>
        <li>발행 직전에 자동으로 백업해요.</li>
      </ul>
      {early && (
        <Notice>
          아직 {monthLabel(month)}이 끝나지 않았어요({dayLabel(last)}까지). 남은 날의 배달도 지금
          정해진 대로 포함돼요.
        </Notice>
      )}
      {warned.length > 0 && (
        <Notice>
          확인할 것이 남은 고객이 있어요: {warned.map((r) => r.customer.name).join(', ')}
        </Notice>
      )}
    </Modal>
  );
}

type CorrectMode = 'reissue' | 'next' | 'void';

/** 영수증 정정: 다시 발행 / 다음 달에 정정 / 발행 취소를 한 창에서 선택 */
function CorrectDialog({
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
  const name = row.customer.name;
  const invoice = row.invoice;
  const nextMonth = addMonths(month, 1);
  /** 아직 다음 달에 반영하지 않은 금액 */
  const remaining = row.diff - row.corrected;
  const [mode, setMode] = useState<CorrectMode>('reissue');
  const [reason, setReason] = useState('');
  const needsReason = mode !== 'next';
  const ready = invoice !== null && (needsReason ? reason.trim() !== '' : remaining !== 0);

  const submit = async () => {
    if (!invoice || !ready) return;
    if (mode === 'next') {
      const ok = await apply(
        [
          {
            type: 'adjustment.add',
            customerId: row.customer.id,
            month: nextMonth,
            kind: 'amount',
            value: remaining,
            publicLabel: correctionLabel(month),
            internalMemo: `${monthLabel(month)} 발행 뒤 바뀐 금액`,
          },
        ],
        `${name} ${correctionLabel(month)} ${signed(remaining)} (다음 달)`,
      );
      if (ok) onClose();
      return;
    }
    if (!(await backup())) return;
    const ok =
      mode === 'reissue'
        ? await apply(
            [{ type: 'invoice.reissue', customerId: row.customer.id, month, reason }],
            `${name} ${monthLabel(month)} 영수증 다시 발행`,
          )
        : await apply(
            [{ type: 'invoice.void', invoiceId: invoice.id, reason }],
            `${name} ${monthLabel(month)} 영수증 발행 취소`,
          );
    if (ok) onClose();
  };

  const issuedTotal = row.issued?.draft.total;
  const currentTotal = row.current?.draft.total;

  return (
    <Modal
      title="영수증 정정"
      subtitle={`${name} · ${monthLabel(month)}`}
      onClose={onClose}
      actions={
        <>
          <Button variant="primary" disabled={!ready} onClick={() => void submit()}>
            {mode === 'reissue' ? '다시 발행' : mode === 'next' ? '다음 달에 정정' : '발행 취소'}
          </Button>
          <Button onClick={onClose}>닫기</Button>
        </>
      }
    >
      <Field label="바뀐 내용" group>
        <dl className="m-0 overflow-hidden rounded-lg border border-zinc-200">
          <Kv k="발행한 금액" v={issuedTotal === undefined ? '' : won(issuedTotal)} />
          <Kv
            k="지금 계산한 금액"
            v={currentTotal === undefined ? '계산 안 됨' : won(currentTotal)}
          />
          {row.corrected !== 0 && (
            <Kv k={`${monthLabel(nextMonth)}에 이미 정정한 금액`} v={signed(row.corrected)} />
          )}
        </dl>
        {row.status !== 'changed' && (
          <span className="text-sm text-zinc-600">발행한 뒤 바뀐 내용이 없어요.</span>
        )}
      </Field>

      <Field label="정정 방법" group>
        <ChoiceList<CorrectMode>
          label="정정 방법"
          name="correct-mode"
          value={mode}
          onChange={setMode}
          options={[
            {
              value: 'reissue',
              label: '다시 발행',
              sub: `아직 고객에게 보내지 않았을 때 · 새 영수증에 "정정본 (v${(invoice?.version ?? 1) + 1})"이 표시되고 먼저 발행한 영수증은 무효가 돼요`,
            },
            {
              value: 'next',
              label: '다음 달에 정정',
              sub: `이미 고객에게 보냈을 때 · ${monthLabel(month)} 영수증은 그대로 두고 ${monthLabel(nextMonth)} 청구에 반영돼요`,
            },
            {
              value: 'void',
              label: '발행 취소',
              sub: '이 달 영수증을 무효로 하고 잔액에서도 빼요 · 나중에 다시 발행할 수 있어요',
            },
          ]}
        />
      </Field>

      {mode === 'next' && remaining === 0 && (
        <p className="m-0 text-[15px] text-zinc-600">다음 달에 정정할 금액이 없어요.</p>
      )}
      {needsReason && (
        <Field label="사유" hint="영수증에는 표시되지 않아요.">
          <Input
            value={reason}
            maxLength={200}
            placeholder="예: 12/9 배달 누락 반영"
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}

      {mode === 'reissue' && issuedTotal !== undefined && currentTotal !== undefined && (
        <ChangeSummary
          label={`${monthLabel(month)} 영수증 금액`}
          from={won(issuedTotal)}
          to={won(currentTotal)}
        />
      )}
      {mode === 'next' && remaining !== 0 && (
        <ChangeSummary
          label={`${monthLabel(nextMonth)} 청구에 "${correctionLabel(month)}"로 추가`}
          from="없음"
          to={signed(remaining)}
        />
      )}
      {mode === 'void' && issuedTotal !== undefined && (
        <ChangeSummary
          label={`${monthLabel(month)} 영수증`}
          from={won(issuedTotal)}
          to="발행 취소"
        />
      )}
    </Modal>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-t border-zinc-200 px-4 py-2.5 text-[15px] first:border-t-0">
      <dt className="text-zinc-600">{k}</dt>
      <dd className="m-0 text-right font-medium">{v}</dd>
    </div>
  );
}
