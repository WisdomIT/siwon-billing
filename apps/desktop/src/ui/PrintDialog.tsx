/**
 * 영수증 출력 창 (RECEIPT.md "여러 곳 출력"): 발행한 영수증만, 한 장에 1·2·4개, 인쇄 또는 PDF.
 * 금액은 발행본(스냅샷) 그대로이고 여기서 계산하지 않는다.
 */
import type { InvoiceSnapshot } from '@siwon/commands';
import {
  planSheets,
  receiptFileBase,
  receiptKind,
  renderReceiptHtml,
  renderSheetHtml,
  type PerSheet,
  type SheetPlan,
} from '@siwon/receipt';
import type { YM } from '@siwon/engine';
import { ChevronLeft, ChevronRight, CircleAlert, FileDown, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '../components/ui/button';
import { ChoiceList } from '../components/ui/choice-list';
import { Field } from '../components/ui/field';
import { Segmented } from '../components/ui/segmented';
import { saveReceiptFiles, toBackendError, type OutFile } from '../data/backend';
import { monthLabel } from '../lib/format';
import {
  clearPrint,
  measureReceipts,
  pdfOf,
  printImages,
  RECEIPT_FONT_CSS,
  renderSheets,
  type ReceiptMeasure,
} from '../lib/receiptExport';
import { useApply } from './apply';
import { Modal } from './Modal';
import { ReceiptFrame } from './ReceiptFrame';

type FileMode = 'one' | 'each';

interface Props {
  month: YM;
  /** 발행한 영수증 (출력할 순서대로) */
  snaps: InvoiceSnapshot[];
  onClose: () => void;
  /** PDF를 저장한 뒤: 폴더 경로와 알릴 글 */
  onSaved: (path: string, text: string) => void;
}

export function PrintDialog({ month, snaps, onClose, onSaved }: Props) {
  const { notify } = useApply();
  const statements = snaps.filter((s) => receiptKind(s) === 'statement').length;
  const receipts = snaps.length - statements;
  const only = snaps.length === 1 ? snaps[0] : undefined;
  // 거래명세서만 있으면 배치를 고를 것이 없다
  const canPack = receipts > 0;
  const [perSheet, setPerSheet] = useState<PerSheet>(receipts > 1 ? 4 : 1);
  const [fileMode, setFileMode] = useState<FileMode>('one');
  const [page, setPage] = useState(0);
  const [measures, setMeasures] = useState<ReceiptMeasure[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void measureReceipts(snaps).then((m) => {
      if (alive) setMeasures(m);
    });
    return () => {
      alive = false;
    };
  }, [snaps]);
  // 창을 닫으면 인쇄용으로 붙여 둔 것도 치운다
  useEffect(() => clearPrint, []);

  const plan = useMemo(() => {
    const index = new Map(snaps.map((s, i) => [s, i]));
    const fits = (s: InvoiceSnapshot) => {
      const m = measures?.[index.get(s) ?? -1];
      if (!m) return false;
      return perSheet === 2 ? m.half : m.quarter;
    };
    const result = planSheets(snaps, canPack ? perSheet : 1, fits);
    const a4 = result.sheets.reduce(
      (n, sh) => n + (sh.kind === 'multi' ? 1 : (measures?.[index.get(sh.snap) ?? -1]?.pages ?? 1)),
      0,
    );
    return { ...result, a4 };
  }, [snaps, measures, perSheet, canPack]);

  const sheets = plan.sheets;
  const current = sheets[Math.min(page, sheets.length - 1)];
  const busy = progress !== null || measures === null;

  const failed = (e: unknown, fallback: string) =>
    notify(
      typeof e === 'object' && e !== null && 'code' in e ? toBackendError(e).message : fallback,
      'error',
    );

  const print = async () => {
    setProgress({ done: 0, total: sheets.length });
    try {
      const images = await renderSheets(sheets, (done, total) => setProgress({ done, total }));
      await printImages(images);
    } catch (e) {
      failed(e, '인쇄 창을 열지 못했어요. 앱을 종료한 뒤 다시 실행해 주세요.');
    } finally {
      setProgress(null);
    }
  };

  const savePdf = async () => {
    const each = fileMode === 'each' && !only;
    // 고객별 파일은 한 곳이 한 파일이라 한 장에 1개로 만든다
    const target: SheetPlan[] = each ? snaps.map((snap) => ({ kind: 'single', snap })) : sheets;
    setProgress({ done: 0, total: target.length });
    try {
      const images = await renderSheets(target, (done, total) => setProgress({ done, total }));
      const files: OutFile[] = [];
      if (each) {
        for (const [i, snap] of snaps.entries()) {
          const image = images[i];
          if (!image) continue;
          const base = receiptFileBase(snap);
          files.push({ name: `${base}.pdf`, data: await pdfOf([image], base) });
        }
      } else {
        const base = only ? receiptFileBase(only) : `${month}_영수증_${snaps.length}곳`;
        files.push({ name: `${base}.pdf`, data: await pdfOf(images, base) });
      }
      const path = await saveReceiptFiles(month, files);
      const first = files[0]?.name ?? '';
      onSaved(path, files.length === 1 ? first : `${first} 외 ${files.length - 1}개`);
      onClose();
    } catch (e) {
      failed(e, 'PDF를 저장하지 못했어요. 앱을 종료한 뒤 다시 실행해 주세요.');
      setProgress(null);
    }
  };

  const html = !current
    ? null
    : current.kind === 'single'
      ? renderReceiptHtml(current.snap, {}, RECEIPT_FONT_CSS)
      : renderSheetHtml(current.snaps, current.perSheet, RECEIPT_FONT_CSS);

  const kinds = [
    receipts > 0 ? `영수증 ${receipts}곳` : '',
    statements > 0 ? `거래명세서 ${statements}곳` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const notes = [
    canPack && perSheet > 1 && statements > 0
      ? `거래명세서 ${statements}곳은 날짜별 표가 있어 한 장에 1곳씩 출력해요.`
      : '',
    plan.tooLong > 0
      ? `내용이 길어 칸에 들어가지 않는 영수증 ${plan.tooLong}곳은 한 장에 1개로 출력해요.`
      : '',
  ].filter(Boolean);

  return (
    <Modal
      title="영수증 출력"
      subtitle={`${monthLabel(month)} · ${only ? only.customer.name : kinds} · A4 ${plan.a4}장`}
      onClose={busy && progress ? () => undefined : onClose}
      wide
      actions={
        <>
          <Button
            variant="primary"
            disabled={busy || sheets.length === 0}
            onClick={() => void print()}
          >
            <Printer size={18} aria-hidden /> 인쇄
          </Button>
          <Button disabled={busy || sheets.length === 0} onClick={() => void savePdf()}>
            <FileDown size={18} aria-hidden /> PDF로 저장
          </Button>
          <Button
            variant="ghost"
            className="mr-auto"
            disabled={progress !== null}
            onClick={onClose}
          >
            닫기
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-5">
          <Field label="출력 대상" group>
            <div className="rounded-lg border border-solid border-zinc-200 px-3.5 py-2.5 text-[15px]">
              <div className="font-semibold">
                {only
                  ? `${only.customer.name} · ${receiptKind(only) === 'statement' ? '거래명세서' : '영수증'}`
                  : `선택한 고객 ${snaps.length}곳`}
              </div>
              {!only && (
                <div className="mt-0.5 line-clamp-2 text-sm text-zinc-600">
                  {snaps.map((s) => s.customer.name).join(', ')}
                </div>
              )}
            </div>
          </Field>

          <Field
            label="한 장에"
            hint={
              !canPack
                ? '거래명세서는 한 장에 1곳씩 출력해요.'
                : perSheet > 1
                  ? 'A4 세로 · 점선을 따라 잘라요.'
                  : 'A4 세로'
            }
            group
          >
            {canPack ? (
              <Segmented
                label="한 장에"
                className="self-start"
                value={String(perSheet)}
                onChange={(v) => {
                  setPerSheet(Number(v) as PerSheet);
                  setPage(0);
                }}
                options={[
                  { value: '1', label: '1개' },
                  { value: '2', label: '2개' },
                  { value: '4', label: '4개' },
                ]}
              />
            ) : (
              <span className="text-[15px] font-semibold">1곳</span>
            )}
          </Field>

          {!only && (
            <Field label="PDF 파일" group>
              <ChoiceList<FileMode>
                label="PDF 파일"
                name="print-file-mode"
                value={fileMode}
                onChange={setFileMode}
                options={[
                  {
                    value: 'one',
                    label: '한 파일로 저장',
                    sub: `${month}_영수증_${snaps.length}곳.pdf`,
                  },
                  {
                    value: 'each',
                    label: '고객별로 따로 저장',
                    sub: `파일 ${snaps.length}개 · 한 장에 1곳씩`,
                  },
                ]}
              />
            </Field>
          )}

          {notes.map((n) => (
            <p key={n} className="m-0 flex gap-2 text-sm text-zinc-700">
              <CircleAlert size={18} aria-hidden className="mt-px shrink-0 text-zinc-500" />
              {n}
            </p>
          ))}
          {progress && (
            <div role="status" className="flex flex-col gap-1.5 text-sm text-zinc-700">
              영수증을 준비하는 중이에요. {progress.done} / {progress.total}
              <progress
                value={progress.done}
                max={progress.total}
                className="h-2 w-full accent-zinc-950"
              />
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-[1_1_340px] flex-col items-center gap-3">
          <div className="aspect-[720/1018] w-[min(100%,400px,44vh)] overflow-y-auto border border-solid border-zinc-300 bg-white shadow-md [&>.receipt-box]:rounded-none [&>.receipt-box]:border-0 [&>.receipt-box]:shadow-none">
            {html ? (
              <ReceiptFrame html={html} title={`종이 미리보기 ${page + 1}쪽`} />
            ) : (
              <p className="m-0 p-6 text-center text-zinc-600">출력할 영수증이 없어요.</p>
            )}
          </div>
          {sheets.length > 1 && (
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                aria-label="이전 쪽"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft size={18} aria-hidden />
              </Button>
              <span className="min-w-16 text-center text-[15px] font-semibold">
                {page + 1} / {sheets.length}쪽
              </span>
              <Button
                size="sm"
                aria-label="다음 쪽"
                disabled={page >= sheets.length - 1}
                onClick={() => setPage((p) => Math.min(sheets.length - 1, p + 1))}
              >
                <ChevronRight size={18} aria-hidden />
              </Button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
