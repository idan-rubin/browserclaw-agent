'use client';

import { useState } from 'react';
import { CursorTag } from '@/components/home/cursor-tag';
import { BrowserWindow, RefBadge } from '@/components/home/window';

const STEPS: { title: string; body: string }[] = [
  {
    title: 'Agents that act',
    body: 'Codex attaches through the browserclaw library to the agent window, so it can click and type as well as read.',
  },
  {
    title: 'Take control. Hand back.',
    body: 'Take the window to sign in or correct a step. When you hand it back, Codex makes a new connection and reads the page you left open.',
  },
  {
    title: 'Read a shared page',
    body: 'Share one page you are signed in to. The app loads it out of sight each time Codex asks and returns its title and visible text.',
  },
  {
    title: 'No API key',
    body: 'Codex uses its own model access. The app asks for no API key.',
  },
];

export function DesktopTour() {
  const [step, setStep] = useState(0);

  return (
    <div className="desktop reveal" data-step={step}>
      <div className="desktop-tabs" role="group" aria-label="What browserclaw desktop does">
        {STEPS.map((item, i) => (
          <button
            key={item.title}
            type="button"
            className="desktop-tab"
            aria-pressed={i === step}
            onClick={() => {
              setStep(i);
            }}
            onAnimationEnd={() => {
              setStep((i + 1) % STEPS.length);
            }}
          >
            <small>{String(i + 1).padStart(2, '0')}</small>
            {item.title}
            <span className="desktop-tab-bar" />
          </button>
        ))}
      </div>
      <div className="desktop-body">
        <div>
          {STEPS.map((item, i) => (
            <div key={item.title} className="desktop-copy" hidden={i !== step}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </div>
          ))}
        </div>
        <div className="desktop-stage" aria-hidden>
          <div className="desktop-viz">
            <div className="desktop-shot desktop-shot-agent">
              <BrowserWindow
                tab="Checkout"
                address="shop.example/checkout"
                agent
                toolbar={
                  <>
                    <span className="win-status" data-driver="agent">
                      Agent connected
                    </span>
                    <span className="win-status" data-driver="you">
                      You have control
                    </span>
                    <span className="win-button" data-driver="agent">
                      Take control
                    </span>
                    <span className="win-button win-button-quiet" data-driver="you">
                      Hand back
                    </span>
                  </>
                }
              >
                <div className="win-body">
                  <div className="shop" data-driver="agent">
                    <div className="shop-title">Your order</div>
                    <div className="shop-row">
                      <span>1 item, standard shipping</span>
                      <RefBadge id="e9" />
                    </div>
                    <div className="shop-row">
                      <span>Saved address</span>
                      <RefBadge id="e12" />
                    </div>
                    <div className="shop-button">
                      Place order <RefBadge id="e14" on />
                    </div>
                  </div>
                  <div className="shop" data-driver="you">
                    <div className="shop-title">Sign in to continue</div>
                    <div className="shop-row shop-field">
                      <span>Email</span>
                    </div>
                    <div className="shop-row shop-field">
                      <span>Password</span>
                      <span>&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</span>
                    </div>
                    <div className="shop-button">Continue</div>
                  </div>
                  <span className="win-cursor desktop-cursor-agent" data-driver="agent">
                    <CursorTag tone="solid" size="sm">
                      Codex
                    </CursorTag>
                  </span>
                  <span className="win-cursor desktop-cursor-you" data-driver="you">
                    <CursorTag size="sm">You</CursorTag>
                  </span>
                </div>
              </BrowserWindow>
            </div>
            <div className="desktop-shot desktop-shot-home">
              <BrowserWindow tab="browserclaw" address="browserclaw://agents">
                <div className="win-body">
                  <div className="desktop-home">
                    <div className="desktop-home-brand">
                      browser<span>claw</span>
                    </div>
                    <div className="desktop-home-cards">
                      <div className="desktop-home-card" data-card="connect">
                        <b>Connect Codex</b>
                        <span>Install Node.js 22 or later, then copy and run the setup command in Terminal.</span>
                        <span className="desktop-home-button">Copy setup command</span>
                      </div>
                      <div className="desktop-home-card" data-card="share">
                        <b>Share a page with Codex</b>
                        <span>
                          Give Codex read-only access to the text of one page, as you see it signed in to browserclaw.
                        </span>
                        <span className="desktop-home-field">https://</span>
                        <span className="desktop-home-button">Share page</span>
                      </div>
                    </div>
                  </div>
                </div>
              </BrowserWindow>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
