import { app } from 'electron';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import type { WriteStream } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ServiceState } from '../shared/api';

const HEALTH_TIMEOUT_MS = 30_000;
const HEALTH_POLL_MS = 150;
const OUTPUT_TAIL_CHARS = 2_000;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(port);
      });
    });
  });
}

/**
 * Runs the browserclaw-agent service (src/Services/Browser) as a child process of the app,
 * using the app's own Node runtime. The service listens on loopback only, on a port picked
 * at launch, and accepts only requests carrying a token generated for this launch.
 */
export class AgentService {
  readonly token = randomBytes(24).toString('hex');
  private port = 0;
  private child: ChildProcess | null = null;
  private log: WriteStream | null = null;
  private state: ServiceState = { status: 'starting' };
  private stopping = false;
  private outputTail = '';
  private readonly listeners = new Set<(state: ServiceState) => void>();

  get baseUrl(): string {
    return `http://127.0.0.1:${String(this.port)}`;
  }

  getState(): ServiceState {
    return this.state;
  }

  onState(listener: (state: ServiceState) => void): void {
    this.listeners.add(listener);
  }

  private setState(state: ServiceState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  /** Packaged: Resources/service. From source: .stage/service, staged by `npm run build:service`. */
  private serviceDir(): string {
    return app.isPackaged ? join(process.resourcesPath, 'service') : join(app.getAppPath(), '.stage', 'service');
  }

  async start(): Promise<void> {
    const dist = join(this.serviceDir(), 'dist');
    // Test seam: the end-to-end test swaps the entry for one that points the service at a
    // stub model. Honored only when BROWSERCLAW_DESKTOP_TEST=1.
    const testEntry =
      process.env.BROWSERCLAW_DESKTOP_TEST === '1' ? process.env.BROWSERCLAW_DESKTOP_SERVICE_ENTRY : undefined;
    const entry = testEntry !== undefined && testEntry !== '' ? testEntry : join(dist, 'server.js');
    if (!existsSync(entry)) {
      this.setState({ status: 'failed', error: `The agent service is missing (${entry}).` });
      return;
    }

    const userData = app.getPath('userData');
    const logDir = join(userData, 'logs');
    mkdirSync(logDir, { recursive: true });
    this.log = createWriteStream(join(logDir, 'service.log'), { flags: 'a' });
    this.port = await freePort();

    const child = spawn(process.execPath, [entry], {
      // The app bundle is read-only once signed, so the service works out of the data folder.
      cwd: userData,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        BROWSERCLAW_SERVICE_DIST: dist,
        HOST: '127.0.0.1',
        PORT: String(this.port),
        BROWSER_INTERNAL_TOKEN: this.token,
        BROWSER_HEADLESS: 'false',
        ENABLE_USER_INTERJECTION: 'true',
        PROMPT_LOG_DIR: join(userData, 'prompts'),
        MAX_SESSIONS: '10',
        SESSION_IDLE_TIMEOUT_MS: '900000',
        // The per-IP limit protects the hosted playground. One local user needs none.
        RATE_LIMIT_MAX: '1000000',
        RATE_LIMIT_WINDOW_MS: '86400000',
        // The service's skill, lesson and trajectory stores still speak S3 only. These
        // placeholders let it start without one; it then runs without a skill catalog.
        // Remove them when the local-disk stores land.
        MINIO_ENDPOINT: 'http://127.0.0.1:9',
        MINIO_ACCESS_KEY: 'unused',
        MINIO_SECRET_KEY: 'unused',
        MINIO_BUCKET: 'unused',
      },
    });
    this.child = child;

    const capture = (chunk: Buffer): void => {
      this.log?.write(chunk);
      this.outputTail = (this.outputTail + chunk.toString('utf8')).slice(-OUTPUT_TAIL_CHARS);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.once('exit', (code) => {
      this.child = null;
      if (this.stopping) return;
      const lastLine = this.outputTail.trim().split('\n').pop() ?? '';
      this.setState({
        status: 'failed',
        error: `The agent service stopped (exit code ${String(code)}). ${lastLine}`.trim(),
      });
    });

    if (await this.waitUntilHealthy(child)) {
      this.setState({ status: 'ready' });
    } else if (child.exitCode === null) {
      this.setState({ status: 'failed', error: 'The agent service did not start in time.' });
    }
  }

  private async waitUntilHealthy(child: ChildProcess): Promise<boolean> {
    const deadline = Date.now() + HEALTH_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) return false;
      try {
        const response = await fetch(`${this.baseUrl}/health`);
        if (response.ok) return true;
      } catch {
        // Not listening yet.
      }
      await delay(HEALTH_POLL_MS);
    }
    return false;
  }

  stop(): void {
    this.stopping = true;
    this.child?.kill('SIGTERM');
    this.log?.end();
  }
}
