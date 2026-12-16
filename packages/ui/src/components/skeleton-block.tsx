import type { HTMLAttributes } from 'react';
import { cn } from '../cn';

export interface SkeletonBlockProps extends HTMLAttributes<HTMLDivElement> {
  rounded?: 'control' | 'card' | 'pill';
}

const ROUNDED_CLASSES: Record<NonNullable<SkeletonBlockProps['rounded']>, string> = {
  control: 'rounded-[var(--shapeiro-radius-control)]',
  card: 'rounded-[var(--shapeiro-radius-card)]',
  pill: 'rounded-full',
};

export function SkeletonBlock({
  rounded = 'control',
  className,
  ...props
}: SkeletonBlockProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'shapeiro-anim-skeleton bg-[var(--shapeiro-track)]',
        ROUNDED_CLASSES[rounded],
        className,
      )}
      {...props}
    />
  );
}
