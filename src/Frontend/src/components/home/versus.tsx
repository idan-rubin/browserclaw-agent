'use client';

import { useState } from 'react';
import { InlineLink } from '@/components/home/inline-link';
import { cn } from '@/lib/utils';

type Mark = 'yes' | 'no' | 'partial';

interface Rival {
  name: string;
  blurb: React.ReactNode;
  rows: { label: string; us: Mark; them: Mark }[];
  source: React.ReactNode;
}

const RIVALS: Rival[] = [
  {
    name: 'browser-use',
    blurb: (
      <>
        Different lineage, different design. browserclaw was born from{' '}
        <InlineLink href="https://openclaw.ai">OpenClaw</InlineLink>&apos;s browser module, which put the{' '}
        <InlineLink href="https://github.com/microsoft/playwright-mcp">Playwright MCP</InlineLink> snapshot-and-ref
        approach to work in a real agent. We pulled it out into a standalone library. browser-use rolled its own Python
        bundle.
      </>
    ),
    rows: [
      { label: 'Browser engine as a standalone library', us: 'yes', them: 'no' },
      { label: 'Use the engine with a different agent', us: 'yes', them: 'partial' },
      { label: 'Auto-learned skill catalog per domain', us: 'yes', them: 'no' },
      { label: 'Built-in anti-bot solvers in OSS (Turnstile, press-hold)', us: 'yes', them: 'partial' },
      { label: 'TypeScript / Node native', us: 'yes', them: 'no' },
    ],
    source: (
      <>
        Every row sourced from{' '}
        <InlineLink href="https://github.com/browser-use/browser-use">browser-use&apos;s repo at HEAD</InlineLink>. Full
        citations in the{' '}
        <InlineLink href="https://github.com/idan-rubin/browserclaw-agent#vs-browser-use">README</InlineLink>.
      </>
    ),
  },
  {
    name: 'ego lite',
    blurb: (
      <>
        Different shape, different job. <InlineLink href="https://lite.ego.app">ego lite</InlineLink> is a desktop
        browser you install so a coding agent on your computer can work in your signed-in tabs. browserclaw is a library
        you ship inside your own product, and it runs anywhere Node and a Chromium browser do. By default it also blocks
        private-network addresses, including through redirects and in tabs a page opens.
      </>
    ),
    rows: [
      { label: 'Embeds in your own product as an npm library', us: 'yes', them: 'no' },
      { label: 'Runs headless on servers, CI and containers', us: 'yes', them: 'no' },
      { label: 'Use the engine with a different agent', us: 'yes', them: 'yes' },
      { label: 'Works inside your signed-in everyday browser', us: 'partial', them: 'yes' },
      { label: 'Auto-learned skill catalog per domain', us: 'yes', them: 'partial' },
      { label: 'Built-in anti-bot solvers in OSS (Turnstile, press-hold)', us: 'yes', them: 'no' },
    ],
    source: (
      <>
        Every row sourced from{' '}
        <InlineLink href="https://github.com/citrolabs/ego-lite">ego lite&apos;s repo at HEAD</InlineLink>. Full
        citations in the{' '}
        <InlineLink href="https://github.com/idan-rubin/browserclaw-agent#vs-ego-lite">README</InlineLink>.
      </>
    ),
  },
];

export function Versus() {
  const [active, setActive] = useState(0);

  return (
    <>
      <div className="reveal flex flex-wrap items-center gap-x-6 gap-y-4">
        <h2 className="text-[clamp(34px,4.7vw,68px)] font-semibold leading-[0.98] tracking-[-0.022em]">
          browserclaw <span className="text-brand">vs</span>
        </h2>
        <div role="group" aria-label="Compare with" className="inline-flex gap-[3px] rounded-full bg-secondary p-1">
          {RIVALS.map((rival, i) => (
            <button
              key={rival.name}
              type="button"
              aria-pressed={i === active}
              onClick={() => {
                setActive(i);
              }}
              className={cn(
                'display h-12 rounded-full px-[22px] text-[clamp(16px,1.5vw,20px)] font-semibold transition-colors',
                i === active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {rival.name}
            </button>
          ))}
        </div>
      </div>
      {RIVALS.map((rival, i) => (
        <div
          key={rival.name}
          hidden={i !== active}
          className="reveal mt-10 grid items-start gap-[clamp(24px,4vw,64px)] lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]"
        >
          <p className="text-[17px] text-muted-foreground">{rival.blurb}</p>
          <div>
            <div className="overflow-x-auto rounded-[24px] border border-border bg-card">
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col">
                      <span className="sr-only">Capability</span>
                    </th>
                    <th
                      scope="col"
                      className="display w-[86px] bg-accent/60 px-1 py-3.5 text-xs font-semibold text-accent-foreground lg:w-[150px] lg:px-[22px] lg:py-4 lg:text-[15px]"
                    >
                      browserclaw
                    </th>
                    <th
                      scope="col"
                      className="display w-[86px] px-1 py-3.5 text-xs font-semibold text-muted-foreground lg:w-[150px] lg:px-[22px] lg:py-4 lg:text-[15px]"
                    >
                      {rival.name}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rival.rows.map((row) => (
                    <tr key={row.label} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-3.5 lg:px-[22px] lg:py-4">{row.label}</td>
                      <td className="bg-accent/60 px-1 py-3.5 text-center text-brand lg:px-[22px] lg:py-4">
                        <MarkIcon value={row.us} />
                      </td>
                      <td className="px-1 py-3.5 text-center text-muted-foreground lg:px-[22px] lg:py-4">
                        <MarkIcon value={row.them} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3.5 text-sm text-muted-foreground">{rival.source}</p>
          </div>
        </div>
      ))}
    </>
  );
}

function MarkIcon({ value }: { value: Mark }) {
  switch (value) {
    case 'yes':
      return (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="inline-block"
          role="img"
          aria-label="Yes"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      );
    case 'partial':
      return (
        <span className="text-[22px] font-semibold leading-none" role="img" aria-label="Partial">
          ~
        </span>
      );
    case 'no':
      return (
        <span role="img" aria-label="No">
          &#10005;
        </span>
      );
  }
}
