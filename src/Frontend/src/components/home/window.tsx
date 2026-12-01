import { cn } from '@/lib/utils';

interface BrowserWindowProps {
  tab: string;
  address: string;
  agent?: boolean;
  detailed?: boolean;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
}

export function BrowserWindow({
  tab,
  address,
  agent = false,
  detailed = false,
  toolbar,
  children,
}: BrowserWindowProps) {
  return (
    <div className={cn('win', agent && 'win-agent')} aria-hidden>
      <div className="win-tabs">
        <span className="win-dots">
          <span />
          <span />
          <span />
        </span>
        <span className="win-tab">
          {tab}
          {detailed && (
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            >
              <path d="m6 6 12 12" />
              <path d="m18 6-12 12" />
            </svg>
          )}
        </span>
        {agent && <span className="win-tag">Agent window</span>}
      </div>
      <div className="win-bar">
        {detailed && (
          <span className="win-nav">
            <NavGlyph>
              <path d="M19 12H5" />
              <path d="m11 6-6 6 6 6" />
            </NavGlyph>
            <NavGlyph>
              <path d="M5 12h14" />
              <path d="m13 6 6 6-6 6" />
            </NavGlyph>
            <NavGlyph>
              <path d="M20 12a8 8 0 1 1-2.3-5.6" />
              <path d="M20 4v5h-5" />
            </NavGlyph>
          </span>
        )}
        <span className="win-address">{address}</span>
        {toolbar}
      </div>
      {children}
    </div>
  );
}

function NavGlyph({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

interface RefBadgeProps {
  id: string;
  on?: boolean;
  target?: boolean;
  delay?: number;
}

export function RefBadge({ id, on = false, target = false, delay }: RefBadgeProps) {
  return (
    <span
      className={cn('ref', on && 'ref-on', target && 'ref-target')}
      style={delay === undefined ? undefined : { transitionDelay: `${String(delay)}ms` }}
    >
      {id}
    </span>
  );
}
