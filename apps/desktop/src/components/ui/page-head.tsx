import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

interface Props {
  title: ReactNode;
  /** 제목 옆 작은 글씨 (개수, 종류) */
  meta?: ReactNode;
  /** 위 단계로 돌아가는 길: "고객 > 김씨네 >" */
  crumbs?: readonly { label: string; onClick: () => void }[];
  /** 오른쪽 끝 단추들 */
  actions?: ReactNode;
}

/** 화면 제목 줄 */
export function PageHead({ title, meta, crumbs, actions }: Props) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1">
        {crumbs && crumbs.length > 0 && (
          <nav aria-label="위 화면" className="flex flex-wrap items-center gap-1">
            {crumbs.map((c) => (
              <span key={c.label} className="inline-flex items-center gap-1 text-zinc-500">
                <button
                  type="button"
                  onClick={c.onClick}
                  className="min-h-8 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-[15px] font-medium text-zinc-600 hover:not-disabled:bg-zinc-100 hover:not-disabled:text-zinc-950"
                >
                  {c.label}
                </button>
                <ChevronRight size={16} aria-hidden />
              </span>
            ))}
          </nav>
        )}
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="m-0 text-[26px] leading-tight font-bold">{title}</h1>
          {meta && <span className="text-[15px] text-zinc-600">{meta}</span>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
