'use client';

import { ActionApproval, type Approval } from '@/components/run/action-approval';
import { useState, useEffect, useRef, use } from 'react';
import Link from 'next/link';
import { BrowserClawWordmark } from '@/components/browserclaw-wordmark';
import { ThemeToggle } from '@/components/theme-toggle';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { isLocalBrowserMode } from '@/lib/env';
import { RunSummary } from '@/components/run/run-summary';
import { RunConsole } from '@/components/run/run-console';
import type { ConsoleEntry, SkillOutput, DomainSkillEntry, RunStatus } from '@/components/run/types';
import { API_VERSION } from '@/lib/api-types';

const VNC_BASE = process.env.NEXT_PUBLIC_VNC_URL ?? '/vnc';

function vncUrlFor(ticket: string): string {
  const path = VNC_BASE === '/vnc' ? 'vnc/websockify' : 'websockify';
  return `${VNC_BASE}/vnc.html?autoconnect=true&resize=scale&view_only=true&path=${encodeURIComponent(`${path}?token=${ticket}`)}`;
}

export default function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [status, setStatus] = useState<RunStatus>('running');
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [skill, setSkill] = useState<SkillOutput | null>(null);
  const [domainSkills, setDomainSkills] = useState<DomainSkillEntry[]>([]);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [finalElapsed, setFinalElapsed] = useState<number | null>(null);
  const [displayToken, setDisplayToken] = useState<string | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ prompt: string; plan: string } | null>(null);
  const [skillStats, setSkillStats] = useState<{
    llm_calls?: number;
    skills_used?: boolean;
    skill_outcome?: string;
  } | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const startTime = useRef(0);

  const done = status !== 'running' && status !== 'waiting_for_user';

  // Elapsed timer
  useEffect(() => {
    if (startTime.current === 0) {
      startTime.current = Date.now();
    }
    if (done) {
      setFinalElapsed(Date.now() - startTime.current);
      return;
    }
    const interval = setInterval(() => {
      setElapsed(Date.now() - startTime.current);
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }, [done]);

  const minutes = Math.floor(elapsed / 60000);
  const seconds = Math.floor((elapsed % 60000) / 1000);

  // SSE event stream
  useEffect(() => {
    let terminated = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const MAX_RECONNECTS = 10;
    let reconnects = 0;

    function failVersionMismatch(got: unknown) {
      if (terminated) return;
      terminated = true;
      setStatus('failed');
      setError(`Incompatible SSE stream: apiVersion ${String(got)} (expected ${String(API_VERSION)})`);
      es?.close();
    }

    function parseEventData(e: MessageEvent): Record<string, unknown> | undefined {
      try {
        const data = JSON.parse(String(e.data)) as Record<string, unknown>;
        if (data.apiVersion !== API_VERSION) {
          failVersionMismatch(data.apiVersion);
          return undefined;
        }
        return data;
      } catch {
        return undefined;
      }
    }

    function connect() {
      es = new EventSource(`/api/v1/runs/${id}/stream`);

      es.addEventListener('plan', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        setPlan({ prompt: String(data.prompt), plan: String(data.plan) });
      });

      es.addEventListener('thinking', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        const sec = Math.floor((Date.now() - startTime.current) / 1000);
        setEntries((prev) => [
          ...prev,
          { id: prev.length, type: 'thinking', message: String(data.message), elapsed: sec },
        ]);
      });

      es.addEventListener('step', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        const sec = Math.floor((Date.now() - startTime.current) / 1000);
        setEntries((prev) => [
          ...prev,
          {
            id: prev.length,
            type: 'step',
            step: Number(data.step),
            action: String(data.action),
            reasoning: String(data.reasoning),
            url: String(data.url),
            page_title: String(data.page_title),
            elapsed: sec,
          },
        ]);
      });

      es.addEventListener('completed', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        terminated = true;
        if (typeof data.answer === 'string' && data.answer !== '') setAnswer(data.answer);
        setSkillStats({
          llm_calls: Number(data.llm_calls),
          skills_used: Boolean(data.skills_used),
          skill_outcome: String(data.skill_outcome),
        });
        setStatus('completed');
        es?.close();
      });

      es.addEventListener('failed', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        terminated = true;
        setStatus('failed');
        setError(String(data.error));
        if (typeof data.answer === 'string' && data.answer !== '') setAnswer(data.answer);
        es?.close();
      });

      es.addEventListener('skill_generated', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        setSkill(data.skill as SkillOutput);
      });

      const addSkillEvent = (message: string) => {
        const sec = Math.floor((Date.now() - startTime.current) / 1000);
        setEntries((prev) => [...prev, { id: prev.length, type: 'skill_event', message, elapsed: sec }]);
      };

      es.addEventListener('skills_loaded', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Loaded skill "${String(data.title)}" for ${String(data.domain)}`);
      });

      es.addEventListener('skill_improved', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Skill improved: ${String(data.previous_steps)} → ${String(data.new_steps)} steps`);
      });

      es.addEventListener('skill_validated', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Skill validated: "${String(data.title)}" (run #${String(data.run_count)})`);
      });

      es.addEventListener('skill_saved', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`New skill saved: "${String(data.title)}"`);
      });

      es.addEventListener('domain_skills', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        if (Array.isArray(data.skills)) setDomainSkills(data.skills as DomainSkillEntry[]);
      });

      es.addEventListener('ask_user', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        const sec = Math.floor((Date.now() - startTime.current) / 1000);
        setPendingQuestion(String(data.question));
        setStatus('waiting_for_user');
        setEntries((prev) => [
          ...prev,
          { id: prev.length, type: 'ask_user', message: String(data.question), elapsed: sec },
        ]);
      });

      es.addEventListener('user_response', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        const sec = Math.floor((Date.now() - startTime.current) / 1000);
        setStatus('running');
        setEntries((prev) => [
          ...prev,
          { id: prev.length, type: 'user_response', message: String(data.text), elapsed: sec },
        ]);
      });

      es.addEventListener('context_compressed', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Context compressed at step ${String(data.step)} (${String(data.droppedSteps)} dropped)`);
      });

      es.addEventListener('context_compress_failed', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Context compression failed at step ${String(data.step)} — continuing with full history`);
      });

      es.addEventListener('domain_blocked', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Domain blocked: ${String(data.domain)} (${String(data.reason)})`);
      });

      es.addEventListener('skill_skipped', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        addSkillEvent(`Skill skipped: ${String(data.reason)}`);
      });

      es.addEventListener('user_interjection_timeout', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (!data) return;
        terminated = true;
        const question = typeof data.question === 'string' ? data.question : 'question';
        setStatus('failed');
        setError(`No response to "${question}" — run cancelled.`);
        es?.close();
      });

      es.addEventListener('approval_required', (e: MessageEvent) => {
        const data = parseEventData(e);
        if (typeof data?.id === 'string' && typeof data.description === 'string') {
          setApproval({ id: data.id, description: data.description });
        }
      });
      es.addEventListener('approval_closed', () => {
        setApproval(null);
      });
      es.addEventListener('connected', (e: MessageEvent) => {
        setApproval(null);
        const token = parseEventData(e)?.display_token;
        setDisplayToken(typeof token === 'string' ? token : null);
        reconnects = 0;
      });

      es.onerror = () => {
        if (terminated) {
          es?.close();
          return;
        }
        es?.close();
        if (reconnects < MAX_RECONNECTS) {
          reconnects++;
          reconnectTimer = setTimeout(connect, 2000);
        } else {
          setStatus('failed');
          setError('Connection lost');
        }
      };
    }

    connect();

    return () => {
      terminated = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [id]);

  useEffect(() => {
    if (pendingQuestion != null && pendingQuestion !== '') {
      chatInputRef.current?.focus();
      document.title = 'Agent needs input — browserclaw';
      toast.info(pendingQuestion, { duration: Infinity, id: 'ask-user' });
    } else {
      document.title = 'browserclaw';
      toast.dismiss('ask-user');
    }
  }, [pendingQuestion]);

  async function handleRespond() {
    const text = chatInput.trim();
    if (!text || isSending) return;
    const wasAnsweringQuestion = pendingQuestion != null && pendingQuestion !== '';
    setIsSending(true);
    setChatInput('');
    try {
      const res = await fetch(`/api/v1/runs/${id}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
        const msg = data.message ?? data.error ?? 'Failed to send message';
        toast.error(msg);
        setChatInput(text);
        return;
      }
      if (wasAnsweringQuestion) setPendingQuestion(null);
    } catch {
      toast.error('Failed to send message');
      setChatInput(text);
    } finally {
      setIsSending(false);
    }
  }

  const duration = finalElapsed ?? elapsed;

  /* --- Summary view --- */
  if (done) {
    return (
      <RunSummary
        status={status}
        answer={answer}
        error={error}
        duration={duration}
        entries={entries}
        skill={skill}
        skillStats={skillStats}
        domainSkills={domainSkills}
      />
    );
  }

  /* --- Running view --- */
  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <nav className="relative z-20 flex shrink-0 items-center justify-between border-b border-border/50 bg-background/80 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="display text-lg tracking-tight">
            <BrowserClawWordmark />
          </Link>
          {plan && (
            <div className="hidden sm:flex items-center gap-2">
              <div className="group relative">
                <button className="rounded-md bg-muted/50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground hover:bg-muted">
                  Prompt
                </button>
                <div className="absolute left-0 top-full z-50 hidden w-72 rounded-lg border border-border bg-card p-3 shadow-lg group-hover:block">
                  <p className="text-sm text-foreground">{plan.prompt}</p>
                </div>
              </div>
              <div className="group relative">
                <button className="rounded-md bg-primary/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-primary hover:bg-primary/20">
                  Plan
                </button>
                <div className="absolute left-0 top-full z-50 hidden w-72 rounded-lg border border-border bg-card p-3 shadow-lg group-hover:block">
                  <p className="text-sm text-foreground">{plan.plan}</p>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 sm:gap-4">
          <ThemeToggle />
          <button
            onClick={() => {
              setShowCancelConfirm(true);
            }}
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 transition-all hover:bg-red-500/20 hover:border-red-500/50"
          >
            Cancel
          </button>
          <span className="font-[family-name:var(--font-jetbrains-mono)] text-sm tabular-nums text-muted-foreground">
            {minutes}:{seconds.toString().padStart(2, '0')}
          </span>
        </div>
      </nav>

      {isLocalBrowserMode() ? (
        <RunConsole
          entries={entries}
          chatInput={chatInput}
          onChatInputChange={setChatInput}
          onSubmit={() => {
            void handleRespond();
          }}
          pendingQuestion={pendingQuestion}
          isSending={isSending}
          chatInputRef={chatInputRef}
          variant="local"
        />
      ) : (
        <>
          <div className="relative flex-1 bg-black">
            {displayToken !== null && (
              <iframe
                referrerPolicy="no-referrer"
                src={vncUrlFor(displayToken)}
                className={`h-full w-full border-0 ${isDragging ? 'pointer-events-none' : ''}`}
                title="Browser stream"
              />
            )}
          </div>
          <RunConsole
            entries={entries}
            chatInput={chatInput}
            onChatInputChange={setChatInput}
            onSubmit={() => {
              void handleRespond();
            }}
            pendingQuestion={pendingQuestion}
            isSending={isSending}
            chatInputRef={chatInputRef}
            variant="compact"
            onDraggingChange={setIsDragging}
          />
        </>
      )}

      {approval && <ActionApproval runId={id} approval={approval} />}
      {showCancelConfirm && (
        <ConfirmDialog
          title="Cancel this run?"
          description="The browser session will be stopped and any progress will be lost."
          confirmLabel="Cancel run"
          cancelLabel="Keep running"
          destructive
          onCancel={() => {
            setShowCancelConfirm(false);
          }}
          onConfirm={() => {
            setShowCancelConfirm(false);
            void fetch(`/api/v1/runs/${id}`, { method: 'DELETE' }).catch(() => {
              /* noop */
            });
            setStatus('failed');
            setError('Run cancelled');
          }}
        />
      )}
    </div>
  );
}
