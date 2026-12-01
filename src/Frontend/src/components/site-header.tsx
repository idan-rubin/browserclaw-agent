import Image from 'next/image';
import Link from 'next/link';
import { BrowserClawWordmark } from '@/components/browserclaw-wordmark';
import { DownloadIcon } from '@/components/icons';
import { ThemeToggle } from '@/components/theme-toggle';
import { KEELA_RELEASE_URL } from '@/lib/keela';
import { cn } from '@/lib/utils';

interface NavLink {
  label: string;
  href: string;
  external?: boolean;
}

const NAV_LINKS: NavLink[] = [
  { label: 'GitHub', href: 'https://github.com/idan-rubin/browserclaw-agent', external: true },
  { label: 'Docs', href: '/docs' },
  { label: 'Blog', href: 'https://mrrubin.substack.com', external: true },
];

const TRY_LINK: NavLink = { label: 'Try it live', href: '/try' };

const NAV_LINK_CLASS = 'rounded-full px-3.5 py-2 transition-colors hover:bg-foreground/5';

const CTA_CLASS =
  'inline-flex h-11 items-center gap-2 rounded-full bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.97] sm:px-5 sm:text-[15px]';

interface SiteHeaderProps {
  activePath?: string;
  cta?: 'try' | 'download' | false;
  overlay?: boolean;
}

export function SiteHeader({ activePath, cta = 'try', overlay = false }: SiteHeaderProps) {
  const links = cta === 'download' ? [...NAV_LINKS, TRY_LINK] : NAV_LINKS;
  return (
    <header
      className={cn(
        'pointer-events-none sticky top-0 z-30 px-[var(--header-inset,14px)] py-3.5',
        overlay && '-mb-[88px]',
      )}
    >
      <nav className="pointer-events-auto mx-auto flex h-[60px] max-w-[var(--header-width,1200px)] items-center justify-between gap-2 rounded-full border border-border bg-card/85 pl-3 pr-2 shadow-[0_14px_34px_-18px_rgb(150_70_10/0.5)] backdrop-blur-xl sm:gap-3 sm:pl-5 dark:shadow-[0_14px_34px_-18px_rgb(0_0_0/0.7)]">
        <Link
          href="/"
          className="display flex min-w-0 items-center gap-2 text-[15px] font-semibold tracking-tight text-heading sm:gap-2.5 sm:text-lg"
        >
          <span className="grid h-9 w-[34px] shrink-0 place-items-center rounded-[11px] bg-night">
            <Image src="/logo-dark.png" alt="" width={224} height={280} className="h-[22px] w-auto" />
          </span>
          <span>
            <BrowserClawWordmark />
          </span>
        </Link>
        <div className="hidden items-center gap-0.5 text-[15px] font-medium md:flex">
          {links.map((link) => {
            if (link.external === true) {
              return (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={NAV_LINK_CLASS}
                >
                  {link.label}
                </a>
              );
            }
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(NAV_LINK_CLASS, link.href === activePath && 'bg-foreground/8')}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <ThemeToggle />
          {cta === 'try' && (
            <Link href="/try" className={CTA_CLASS}>
              Try it live
            </Link>
          )}
          {cta === 'download' && (
            <a href={KEELA_RELEASE_URL} target="_blank" rel="noopener noreferrer" className={CTA_CLASS}>
              Download
              <span className="hidden sm:block">
                <DownloadIcon />
              </span>
            </a>
          )}
        </div>
      </nav>
    </header>
  );
}
