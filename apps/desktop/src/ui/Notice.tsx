import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

/** 주의 문구: 적용하기 전에 꼭 읽어야 하는 것 */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-2 rounded-lg border border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-[15px] font-medium text-zinc-950">
      <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
