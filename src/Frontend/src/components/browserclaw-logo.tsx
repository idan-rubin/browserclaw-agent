import Image from 'next/image';
import { cn } from '@/lib/utils';

interface BrowserClawLogoProps {
  className?: string;
}

export function BrowserClawLogo({ className }: BrowserClawLogoProps) {
  return (
    <>
      <Image src="/logo.png" alt="" width={224} height={280} className={cn('w-auto shrink-0 dark:hidden', className)} />
      <Image
        src="/logo-dark.png"
        alt=""
        width={224}
        height={280}
        className={cn('hidden w-auto shrink-0 dark:block', className)}
      />
    </>
  );
}
