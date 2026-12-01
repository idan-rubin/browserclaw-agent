'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowIcon } from '@/components/icons';
import { cn } from '@/lib/utils';

interface Sample {
  label: string;
  prompt: string;
}

const SAMPLES: Sample[] = [
  {
    label: 'Apartments',
    prompt:
      'Find 5 dog-friendly apartments in Chelsea under $4,200/month. For each listing, report the price, address, number of bedrooms, and listing URL.',
  },
  {
    label: 'Government',
    prompt:
      "Use the New York DMV site to find the documents needed to renew a driver's license. List the ID requirements, fees, and whether it can be done online or requires an in-person visit.",
  },
  {
    label: 'Tickets',
    prompt:
      'Find a table for 4 tonight at 8:30pm — whichever of Carbone, Rezdora, or Raoul\u2019s has availability first. Report the restaurant, time, and booking link.',
  },
  {
    label: 'Jobs',
    prompt:
      'Find 5 senior software engineer roles in NYC posted in the last 14 days with a disclosed base salary of $200k or more. Report company, title, salary, and posted date.',
  },
];

export function SamplePrompts() {
  const [active, setActive] = useState(0);
  const current = SAMPLES[active] ?? SAMPLES[0];
  return (
    <div className="reveal mt-11 rounded-[32px] border border-border bg-card p-3.5">
      <div role="group" aria-label="Sample tasks" className="flex flex-wrap gap-1.5">
        {SAMPLES.map((s, i) => (
          <button
            key={s.label}
            type="button"
            onClick={() => {
              setActive(i);
            }}
            className={cn(
              'h-11 rounded-full px-[18px] text-[15px] font-semibold transition-colors',
              i === active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground ring-1 ring-inset ring-border hover:text-foreground',
            )}
            aria-pressed={i === active}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-4 rounded-[22px] bg-popover px-5 pb-4 pt-5 shadow-[0_20px_44px_-28px_rgb(170_75_10/0.5)] ring-1 ring-inset ring-border sm:flex-row sm:items-end sm:pl-[26px] sm:pt-[22px] dark:shadow-none">
        <p className="caret min-h-[3.9em] flex-1 text-[clamp(18px,1.7vw,24px)] leading-[1.35] text-heading text-pretty">
          {current.prompt}
        </p>
        <Link
          href={`/try?prompt=${encodeURIComponent(current.prompt)}`}
          className="inline-flex h-[52px] shrink-0 items-center gap-2 self-start rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.97] sm:self-auto"
        >
          Run it
          <ArrowIcon />
        </Link>
      </div>
    </div>
  );
}
