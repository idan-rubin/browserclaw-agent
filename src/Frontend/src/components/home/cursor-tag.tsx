import { cn } from '@/lib/utils';

interface CursorTagProps extends Omit<React.ComponentProps<'span'>, 'children'> {
  tone?: 'chip' | 'solid' | 'outline' | 'soft';
  size?: 'md' | 'lg' | 'sm' | 'mono';
  children: React.ReactNode;
}

export function CursorTag({ tone = 'chip', size = 'md', className, children, ...props }: CursorTagProps) {
  return (
    <span className={cn('cursor-tag', `cursor-tag-${tone}`, `cursor-tag-${size}`, className)} {...props}>
      <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden>
        <path
          d="M2 1.5l13 8.2-5.6 1.2 3.2 6-2.2 1.2-3.2-6L3 16z"
          fill="currentColor"
          stroke="#fff"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <span className="cursor-tag-label">{children}</span>
    </span>
  );
}
