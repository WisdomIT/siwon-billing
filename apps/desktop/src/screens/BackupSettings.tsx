/**
 * 설정 › 백업 (STORAGE_BACKUP.md): 자동 백업 목록, 백업 폴더, 백업 파일 만들기, 백업에서 복원.
 * 파일은 모두 Rust가 다룬다. 복원은 지금 데이터를 먼저 백업한 뒤 바꾸고 앱을 다시 시작한다.
 */
import { getSetting } from '@siwon/commands';
import { ChevronDown, CircleAlert, FileDown, FolderOpen } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { DataTable, TableScroll, Td, Th } from '../components/ui/data-table';
import {
  backupNow,
  dataSummary,
  exportBackup,
  inspectBackup,
  listBackups,
  openBackupFolder,
  pickBackupFile,
  pickBackupTarget,
  pickFolder,
  restartApp,
  restoreBackup,
  toBackendError,
} from '../data/backend';
import { localClock } from '../data/dataStore';
import { useData } from '../data/useData';
import {
  backupFileName,
  backupKeepLabel,
  backupReasonLabel,
  backupTimeLabel,
  type BackupList,
  type DataSummary,
} from '../lib/backups';
import { dayLabel, monthLabel } from '../lib/format';
import { useApply } from '../ui/apply';
import { Modal } from '../ui/Modal';

/** 처음에 보여 주는 백업 수. 그 뒤는 [이전 백업 더 보기] */
const PAGE = 10;

interface RestoreTarget {
  path: string;
  /** 창 제목 아래에 보여 줄 말 */
  label: string;
  now: DataSummary;
  after: DataSummary;
}

