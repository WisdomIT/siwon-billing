import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from '../../lib/cn';

/** 단추. 검은 기본 단추(primary)는 화면당 하나만 쓴다 */
const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950 disabled:cursor-default disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'border-zinc-950 bg-zinc-950 text-zinc-50 hover:not-disabled:border-zinc-800 hover:not-disabled:bg-zinc-800',
        outline: 'border-zinc-200 bg-white text-zinc-950 hover:not-disabled:bg-zinc-100',
        ghost: 'border-transparent bg-transparent text-zinc-950 hover:not-disabled:bg-zinc-100',
      },
      size: {
        default: 'h-11 px-4 text-[15px]',
        sm: 'h-9 px-3 text-sm',
        icon: 'size-10 p-0',
      },
    },
    defaultVariants: { variant: 'outline', size: 'default' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}
