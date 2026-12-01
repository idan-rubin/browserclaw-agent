'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CursorTag } from '@/components/home/cursor-tag';
import { DownloadActions } from '@/components/home/download-actions';
import { BrowserWindow, RefBadge } from '@/components/home/window';
import { KEELA_VERSION } from '@/lib/keela';

type View = 'human' | 'agent';

const PIN_QUERY =
  '(min-width: 64rem) and (min-height: 600px) and (max-height: 1500px) and (prefers-reduced-motion: no-preference)';

const CLICKED_REF = 'e21';

const TODO_ITEMS: { label: string; ref: string }[] = [
  { label: 'Buy groceries', ref: 'e21' },
  { label: 'Book dentist', ref: 'e25' },
];

const TODO_FILTERS: { label: string; ref: string }[] = [
  { label: 'All', ref: 'e32' },
  { label: 'Active', ref: 'e34' },
  { label: 'Completed', ref: 'e36' },
];

const SNAPSHOT_LINES: { role: string; name: string; ref: string }[] = [
  { role: 'textbox', name: 'What needs to be done?', ref: 'e8' },
  { role: 'checkbox', name: 'Toggle Todo', ref: 'e21' },
  { role: 'checkbox', name: 'Toggle Todo', ref: 'e25' },
  { role: 'link', name: 'All', ref: 'e32' },
  { role: 'link', name: 'Active', ref: 'e34' },
  { role: 'link', name: 'Completed', ref: 'e36' },
];

function subscribeToPin(onChange: () => void) {
  const query = window.matchMedia(PIN_QUERY);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

function readPin() {
  return window.matchMedia(PIN_QUERY).matches;
}

function readPinOnServer() {
  return false;
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const pinned = useSyncExternalStore(subscribeToPin, readPin, readPinOnServer);
  const [zone, setZone] = useState(0);
  const [gone, setGone] = useState(false);
  const [choice, setChoice] = useState<View | null>(null);

  useEffect(() => {
    const hero = ref.current;
    if (!pinned || hero === null) return;
    let frame = 0;
    let progress: number | null = null;
    let lastZone = -1;
    const tick = () => {
      frame = 0;
      const rect = hero.getBoundingClientRect();
      const scrolled = clamp(-rect.top / Math.max(1, rect.height - window.innerHeight));
      const eased = clamp(scrolled / 0.78);
      const target = eased * eased * (3 - 2 * eased);
      progress = progress === null ? target : progress + (target - progress) * 0.22;
      if (Math.abs(target - progress) < 0.002) progress = target;
      else frame = requestAnimationFrame(tick);
      hero.style.setProperty('--p', progress.toFixed(4));
      setGone(progress > 0.45);
      const nextZone = scrolled < 0.42 ? 0 : scrolled < 0.8 ? 1 : 2;
      if (nextZone !== lastZone) {
        lastZone = nextZone;
        setZone(nextZone);
        setChoice(null);
      }
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      hero.style.removeProperty('--p');
    };
  }, [pinned]);

  const view: View = choice ?? (pinned && zone === 0 ? 'human' : 'agent');
  const done = view === 'agent' && (!pinned || zone === 2);

  return (
    <section
      ref={ref}
      className="hero"
      data-view={view}
      data-done={done ? '' : undefined}
      data-live={pinned ? '' : undefined}
      data-gone={pinned && gone ? '' : undefined}
    >
      <div className="hero-pin">
        <div className="hero-panel">
          <div className="hero-frame home-wrap">
            <div className="hero-copy">
              <h1 className="hero-title">
                <span>Let the agent</span>{' '}
                <span>
                  <span className="hero-hit">
                    click through
                    <span className="hero-hit-ref" aria-hidden>
                      {CLICKED_REF}
                    </span>
                    <CursorTag className="hero-hit-cursor" aria-hidden>
                      Codex
                    </CursorTag>
                  </span>
                </span>{' '}
                <span>for you.</span>
              </h1>
              <p className="hero-lede">
                keela is a web browser with a window for your agent. You sign in. It clicks. Take the window back any
                time.
              </p>
              <DownloadActions label="Download for macOS" className="hero-actions" />
              <p className="hero-note">
                keela {KEELA_VERSION} &middot; Apple Silicon &middot; macOS 13 or later &middot; MIT
              </p>
            </div>
            <p className="sr-only">
              Illustration: the keela agent window shows a to-do page. Switching to what the agent reads gives every
              control a numbered ref and lists the page as text; the agent then clicks ref {CLICKED_REF}.
            </p>
            <div className="hero-stage">
              <BrowserWindow
                tab="TodoMVC"
                address="demo.playwright.dev/todomvc"
                agent
                detailed
                toolbar={
                  <>
                    <span className="win-status">Agent connected</span>
                    <span className="win-button">Take control</span>
                  </>
                }
              >
                <div className="win-body win-split">
                  <div className="win-page">
                    <div className="todo">
                      <div className="todo-title">todos</div>
                      <div className="todo-card">
                        <div className="todo-row">
                          <span className="todo-label todo-placeholder">What needs to be done?</span>
                          <RefBadge id="e8" />
                        </div>
                        {TODO_ITEMS.map((item, i) => (
                          <div
                            key={item.ref}
                            className={item.ref === CLICKED_REF ? 'todo-row todo-target' : 'todo-row'}
                          >
                            <span className="todo-check">
                              <svg
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3.4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="m5 12 5 5 9-10" />
                              </svg>
                            </span>
                            <span className="todo-label">{item.label}</span>
                            <RefBadge id={item.ref} target={item.ref === CLICKED_REF} delay={70 * (i + 1)} />
                          </div>
                        ))}
                        <div className="todo-row todo-foot">
                          <span>
                            <span className="todo-count-before">2 items left</span>
                            <span className="todo-count-after">1 item left</span>
                          </span>
                          <span className="todo-filters">
                            {TODO_FILTERS.map((filter, i) => (
                              <span key={filter.ref}>
                                {filter.label}
                                <RefBadge id={filter.ref} delay={210 + 50 * i} />
                              </span>
                            ))}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="win-cursor">
                      <CursorTag tone="solid" size="sm">
                        Codex
                      </CursorTag>
                    </span>
                  </div>
                  <div className="snap">
                    <div className="snap-inner">
                      <div className="snap-title">snapshot</div>
                      <div className="snap-code">
                        <span className="snap-line snap-command">await page.snapshot()</span>
                        {SNAPSHOT_LINES.map((line, i) => (
                          <span
                            key={line.ref}
                            className={line.ref === CLICKED_REF ? 'snap-line snap-out snap-pick' : 'snap-line snap-out'}
                            style={{ transitionDelay: `${String(300 + 60 * i)}ms` }}
                          >
                            - {line.role} <em>&quot;{line.name}&quot;</em> <b>[ref={line.ref}]</b>
                          </span>
                        ))}
                        <span className="snap-line snap-command snap-late">
                          await page.click(<b>&apos;{CLICKED_REF}&apos;</b>)
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </BrowserWindow>
              <div className="view-switch" role="group" aria-label="Who is looking at the page">
                <button
                  type="button"
                  aria-pressed={view === 'human'}
                  onClick={() => {
                    setChoice('human');
                  }}
                >
                  You see
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'agent'}
                  onClick={() => {
                    setChoice('agent');
                  }}
                >
                  Agent reads
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
