import type {
  HTMLAttributes,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react';
import { cn } from '../../lib/cn';

interface ScrollProps extends HTMLAttributes<HTMLDivElement> {
  /** 목록이 길 때 표 안에서만 스크롤할 최대 높이(px). 머리줄과 합계 줄은 고정된다 */
  maxHeight?: number;
}

/** 표를 감싸는 스크롤 상자 */
export function TableScroll({ maxHeight, className, style, ...props }: ScrollProps) {
  return (
    <div
      className={cn('overflow-auto', className)}
      style={maxHeight ? { maxHeight, ...style } : style}
      {...props}
    />
  );
}

export function DataTable({ className, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <table
      className={cn('w-full border-separate border-spacing-0 text-[15px]', className)}
      {...props}
    />
  );
}

export function Th({ className, scope = 'col', ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={scope}
      className={cn(
        'sticky top-0 z-1 border-0 border-b border-solid border-zinc-200 bg-white px-4 py-2.5 text-left text-[13px] font-medium text-zinc-600',
        className,
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn('border-0 border-b border-solid border-zinc-200 px-4 py-3', className)}
      {...props}
    />
  );
}

/** 합계 줄 칸: 스크롤해도 아래에 붙어 있다 */
export function TotalTd({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn(
        'sticky bottom-0 border-0 border-t border-solid border-zinc-200 bg-zinc-50 px-4 py-3 font-bold',
        className,
      )}
      {...props}
    />
  );
}
