'use client';

import { useState } from 'react';
import { toast } from 'sonner';

interface BrowserPreviewProps {
  runId: string | null;
  initialToken: string;
  base: string;
  title: string;
  className: string;
}

// The event stream and the view-only socket have independent lifetimes.
// Refresh only the iframe when the user reconnects a live BrowserClaw preview.
export function BrowserPreview({ runId, initialToken, base, title, className }: BrowserPreviewProps) {
  const [token, setToken] = useState(initialToken);
  const [pending, setPending] = useState(false);
  const prefix = base.startsWith('/') ? base.slice(1) + '/' : '';
  const path = encodeURIComponent(`${prefix}websockify?token=${token}`);
  const src = `${base}/vnc.html?autoconnect=true&resize=scale&view_only=true&path=${path}`;

  async function reconnect() {
    if (runId === null || pending) return;
    setPending(true);
    try {
      const response = await fetch(`/api/v1/runs/${runId}/display`, {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Display unavailable');
      const data = (await response.json()) as { display_token?: unknown };
      if (typeof data.display_token !== 'string' || data.display_token === '')
        throw new Error('Missing display ticket');
      setToken(data.display_token);
    } catch {
      toast.error('Could not reconnect the preview. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <iframe referrerPolicy="no-referrer" src={src} className={className} title={title} />
      {runId !== null && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            void reconnect();
          }}
          className="absolute bottom-3 right-3 rounded-md bg-black/75 px-3 py-1.5 text-xs font-medium text-white shadow hover:bg-black disabled:opacity-70"
        >
          {pending ? 'Reconnecting…' : 'Reconnect preview'}
        </button>
      )}
    </>
  );
}
