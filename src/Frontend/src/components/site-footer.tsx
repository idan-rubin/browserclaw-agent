import { BrowserClawLogo } from '@/components/browserclaw-logo';
import { BrowserClawWordmark } from '@/components/browserclaw-wordmark';
import { DESKTOP_RELEASE_URL } from '@/lib/desktop';

export function SiteFooter() {
  return (
    <footer className="home-wrap pb-11 pt-[clamp(64px,8vw,110px)]">
      <div className="grid gap-x-[clamp(24px,5vw,80px)] gap-y-9 lg:grid-cols-[minmax(0,3fr)_minmax(0,7fr)]">
        <div>
          <div className="display flex items-center gap-2.5 text-xl font-semibold text-heading">
            <BrowserClawLogo className="h-[38px]" />
            <span>
              <BrowserClawWordmark />
            </span>
          </div>
          <p className="mt-3 max-w-[260px] text-[15px] text-muted-foreground">
            Open-source co-browsing. A cost-efficient way for your agent to browse the web.
          </p>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-x-6 gap-y-7">
          <FooterColumn
            title="Product"
            links={[
              { label: 'Download browserclaw desktop', href: DESKTOP_RELEASE_URL },
              { label: 'Skills Library', href: '/skills' },
              { label: 'API Docs', href: '/docs#api-reference' },
            ]}
          />
          <FooterColumn
            title="Resources"
            links={[
              { label: 'Documentation', href: '/docs' },
              { label: 'Blog', href: 'https://mrrubin.substack.com' },
              { label: 'Changelog', href: '/changelog' },
            ]}
          />
          <FooterColumn
            title="Open Source"
            links={[
              { label: 'browserclaw', href: 'https://github.com/idan-rubin/browserclaw' },
              { label: 'browserclaw agent', href: 'https://github.com/idan-rubin/browserclaw-agent' },
              { label: 'browserclaw desktop', href: 'https://github.com/idan-rubin/browserclaw-desktop' },
              { label: 'npm', href: 'https://www.npmjs.com/package/browserclaw' },
            ]}
          />
          <FooterColumn
            title="Connect"
            links={[{ label: 'GitHub', href: 'https://github.com/idan-rubin/browserclaw' }]}
          />
        </div>
      </div>
      <p className="mt-9 border-t border-border pt-5 text-sm text-muted-foreground">
        &copy; {new Date().getFullYear()} browserclaw.org
      </p>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium text-muted-foreground">{title}</h4>
      <ul>
        {links.map((link) => (
          <li key={link.label}>
            <a
              href={link.href}
              target={link.href.startsWith('http') ? '_blank' : undefined}
              rel={link.href.startsWith('http') ? 'noopener noreferrer' : undefined}
              className="flex min-h-11 items-center text-[15px] font-medium text-heading transition-colors hover:text-primary"
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
