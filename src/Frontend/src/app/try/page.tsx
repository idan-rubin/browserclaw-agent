'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import { AgentViewToggle } from '@/components/agent-view-toggle';
import { CursorTag } from '@/components/home/cursor-tag';
import { BrowserWindow, RefBadge } from '@/components/home/window';
import { ArrowIcon } from '@/components/icons';
import { LlmConfigPanel, useLlmConfig } from '@/components/llm-config';
import { isLocalBrowserMode } from '@/lib/env';
import { saveRunError } from '@/lib/run-error';
import '../home.css';
import './try.css';

const RUN_BUTTON_CLASS =
  'inline-flex h-[52px] shrink-0 items-center gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50';

const MODAL_CLASS = 'w-full rounded-[26px] border border-border bg-card p-6 shadow-xl';

const MODAL_QUIET_BUTTON_CLASS =
  'h-11 rounded-full border border-foreground/25 px-5 text-sm font-semibold text-heading transition-colors hover:bg-foreground/5';

const EXAMPLES = [
  {
    label: "Renew my NY driver's license",
    prompt:
      "Use the New York DMV site to find the documents needed to renew a driver's license. List the ID requirements, fees, and whether it can be done online or requires an in-person visit.",
  },
  {
    label: 'Apartments in Chelsea',
    prompt:
      'Find 5 current dog-friendly apartments in Chelsea under $4,200/month. For each listing, report the price, address, number of bedrooms, and listing URL.',
  },
  {
    label: 'NYC dinner tonight',
    prompt:
      'Find a table for 4 tonight at 8:30pm — whichever of Carbone, Rezdora, or Raoul\u2019s has availability first. Report the restaurant, time, and booking link.',
  },
  {
    label: 'Window seat JFK→LAX',
    prompt:
      'Find the cheapest direct flight JFK to LAX next Tuesday with a window seat that is not in row 1 and not in an exit row. Report airline, flight number, time, price, and the exact seat.',
  },
  {
    label: 'Broadway seats Saturday',
    prompt:
      'This Saturday evening on Broadway: find a center-orchestra seat under $200 for any currently running show. Report the show, theater, row, seat, and price.',
  },
  {
    label: 'Senior eng jobs in NYC',
    prompt:
      'Find 5 senior software engineer roles in NYC posted in the last 14 days with a disclosed base salary of $200k or more. Report company, title, salary, and posted date.',
  },
  {
    label: 'iPhone 17 Pro Max stock',
    prompt:
      'Find a Manhattan Apple Store with the iPhone 17 Pro Max 256GB in Natural Titanium available for pickup today. Report the store, nearest pickup time, and reservation link.',
  },
  {
    label: 'MTA subway status',
    prompt:
      'For every NYC subway line, report the current service status (good service / delays / alerts) with a one-line cause for any line that is not in good service.',
  },
];

type ModalStep = 'checking' | 'launching' | null;
type ModalState = { type: 'processing'; step: ModalStep } | { type: 'blocked'; reason: string } | null;

