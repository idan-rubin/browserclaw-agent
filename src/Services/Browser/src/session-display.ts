import { displayTicket } from './owner.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from './types.js';
import { logger } from './logger.js';

export interface SessionDisplay {
  chromeArgs: string[];
  issueToken: () => string;
  close: () => void;
}

const FIRST_DISPLAY = 100;
const FIRST_VNC_PORT = 5910;
const SLOT_COUNT = 100;
const READY_TIMEOUT_MS = 5_000;
const READY_POLL_MS = 50;

const usedSlots = new Set<number>();

export function perSessionDisplayEnabled(): boolean {
  return process.env.PER_SESSION_DISPLAY === 'true';
}

function tokenDir(): string {
  return process.env.VNC_TOKEN_DIR ?? '/tmp/vnc-tokens';
}

function displaySize(): { width: string; height: string } {
  return { width: process.env.DISPLAY_WIDTH ?? '1920', height: process.env.DISPLAY_HEIGHT ?? '1080' };
}

function claimSlot(): number {
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    if (!usedSlots.has(slot) && !existsSync(`/tmp/.X11-unix/X${String(FIRST_DISPLAY + slot)}`)) {
      usedSlots.add(slot);
      return slot;
    }
  }
  throw new HttpError(503, 'No free displays available');
}

async function waitForSocket(socketPath: string, proc: ChildProcess): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (!existsSync(socketPath)) {
    if (proc.exitCode !== null) throw new Error(`Xvfb exited with code ${String(proc.exitCode)}`);
    if (Date.now() > deadline) throw new Error('Xvfb did not start in time');
    await new Promise((r) => setTimeout(r, READY_POLL_MS));
  }
}

function stop(proc: ChildProcess | null): void {
  if (proc !== null && proc.exitCode === null) proc.kill('SIGTERM');
}

export async function startSessionDisplay(sessionId: string, owner: string, secret: string): Promise<SessionDisplay> {
  const slot = claimSlot();
  const displayNumber = FIRST_DISPLAY + slot;
  const display = `:${String(displayNumber)}`;
  const vncPort = FIRST_VNC_PORT + slot;
  const tickets = new Map<string, NodeJS.Timeout>();
  const { width, height } = displaySize();

  let xvfb: ChildProcess | null = null;
  let vnc: ChildProcess | null = null;
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    for (const [file, timer] of tickets) {
      clearTimeout(timer);
      rmSync(file, { force: true });
    }
    tickets.clear();
    stop(vnc);
    stop(xvfb);
    usedSlots.delete(slot);
  };

  try {
    xvfb = spawn('Xvfb', [display, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp'], {
      stdio: 'ignore',
    });
    await waitForSocket(`/tmp/.X11-unix/X${String(displayNumber)}`, xvfb);

    vnc = spawn(
      'x11vnc',
      [
        '-display',
        display,
        '-rfbport',
        String(vncPort),
        '-localhost',
        '-forever',
        '-shared',
        '-viewonly',
        '-nopw',
        '-nosel',
        '-noclipboard',
        '-nosetclipboard',
        '-quiet',
      ],
      { stdio: 'ignore' },
    );

    mkdirSync(tokenDir(), { recursive: true });
  } catch (err) {
    close();
    throw err;
  }

  logger.info({ sessionId, display, vncPort }, 'Started session display');

  return {
    issueToken: () => {
      if (closed || tickets.size >= 16) throw new HttpError(429, 'Display unavailable');
      const token = displayTicket(owner, secret);
      const file = path.join(tokenDir(), token);
      writeFileSync(file, `${token}: 127.0.0.1:${String(vncPort)}\n`, { mode: 0o600, flag: 'wx' });
      tickets.set(
        file,
        setTimeout(() => {
          tickets.delete(file);
          rmSync(file, { force: true });
        }, 60_000).unref(),
      );
      return token;
    },
    chromeArgs: [`--display=${display}`, '--window-position=0,0', `--window-size=${width},${height}`],
    close,
  };
}
