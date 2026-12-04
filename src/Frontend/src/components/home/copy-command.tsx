'use client';

import { useState } from 'react';

interface CopyCommandProps {
  command: string;
}

export function CopyCommand({ command }: CopyCommandProps) {
  const [copied, setCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    });
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="flex w-full items-center justify-between gap-4 rounded-2xl bg-popover px-4 py-3.5 text-left font-mono text-[15px] text-heading ring-1 ring-inset ring-border transition-shadow hover:ring-primary/50"
    >
      <span>
        <span aria-hidden className="mr-2 text-muted-foreground">
          $
        </span>
        {command}
      </span>
      <span aria-live="polite" className="shrink-0 font-sans text-sm font-semibold text-brand">
        {copied ? 'Copied' : 'Copy'}
      </span>
    </button>
  );
}
