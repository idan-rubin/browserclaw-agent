import Link from 'next/link';
import { DownloadIcon } from '@/components/icons';
import { DESKTOP_RELEASE_URL } from '@/lib/desktop';
import { cn } from '@/lib/utils';

const BUTTON_CLASS =
  'inline-flex h-14 items-center justify-center gap-2.5 rounded-full text-[17px] font-semibold whitespace-nowrap transition-transform duration-300 ease-[cubic-bezier(0.4,1.27,0.19,1)] hover:scale-[1.04] active:scale-[0.97]';

const LEAD_CLASS =
  'bg-linear-to-b from-[#ff8f2e] to-[#f76707] px-7 text-primary-foreground shadow-[0_16px_30px_-16px_rgb(247_103_7/0.95)]';

const QUIET_CLASS = 'border-[1.5px] border-foreground/30 bg-card/70 px-[26px] text-heading';

interface DownloadActionsProps {
  label: string;
  lead?: 'download' | 'try';
  className?: string;
}

export function DownloadActions({ label, lead = 'download', className }: DownloadActionsProps) {
  const tryFirst = lead === 'try';
  return (
    <div className={cn('flex flex-wrap gap-3', className)}>
      <a
        href={DESKTOP_RELEASE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(BUTTON_CLASS, tryFirst ? QUIET_CLASS : LEAD_CLASS, tryFirst && 'order-last')}
      >
        {label}
        <DownloadIcon size={18} />
      </a>
      <Link href="/try" className={cn(BUTTON_CLASS, tryFirst ? LEAD_CLASS : QUIET_CLASS)}>
        Try it live
      </Link>
    </div>
  );
}
