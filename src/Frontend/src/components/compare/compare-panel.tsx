'use client';
import { ActionApproval, type Approval } from '@/components/run/action-approval';

/**
 * ComparePanel — one side of the comparison page.
 *
 * Owns its own SSE subscription and HUD. Agnostic to which backend it talks
 * to: pass `apiBase` = "/api/v1/runs" or "/api/v1/bu-runs". Both backends
 * emit the same event envelope; whichever events a backend actually sends
 * are the ones that render. Pills are purely event-driven — a backend that
 * doesn't emit skill events simply doesn't show those pills.
 */

import { useEffect, useRef, useState } from 'react';
import { API_VERSION } from '@/lib/api-types';

export type TerminalStatus = 'completed' | 'failed';

interface Pill {
  id: number;
  label: string;
  expires: number;
}

interface ComparePanelProps {
  sessionId: string | null;
  apiBase: string;
  vncBase: string;
  label: string;
  onTerminal: (status: TerminalStatus) => void;
}

const PILL_LIFETIME_MS = 4000;
const HANG_DETECT_MS = 60_000;

const SKILL_ACTION_PILL: Record<string, string | undefined> = {
  click_cloudflare: 'cloudflare solved',
  press_and_hold: 'anti-bot solved',
};

export function ComparePanel({ sessionId, apiBase, vncBase, label, onTerminal }: ComparePanelProps) {
  const [step, setStep] = useState(0);
  const [tokens, setTokens] = useState({ input: 0, output: 0 });
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState<'pending' | 'running' | TerminalStatus>('pending');
  const [error, setError] = useState<string | null>(null);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [display, setDisplay] = useState<{ id: string; token: string } | null>(null);
  const [pills, setPills] = useState<Pill[]>([]);
  const pillIdRef = useRef(0);
  const onTerminalRef = useRef(onTerminal);
  useEffect(() => {
    onTerminalRef.current = onTerminal;
  }, [onTerminal]);

  // noVNC expects the websockify path relative to its own root. Matches
  // the format used by the main run page.
  const token = apiBase === '/api/v1/bu-runs' ? sessionId : display?.id === sessionId ? display.token : null;
  const websockifyPath = `${vncBase.replace(/^\//, '')}/websockify?token=${token ?? ''}`;
  const vncUrl = `${vncBase}/vnc.html?autoconnect=true&resize=scale&view_only=true&path=${encodeURIComponent(websockifyPath)}`;

  // Prune expired pills on a dedicated interval so the main effect stays lean.
  useEffect(() => {
    if (pills.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setPills((prev) => prev.filter((p) => p.expires > now));
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, [pills.length]);

  // Single lifecycle owner: SSE stream + hang watchdog + elapsed ticker.
  // Keeping them together means one `terminated` flag gates all three, and
  // the cleanup function tears down every timer + the EventSource atomically.
  useEffect(() => {
    if (sessionId === null) return;

    const start = Date.now();
    let lastEventAt = start;
    let terminated = false;
    let awaitingApproval = false;
    const es = new EventSource(`${apiBase}/${sessionId}/stream`);

    const terminate = (finalStatus: TerminalStatus, detail?: string) => {
      if (terminated) return;
      terminated = true;
      setStatus(finalStatus);
      if (detail !== undefined) setError(detail);
      es.close();
      onTerminalRef.current(finalStatus);
    };

    const parse = (e: MessageEvent): Record<string, unknown> | undefined => {
      try {
        const parsed: unknown = JSON.parse(String(e.data));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
        const data = parsed as Record<string, unknown>;
        // bu-runs (Python BrowserUseAgent) doesn't stamp apiVersion; tolerate missing,
        // reject only when present-and-different. page.tsx stays strict (Node-only).
        if (data.apiVersion !== undefined && data.apiVersion !== API_VERSION) {
          const got =
            typeof data.apiVersion === 'number' || typeof data.apiVersion === 'string' ? data.apiVersion : 'unknown';
          terminate('failed', `Incompatible SSE stream: apiVersion ${String(got)} (expected ${String(API_VERSION)})`);
          return undefined;
        }
        return data;
      } catch {
        return undefined;
      }
    };

    const touch = () => {
      if (terminated) return;
      lastEventAt = Date.now();
    };

    const addPill = (labelText: string) => {
      if (terminated) return;
      pillIdRef.current += 1;
      const id = pillIdRef.current;
      setPills((prev) => [...prev, { id, label: labelText, expires: Date.now() + PILL_LIFETIME_MS }]);
    };

    es.addEventListener('approval_required', (e: MessageEvent) => {
      const data = parse(e);
      if (typeof data?.id === 'string' && typeof data.description === 'string') {
        awaitingApproval = true;
        setApproval({ id: data.id, description: data.description });
      }
    });
    es.addEventListener('approval_closed', () => {
      awaitingApproval = false;
      setApproval(null);
      touch();
    });
    es.addEventListener('connected', (e) => {
      awaitingApproval = false;
      setApproval(null);
      const token = parse(e)?.display_token;
      if (typeof token === 'string') setDisplay({ id: sessionId, token });
      touch();
      setStatus('running');
    });

    es.addEventListener('step', (e) => {
      touch();
      const data = parse(e);
      if (!data) return;
      const n = Number(data.step);
      if (!Number.isNaN(n)) setStep(n);
      const pill = SKILL_ACTION_PILL[String(data.action)];
      if (pill !== undefined) addPill(pill);
    });

    es.addEventListener('tokens', (e) => {
      touch();
      const data = parse(e);
      if (!data) return;
      setTokens({ input: Number(data.input) || 0, output: Number(data.output) || 0 });
    });

    es.addEventListener('skills_loaded', (e) => {
      touch();
      const data = parse(e);
      if (!data) return;
      addPill(`skill loaded: ${String(data.title)}`);
    });

    es.addEventListener('skill_saved', () => {
      touch();
      addPill('skill saved');
    });

    es.addEventListener('skill_improved', () => {
      touch();
      addPill('skill improved');
    });

    es.addEventListener('context_compressed', (e) => {
      touch();
      const data = parse(e);
      if (!data) return;
      addPill(`compressed @ ${String(data.step)}`);
    });

    es.addEventListener('domain_blocked', (e) => {
      touch();
      const data = parse(e);
      if (!data) return;
      addPill(`blocked: ${String(data.domain)}`);
    });

    es.addEventListener('skill_skipped', () => {
      touch();
      addPill('skill skipped');
    });

    es.addEventListener('user_interjection_timeout', (e) => {
      touch();
      const data = parse(e);
      const q = data !== undefined && typeof data.question === 'string' ? data.question : '';
      terminate('failed', `interjection timeout${q !== '' ? `: ${q}` : ''}`);
    });

    es.addEventListener('completed', (e) => {
      touch();
      const data = parse(e);
      if (data === undefined) {
        terminate('failed', 'Could not read the completed result');
        return;
      }
      if (typeof data.answer === 'string') setAnswer(data.answer);
      terminate('completed');
    });

    es.addEventListener('failed', (e) => {
      touch();
      const data = parse(e);
      if (typeof data?.answer === 'string') setAnswer(data.answer);
      terminate('failed', typeof data?.error === 'string' ? data.error : 'failed');
    });

    // Browser-level disconnects — EventSource auto-reconnects unless we close.
    // Let the watchdog handle genuine hangs; ignore transient errors here.

    const elapsedTimer = setInterval(() => {
      if (terminated) return;
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);

    const watchdog = setInterval(() => {
      if (terminated) return;
      if (!awaitingApproval && Date.now() - lastEventAt > HANG_DETECT_MS) {
        terminate('failed', 'No progress for 60s');
      }
    }, 2000);

    return () => {
      terminated = true;
      clearInterval(elapsedTimer);
      clearInterval(watchdog);
      es.close();
    };
  }, [sessionId, apiBase]);

  const done = status === 'completed' || status === 'failed';

  return (
    <div className="relative flex h-full w-full flex-col bg-black">
      {approval && !done && sessionId !== null && apiBase === '/api/v1/runs' && (
        <ActionApproval runId={sessionId} approval={approval} />
      )}
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border/50 bg-background/90 px-3 py-2 backdrop-blur">
        <span className="display text-sm tracking-tight text-foreground">{label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
            status === 'completed'
              ? 'bg-green-500/15 text-green-500'
              : status === 'failed'
                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                : 'bg-primary/15 text-primary'
          }`}
        >
          {status === 'pending' ? 'starting' : status}
        </span>
      </div>

      {/* VNC surface */}
      <div className="relative flex-1 overflow-hidden">
        {token !== null && (
          <iframe
            referrerPolicy="no-referrer"
            src={vncUrl}
            title={`${label} browser stream`}
            className={`h-full w-full border-0 transition-opacity ${done ? 'opacity-60' : ''}`}
          />
        )}

        {/* HUD — top right */}
        <div className="pointer-events-none absolute right-2 top-2 flex flex-col items-end gap-1 font-[family-name:var(--font-jetbrains-mono)] text-[11px] tabular-nums">
          <div className="rounded-md bg-black/70 px-2 py-1 text-white/90 shadow-lg backdrop-blur-sm">
            step {step} &middot; {elapsed}s
          </div>
          <div className="rounded-md bg-black/70 px-2 py-1 text-white/90 shadow-lg backdrop-blur-sm">
            &uarr; {tokens.input.toLocaleString()} &darr; {tokens.output.toLocaleString()}
          </div>
        </div>

        {/* Skill pills — top left */}
        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {pills.map((p) => (
            <span
              key={p.id}
              className="rounded-full bg-primary/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary-foreground shadow-lg animate-in fade-in slide-in-from-left-2"
            >
              {p.label}
            </span>
          ))}
        </div>

        {/* Terminal banner */}
        {done && (
          <section
            aria-label={`${label} result`}
            className="absolute inset-x-0 bottom-0 max-h-full overflow-y-auto bg-black/90 px-3 py-2 text-xs text-white/90"
          >
            {status === 'completed' ? (
              <span className="text-green-400">
                &#10003; completed in {elapsed}s &middot; {step} steps
              </span>
            ) : (
              <span className="break-words text-red-400">
                &#10007; {error ?? 'failed'} &middot; {step} steps
              </span>
            )}
            {answer !== null && answer !== '' && (
              <div className="mt-2">
                <h3 className="font-semibold">{status === 'failed' ? 'Partial findings' : 'Answer'}</h3>
                <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{answer}</p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
