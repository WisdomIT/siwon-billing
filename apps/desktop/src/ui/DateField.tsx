/**
 * 날짜 고르기: 버튼("12월 9일 (수)")을 누르면 달력이 열린다 (react-day-picker, 한국어).
 * 값은 항상 'YYYY-MM-DD' 문자열. Date 변환은 lib/dateBridge에서만.
 */
import { CalendarDays } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DayPicker, type Matcher } from 'react-day-picker';
import { ko } from 'react-day-picker/locale';
import { fromDate, toDate } from '../lib/dateBridge';
import { dayLabel } from '../lib/format';

interface Props {
  value: string;
  onChange: (date: string) => void;
  min?: string;
  max?: string;
  /** 화면 읽기용 이름 */
  label: string;
  placeholder?: string;
}

export function DateField({
  value,
  onChange,
  min,
  max,
  label,
  placeholder = '날짜 고르기',
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const show = () => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (r) {
      const height = 380;
      const top =
        r.bottom + height > window.innerHeight ? Math.max(8, r.top - height - 4) : r.bottom + 4;
      setPos({ top, left: Math.min(r.left, window.innerWidth - 340) });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const disabled: Matcher[] = [];
  if (min) disabled.push({ before: toDate(min) });
  if (max) disabled.push({ after: toDate(max) });

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-solid border-zinc-200 bg-white px-3 text-[15px] font-medium whitespace-nowrap text-zinc-950 hover:not-disabled:bg-zinc-100"
        aria-label={`${label}: ${value ? dayLabel(value) : placeholder}`}
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <CalendarDays size={18} aria-hidden />
        {value ? dayLabel(value) : <span className="text-zinc-600">{placeholder}</span>}
      </button>
      {open && (
        <div
          ref={popRef}
          className="date-pop"
          data-popover-open
          style={{ top: pos.top, left: pos.left }}
          role="dialog"
          aria-label={label}
        >
          <DayPicker
            mode="single"
            required
            locale={ko}
            selected={value ? toDate(value) : undefined}
            {...(value && { defaultMonth: toDate(value) })}
            disabled={disabled}
            autoFocus
            onSelect={(d) => {
              onChange(fromDate(d));
              setOpen(false);
              buttonRef.current?.focus();
            }}
          />
        </div>
      )}
    </>
  );
}
