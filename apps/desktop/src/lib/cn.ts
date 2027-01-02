import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** 클래스 이름 합치기. 뒤에 온 Tailwind 유틸리티가 앞의 것을 이긴다 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
