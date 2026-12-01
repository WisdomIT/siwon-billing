import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

/** 주의 문구 (주황 상자 + 경고 아이콘) */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="warn">
      <TriangleAlert size={18} aria-hidden className="icon" />
      <span>{children}</span>
    </p>
  );
}