export default function TryPage() {
  const [prompt, setPrompt] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [modalElapsed, setModalElapsed] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const llm = useLlmConfig();

  useEffect(() => {
    if (modal?.type !== 'processing') {
      const resetTimer = setTimeout(() => {
        setModalElapsed(0);
      }, 0);
      return () => {
        clearTimeout(resetTimer);
      };
    }
    const start = Date.now();
    const interval = setInterval(() => {
      setModalElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }, [modal?.type]);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      const style = getComputedStyle(el);
      const paddingY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const lineHeight = parseFloat(style.lineHeight) || 24;
      const oneRow = lineHeight + paddingY;
      const threeRows = lineHeight * 3 + paddingY;

      el.style.transition = 'none';
      el.style.height = '0';
      const contentHeight = el.scrollHeight;

      const hasText = el.value.length > 0;
      const target = hasText ? Math.min(Math.max(contentHeight, threeRows), 200) : oneRow;

      el.style.height = el.dataset.prevHeight ?? String(oneRow) + 'px';
      void el.offsetHeight;
      el.style.transition = '';
      el.style.height = String(target) + 'px';
      el.dataset.prevHeight = String(target) + 'px';
    });
  }, []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('prompt');
    if (q != null && q !== '') {
      const timer = setTimeout(() => {
        setPrompt(q);
        requestAnimationFrame(autoResize);
      }, 0);
      return () => {
        clearTimeout(timer);
      };
    }
    return undefined;
  }, [autoResize]);

  const hasApiKey = llm.apiKey.trim() !== '';

  async function handleRun(skipModeration = false) {
    const trimmed = prompt.trim();
    if (!trimmed || !hasApiKey) return;

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;

    setModal({ type: 'processing', step: isLocalBrowserMode() ? 'launching' : 'checking' });

    try {
      const llmConfig = await llm.getConfig();
      if (llmConfig === undefined) {
        setModal({ type: 'blocked', reason: 'Add your API key or subscription token above to run.' });
        return;
      }
      const res = await fetch('/api/v1/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          skip_moderation: isLocalBrowserMode() || skipModeration,
          llm_config: llmConfig,
        }),
        signal: abort.signal,
      });

      const data = (await res.json()) as Record<string, unknown>;

      if (!res.ok) {
        const rawMsg = data.message ?? data.error;
        const msg = typeof rawMsg === 'string' ? rawMsg : 'Something went wrong';
        if (msg.toLowerCase().includes('blocked') || msg.toLowerCase().includes('policy')) {
          setModal({ type: 'blocked', reason: msg });
        } else {
          setModal(null);
          saveRunError({
            error: msg,
            prompt: trimmed,
            ...(res.status === 503 && {
              detail: 'The browser service is temporarily unavailable. Please try again in a moment.',
            }),
          });
          router.push('/run/error');
        }
        return;
      }

      setModal({ type: 'processing', step: 'launching' });
      await new Promise((r) => setTimeout(r, 600));
      // Leave the analytics document before the private URL enters browser history.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/run/${String(data.session_id)}`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setModal(null);
      saveRunError({
        error: 'Failed to connect',
        detail: 'Could not reach the server. Check your connection and try again.',
        prompt: prompt.trim(),
      });
      router.push('/run/error');
    }
  }

  return (
    <AgentViewToggle>
      <div className="home relative flex min-h-screen flex-col overflow-x-clip">
        <SiteHeader cta={false} overlay />

        <main className="p-2.5">
          <div className="try-panel">
            <div className="home-wrap relative grid items-center gap-x-[clamp(28px,5vw,80px)] gap-y-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
              <div className="animate-page-in">
                <h1 className="text-[clamp(38px,4.7vw,68px)] font-semibold leading-[0.98] tracking-[-0.022em] text-balance">
                  Describe the task. <span className="text-brand">Watch it click.</span>
                </h1>
                <p className="mt-5 max-w-[560px] text-[clamp(17px,1.4vw,20px)] text-muted-foreground text-pretty">
                  Compare apartments, find appointments, navigate bureaucracy. A real browser does it live while you
                  watch.
                </p>

                <div className="mt-8 rounded-[32px] border border-border bg-card p-2.5 sm:p-3.5 shadow-[0_30px_60px_-40px_rgb(170_75_10/0.55)] dark:shadow-none">
                  <div className="rounded-[22px] bg-popover px-2 pb-3 pt-2 ring-1 ring-inset ring-border transition-shadow focus-within:ring-2 focus-within:ring-primary/50">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={prompt}
                      onChange={(e) => {
                        setPrompt(e.target.value);
                        autoResize();
                      }}
                      onKeyDown={(e) => {
                        const isMobile = 'ontouchstart' in window;
                        if (e.key === 'Enter' && !e.shiftKey && !isMobile) {
                          e.preventDefault();
                          if (hasApiKey) void handleRun();
                        }
                      }}
                      placeholder="What should the browser do?"
                      className="block w-full resize-none overflow-y-auto bg-transparent px-3 py-3 text-lg text-heading sm:px-4 placeholder:text-muted-foreground/60 transition-[height] duration-200 ease-out focus:outline-none sm:text-xl"
                      style={{ maxHeight: '200px' }}
                      disabled={!!modal}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 pl-3 pr-1.5 sm:pl-4">
                      {!hasApiKey && prompt.trim() ? (
                        <span className="w-full text-sm text-brand sm:mr-auto sm:w-auto">
                          Add your API key or subscription token below to run
                        </span>
                      ) : (
                        <span className="mr-auto hidden text-sm text-muted-foreground/60 sm:inline">
                          Shift+Enter for new line
                        </span>
                      )}
                      <button
                        onClick={() => {
                          void handleRun();
                        }}
                        disabled={!!modal || !hasApiKey || !prompt.trim()}
                        className={RUN_BUTTON_CLASS}
                      >
                        Run
                        <ArrowIcon />
                      </button>
                    </div>
                  </div>
                  <div className="px-2 pb-1 pt-3">
                    <LlmConfigPanel
                      provider={llm.provider}
                      setProvider={llm.setProvider}
                      model={llm.model}
                      setModel={llm.setModel}
                      apiKey={llm.apiKey}
                      setApiKey={llm.setApiKey}
                      refreshToken={llm.refreshToken}
                      setRefreshToken={llm.setRefreshToken}
                    />
                  </div>
                </div>

                <div role="group" aria-label="Sample tasks" className="mt-5 flex flex-wrap gap-2">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example.label}
                      type="button"
                      onClick={() => {
                        setPrompt(example.prompt);
                        requestAnimationFrame(autoResize);
                        textareaRef.current?.focus();
                      }}
                      className="h-10 rounded-full bg-card/70 px-4 text-sm font-semibold text-muted-foreground ring-1 ring-inset ring-border transition-colors hover:text-foreground"
                    >
                      {example.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="try-window hidden lg:block">
                <BrowserWindow
                  tab="Apartments"
                  address="rentals.example/chelsea"
                  agent
                  detailed
                  toolbar={<span className="win-status">Agent working</span>}
                >
                  <div className="win-body">
                    <div className="shop">
                      <div className="shop-title">Chelsea, under $4,200</div>
                      <div className="shop-row">
                        <span>Dog friendly</span>
                        <RefBadge id="e7" on />
                      </div>
                      <div className="shop-row">
                        <span>1 bed, W 22nd St, $3,950</span>
                        <RefBadge id="e12" />
                      </div>
                      <div className="shop-row">
                        <span>Studio, W 19th St, $3,400</span>
                        <RefBadge id="e15" />
                      </div>
                    </div>
                    <span className="win-cursor">
                      <CursorTag tone="solid" size="sm">
                        Agent
                      </CursorTag>
                    </span>
                  </div>
                  <div className="try-log">
                    <span>
                      <b>snapshot</b> 42 refs
                    </span>
                    <span>
                      <b>click</b> e7 &quot;Dog friendly&quot;
                    </span>
                    <span>
                      <b>read</b> 5 listings
                    </span>
                  </div>
                </BrowserWindow>
              </div>
            </div>
          </div>
        </main>

        <SiteFooter />

        {/* Processing Modal */}
        {modal?.type === 'processing' && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
          >
            <div className={`${MODAL_CLASS} max-w-sm`}>
              <h3 className="text-lg font-semibold">Starting run</h3>
              <div className="mt-5 space-y-4">
                <ModalStepRow
                  label="Checking prompt..."
                  state={modal.step === 'checking' ? 'active' : 'done'}
                  elapsedSeconds={modal.step === 'checking' ? modalElapsed : undefined}
                />
                <ModalStepRow
                  label="Launching browser..."
                  state={launchStepState(modal.step)}
                  elapsedSeconds={modal.step === 'launching' ? modalElapsed : undefined}
                />
              </div>
              <button
                onClick={() => {
                  abortRef.current?.abort();
                  setModal(null);
                  saveRunError({ error: 'Run cancelled', prompt: prompt.trim() });
                  router.push('/run/error');
                }}
                className={`${MODAL_QUIET_BUTTON_CLASS} mt-5 w-full`}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Blocked Modal */}
        {modal?.type === 'blocked' && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
          >
            <div className={`${MODAL_CLASS} max-w-md`}>
              <div className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0 rounded-full bg-amber-500/10 p-2 text-amber-500">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-lg font-semibold">Prompt flagged</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{modal.reason}</p>
                </div>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                If you believe this is a false positive, you can proceed anyway.
              </p>
              <div className="mt-5 flex gap-3 justify-end">
                <button
                  onClick={() => {
                    setModal(null);
                  }}
                  className={MODAL_QUIET_BUTTON_CLASS}
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    void handleRun(true);
                  }}
                  className="h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.97]"
                >
                  Proceed anyway
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AgentViewToggle>
  );
}

