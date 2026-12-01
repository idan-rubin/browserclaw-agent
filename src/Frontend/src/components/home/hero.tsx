'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CursorTag } from '@/components/home/cursor-tag';
import { BrowserWindow, RefBadge } from '@/components/home/window';
import { KEELA_VERSION } from '@/lib/keela';

type View = 'human' | 'agent';

const PIN_QUERY =
  '(min-width: 64rem) and (min-height: 600px) and (max-height: 1500px) and (prefers-reduced-motion: no-preference)';

const CLICKED_REF = 'e21';

const FORM_FIELDS: { label: string; value: string; ref: string; select: boolean }[] = [
  { label: 'Mailing address', value: '18 Harbor Row, Apt 4B', ref: 'e8', select: false },
  { label: 'License class', value: 'Class D, passenger', ref: 'e12', select: true },
];

const CONFIRM = { label: 'Details are correct', ref: 'e18' };

const PAYMENT_FIELDS = ['Card number', 'Security code'];

const SNAPSHOT_LINES: { role: string; name: string; ref: string }[] = [
  { role: 'textbox', name: 'Mailing address', ref: 'e8' },
  { role: 'combobox', name: 'License class', ref: 'e12' },
  { role: 'checkbox', name: CONFIRM.label, ref: CONFIRM.ref },
  { role: 'button', name: 'Continue', ref: CLICKED_REF },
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
                Keela is a web browser with a window for your agent. You sign in. It clicks. Take the window back any
                time.
              </p>
              <p className="hero-note">
                Keela {KEELA_VERSION} &middot; Apple Silicon &middot; macOS 13 or later &middot; MIT
              </p>
            </div>
            <p className="sr-only">
              Illustration: the Keela agent window shows step 3 of a driver&apos;s license renewal, signed in. Switching
              to what the agent reads gives every control a numbered ref and lists the page as text; the agent then
              clicks ref {CLICKED_REF}, Continue, and stops at the payment step for you to take over.
            </p>
            <div className="hero-stage">
              <BrowserWindow
                tab="Renew license"
                address="dmv.example/renew"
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
                    <div className="renew">
                      <div className="renew-site">
                        <span className="renew-agency">
                          <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinejoin="round"
                          >
                            <path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 10 4.1-1.8 7-5.6 7-10V6z" />
                          </svg>
                          Department of Motor Vehicles
                        </span>
                        <span className="renew-user">Signed in</span>
                      </div>
                      <div className="renew-title">Renew driver&apos;s license</div>
                      <div className="renew-progress">
                        <span className="renew-bar">
                          <span />
                          <span />
                          <span />
                          <span />
                          <span />
                        </span>
                        <span>
                          Step{' '}
                          <span className="renew-swap">
                            <span>3</span>
                            <span>4</span>
                          </span>{' '}
                          of 5
                        </span>
                      </div>
                      <div className="renew-card">
                        <div className="renew-step">
                          {FORM_FIELDS.map((field, i) => (
                            <div key={field.ref} className="renew-row">
                              <span className="renew-field">
                                <span className="renew-label">{field.label}</span>
                                <span>{field.value}</span>
                              </span>
                              {field.select && (
                                <svg
                                  className="renew-chevron"
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="m6 9 6 6 6-6" />
                                </svg>
                              )}
                              <RefBadge id={field.ref} delay={70 * i} />
                            </div>
                          ))}
                          <div className="renew-row">
                            <span className="renew-check">
                              <svg
                                width="12"
                                height="12"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="m5 12 5 5 9-10" />
                              </svg>
                            </span>
                            <span className="renew-field">{CONFIRM.label}</span>
                            <RefBadge id={CONFIRM.ref} delay={140} />
                          </div>
                          <div className="renew-row renew-foot">
                            <span className="renew-hint">Next: payment. You enter the card.</span>
                            <span className="renew-go">Continue</span>
                            <RefBadge id={CLICKED_REF} target delay={210} />
                          </div>
                        </div>
                        <div className="renew-step renew-pay">
                          <div className="renew-row">
                            <span className="renew-field">
                              <span className="renew-label">Renewal fee</span>
                              <span>$64.50</span>
                            </span>
                          </div>
                          {PAYMENT_FIELDS.map((label, i) => (
                            <div key={label} className="renew-row">
                              <span className="renew-field">
                                <span className="renew-label">{label}</span>
                                <span className="renew-yours">
                                  {i === 0 && <span className="caret" />}
                                  Yours to enter
                                </span>
                              </span>
                            </div>
                          ))}
                          <div className="renew-row renew-foot">
                            <span className="renew-hint">Codex stopped here. Take control to pay.</span>
                            <span className="renew-go renew-go-quiet">Pay and submit</span>
                          </div>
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