export function BackupSettings() {
  const state = useData();
  const { apply, notify } = useApply();
  const [list, setList] = useState<BackupList | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<RestoreTarget | null>(null);
  const customDir = getSetting(state, 'backup_dir');

  const reload = useCallback(
    () =>
      listBackups().then(
        (l) => {
          setList(l);
          setFailed(null);
        },
        (e: unknown) => setFailed(toBackendError(e).message),
      ),
    [],
  );
  // 백업 폴더를 바꾸면(실행 취소 포함) 그 폴더의 목록을 다시 읽는다
  useEffect(() => {
    let alive = true;
    void listBackups().then(
      (l) => {
        if (!alive) return;
        setList(l);
        setFailed(null);
      },
      (e: unknown) => {
        if (alive) setFailed(toBackendError(e).message);
      },
    );
    return () => {
      alive = false;
    };
  }, [customDir]);

  const fail = (e: unknown) => notify(toBackendError(e).message, 'error');

  /** 한 번에 하나만: 파일을 다루는 동안 단추를 잠근다 */
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const changeFolder = () =>
    run(async () => {
      const dir = await pickFolder('백업 폴더 선택');
      if (!dir || dir === list?.dir) return;
      await apply([{ type: 'settings.update', key: 'backup_dir', value: dir }], '백업 폴더 변경');
    });

  const resetFolder = () =>
    run(async () => {
      await apply(
        [{ type: 'settings.update', key: 'backup_dir', value: '' }],
        '백업 폴더를 기본 폴더로 변경',
      );
    });

  const backup = () =>
    run(async () => {
      await backupNow('manual');
      await reload();
      notify('백업했어요. 자동 백업 목록 맨 위에 있어요.');
    });

  const exportFile = () =>
    run(async () => {
      const path = await pickBackupTarget(backupFileName(localClock().today));
      if (!path) return;
      await exportBackup(path.toLowerCase().endsWith('.db') ? path : `${path}.db`);
      notify('백업 파일을 만들었어요.');
    });

  const openRestore = (path: string, label: string) =>
    run(async () => {
      const [now, after] = await Promise.all([dataSummary(), inspectBackup(path)]);
      setTarget({ path, label, now, after });
    });

  const restoreFromFile = () =>
    run(async () => {
      const path = await pickBackupFile();
      if (path) {
        const [now, after] = await Promise.all([dataSummary(), inspectBackup(path)]);
        setTarget({ path, label: path.split(/[\\/]/).pop() ?? path, now, after });
      }
    });

  const files = list?.files ?? [];

  return (
    <div className="flex min-h-0 flex-wrap items-start gap-5">
      <Card className="flex min-h-0 min-w-0 flex-[2_1_520px] flex-col overflow-hidden">
        <CardHeader
          title="자동 백업"
          meta={list ? <Badge>{files.length}개</Badge> : undefined}
          action={
            <Button size="sm" disabled={busy || !list} onClick={() => void backup()}>
              지금 백업
            </Button>
          }
        />
        {failed ? (
          <p className="m-0 flex items-start gap-2 px-4 py-8 text-zinc-700">
            <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-alert" />
            {failed}
          </p>
        ) : !list ? (
          <p className="m-0 px-4 py-10 text-center text-zinc-600">백업 목록을 불러오는 중이에요.</p>
        ) : files.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-zinc-600">
            이 폴더에는 아직 백업이 없어요. 앱을 시작할 때 하루에 한 번 자동으로 백업해요.
          </p>
        ) : (
          <>
            <TableScroll className="max-h-[56vh] min-h-0">
              <DataTable className="min-w-[520px]">
                <thead>
                  <tr>
                    <Th>만든 날짜</Th>
                    <Th>만든 이유</Th>
                    <Th>보관</Th>
                    <Th className="text-right">복원</Th>
                  </tr>
                </thead>
                <tbody>
                  {files.slice(0, shown).map((f) => (
                    <tr key={f.path}>
                      <Td className="font-semibold whitespace-nowrap">
                        {backupTimeLabel(f.createdAt)}
                      </Td>
                      <Td>{backupReasonLabel(f.reason)}</Td>
                      <Td className="whitespace-nowrap text-zinc-600">
                        {backupKeepLabel(f.reason)}
                      </Td>
                      <Td className="text-right">
                        <Button
                          size="sm"
                          disabled={busy}
                          aria-label={`${backupTimeLabel(f.createdAt)} 백업에서 복원`}
                          onClick={() =>
                            void openRestore(
                              f.path,
                              `${backupTimeLabel(f.createdAt)} · ${backupReasonLabel(f.reason)}`,
                            )
                          }
                        >
                          복원
                        </Button>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </TableScroll>
            {files.length > shown && (
              <div className="border-t border-solid border-zinc-200 px-4 py-2.5">
                <Button variant="ghost" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                  <ChevronDown size={16} aria-hidden /> 이전 백업 더 보기 ({files.length - shown}개)
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-5">
        <Card>
          <CardHeader
            title="백업 폴더"
            action={
              <Button size="sm" disabled={busy || !list} onClick={() => void changeFolder()}>
                폴더 변경
              </Button>
            }
          />
          <div className="flex flex-col gap-3 p-4">
            <div className="rounded-lg bg-zinc-100 px-3 py-2.5 text-sm break-all text-zinc-800">
              {list?.dir ?? '불러오는 중이에요.'}
            </div>
            <p className="m-0 text-sm text-zinc-600">
              구글 드라이브나 iCloud 폴더로 정하면 다른 곳에도 함께 보관돼요. 폴더를 바꿔도 먼저
              만든 백업은 이전 폴더에 그대로 있어요.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={!list}
                onClick={() => void openBackupFolder().catch(fail)}
              >
                <FolderOpen size={16} aria-hidden /> 폴더 열기
              </Button>
              {customDir && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void resetFolder()}
                >
                  기본 폴더 사용
                </Button>
              )}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="백업 파일" />
          <div className="flex flex-col gap-3 p-4">
            <Button
              variant="primary"
              className="justify-center"
              disabled={busy || !list}
              onClick={() => void exportFile()}
            >
              <FileDown size={18} aria-hidden /> 백업 파일 만들기
            </Button>
            <Button
              className="justify-center"
              disabled={busy || !list}
              onClick={() => void restoreFromFile()}
            >
              백업 파일에서 복원
            </Button>
            <p className="m-0 text-sm text-zinc-600">
              다른 컴퓨터로 옮길 때는 백업 파일을 만들어 가져간 뒤, 그 컴퓨터에서 복원해요.
            </p>
          </div>
        </Card>
      </div>

      {target && <RestoreDialog target={target} onClose={() => setTarget(null)} />}
    </div>
  );
}

function changeLabel(iso: string | null): string {
  return iso ? dayLabel(localClock(new Date(iso)).today) : '없음';
}

function SummaryColumn({
  title,
  summary,
  strong,
}: {
  title: string;
  summary: DataSummary;
  strong?: boolean;
}) {
  const rows: [string, string][] = [
    ['고객', `${summary.customers}곳`],
    ['마지막 발행', summary.lastInvoiceMonth ? monthLabel(summary.lastInvoiceMonth) : '없음'],
    ['마지막 변경', changeLabel(summary.lastChangeAt)],
  ];
  return (
    <div
      className={
        strong
          ? 'flex-1 overflow-hidden rounded-lg border-2 border-solid border-zinc-950'
          : 'flex-1 overflow-hidden rounded-lg border border-solid border-zinc-200'
      }
    >
      <div className="bg-zinc-100 px-3.5 py-2 text-sm font-semibold">{title}</div>
      <dl className="m-0 flex flex-col">
        {rows.map(([k, v]) => (
          <div
            key={k}
            className="flex items-baseline justify-between gap-3 border-t border-solid border-zinc-200 px-3.5 py-2.5 text-[15px]"
          >
            <dt className="text-zinc-600">{k}</dt>
            <dd className="m-0 font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function RestoreDialog({ target, onClose }: { target: RestoreTarget; onClose: () => void }) {
  const { notify } = useApply();
  const [working, setWorking] = useState(false);

  const restore = async () => {
    setWorking(true);
    try {
      await restoreBackup(target.path);
      await restartApp();
    } catch (e) {
      notify(toBackendError(e).message, 'error');
      setWorking(false);
    }
  };

  return (
    <Modal
      title="백업에서 복원"
      subtitle={target.label}
      onClose={working ? () => undefined : onClose}
      actions={
        <>
          <Button variant="primary" disabled={working} onClick={() => void restore()}>
            {working ? '복원하는 중' : '복원'}
          </Button>
          <Button disabled={working} onClick={onClose}>
            취소
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <SummaryColumn title="지금" summary={target.now} />
          <SummaryColumn title="복원 후" summary={target.after} strong />
        </div>
        <p className="m-0 flex items-start gap-2 rounded-lg bg-zinc-100 px-3.5 py-3 text-[15px] text-zinc-800">
          <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            이 백업을 만든 뒤에 입력한 내용은 없어져요. 지금 데이터는 복원 전에 자동으로 백업되고,
            복원 뒤에는 앱이 다시 시작돼요.
          </span>
        </p>
      </div>
    </Modal>
  );
}
