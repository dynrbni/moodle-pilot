import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { twMerge } from 'tailwind-merge'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-[7px] rounded-[10px] text-[13px] font-medium disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        outline: 'border border-control bg-surface text-foreground hover:bg-hover',
        ghost: 'text-muted-foreground hover:bg-hover hover:text-foreground',
      },
      size: {
        default: 'px-3.5 py-2',
        icon: 'size-[30px] shrink-0 rounded-lg',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export function Button({
  asChild,
  variant,
  size,
  className,
  ...props
}: ComponentProps<'button'> & {
  asChild?: boolean
  variant?: 'default' | 'outline' | 'ghost'
  size?: 'default' | 'icon'
}) {
  const Component = asChild ? Slot : 'button'
  return (
    <Component
      data-workspace-button=""
      className={twMerge(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