function launchStepState(currentStep: ModalStep): 'pending' | 'active' | 'done' {
  if (currentStep === 'launching') return 'active';
  if (currentStep === 'checking') return 'pending';
  return 'done';
}

function stepTextColor(state: 'pending' | 'active' | 'done'): string {
  switch (state) {
    case 'pending':
      return 'text-muted-foreground/50';
    case 'active':
      return 'text-foreground';
    case 'done':
      return 'text-muted-foreground';
  }
}

function ModalStepRow({
  label,
  state,
  elapsedSeconds,
}: {
  label: string;
  state: 'pending' | 'active' | 'done';
  elapsedSeconds?: number;
}) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      {state === 'pending' && <div className="h-5 w-5 rounded-full border-2 border-border" />}
      {state === 'active' && (
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      )}
      {state === 'done' && (
        <div className="flex h-5 w-5 items-center justify-center rounded-full bg-green-500/20 text-green-500">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
      )}
      <span className={`text-sm ${stepTextColor(state)}`}>{label}</span>
      {state === 'active' && elapsedSeconds != null && elapsedSeconds > 0 && (
        <span className="ms-auto font-[family-name:var(--font-jetbrains-mono)] text-xs tabular-nums text-muted-foreground">
          {elapsedSeconds}s
        </span>
      )}
    </div>
  );
}
