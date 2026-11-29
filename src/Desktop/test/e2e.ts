// End-to-end smoke test. It launches the real app (from source, or a packaged build when
// BROWSERCLAW_DESKTOP_EXECUTABLE is set), saves a model key through the UI, runs one task
// against a local page in a real Chrome window, and checks the answer the app shows.
// A local stub stands in for the model, so the test needs no API key and no network.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';

const desktop = resolve(__dirname, '..');
const outDir = join(desktop, 'dist', 'e2e');
const NAME = 'Ada';

const PAGE = `<!doctype html><title>Sign up</title><h1>Sign up</h1><input placeholder="Name" id="n">
<button onclick="this.textContent='Hello '+document.getElementById('n').value">Go</button>`;

function listen(server: Server): Promise<number> {
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      done((server.address() as AddressInfo).port);
    });
  });
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((done, fail) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
    });
    request.on('end', () => {
      done(body);
    });
    request.on('error', fail);
  });
}

/** Picks the next reply from what the service sent, the way a model would from the snapshot. */
function decide(conversation: string): Record<string, unknown> {
  if (conversation.includes('content moderation filter')) return { allowed: true };
  if (conversation.includes(`button "Hello ${NAME}"`)) {
    return { action: 'done', reasoning: 'The button now greets the user.', answer: `Hello ${NAME}` };
  }
  const textbox = /textbox "Name"[^\n]*\[ref=(e\d+)\]([^\n]*)/.exec(conversation);
  if (textbox !== null && !textbox[2].includes(NAME)) {
    return { action: 'type', reasoning: 'Fill in the name.', ref: textbox[1], text: NAME };
  }
  const button = /button "Go"[^\n]*\[ref=(e\d+)\]/.exec(conversation);
  if (button !== null) return { action: 'click', reasoning: 'Press Go.', ref: button[1] };
  return { action: 'wait', reasoning: 'Nothing to act on yet.' };
}

function conversationOf(rawBody: string): string {
  const parsed: unknown = JSON.parse(rawBody);
  if (typeof parsed !== 'object' || parsed === null || !('messages' in parsed) || !Array.isArray(parsed.messages)) {
    return '';
  }
  return parsed.messages
    .map((message: unknown) => {
      if (typeof message !== 'object' || message === null || !('content' in message)) return '';
      return typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
    })
    .join('\n');
}

function stubModel(): Server {
  return createServer((request, response) => {
    void readBody(request).then((rawBody) => {
      const content = JSON.stringify(decide(conversationOf(rawBody)));
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          id: 'stub',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
    });
  });
}

function environment(extra: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) merged[key] = value;
  }
  return { ...merged, ...extra };
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const site = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(PAGE);
  });
  const stub = stubModel();
  const sitePort = await listen(site);
  const stubPort = await listen(stub);
  const userData = mkdtempSync(join(tmpdir(), 'browserclaw-e2e-'));

  const packaged = process.env.BROWSERCLAW_DESKTOP_EXECUTABLE ?? '';
  const args = packaged !== '' ? [] : [desktop];
  if (process.platform === 'linux') args.push('--no-sandbox', '--password-store=basic');

  const app = await electron.launch({
    ...(packaged !== '' ? { executablePath: packaged } : {}),
    args,
    cwd: desktop,
    env: environment({
      BROWSERCLAW_DESKTOP_TEST: '1',
      BROWSERCLAW_DESKTOP_USER_DATA: userData,
      BROWSERCLAW_DESKTOP_SERVICE_ENTRY: join(desktop, 'dist', 'tools', 'test', 'stub-service-entry.js'),
      BROWSERCLAW_TEST_LLM_BASE_URL: `http://127.0.0.1:${String(stubPort)}/v1`,
      SSRF_ALLOW_PRIVATE: 'true',
    }),
  });

  const page = await app.firstWindow();
  try {
    await page.waitForSelector('#service[data-status="ready"]', { timeout: 60_000 });
    await page.selectOption('#provider', 'openai');
    await page.fill('#api-key', 'stub-key');
    await page.click('#save-model');
    await page.waitForSelector('#run:not([disabled])', { timeout: 15_000 });

    await page.fill('#prompt', `Type ${NAME} into the Name field, press Go, and report what the button says.`);
    await page.fill('#start-url', `http://127.0.0.1:${String(sitePort)}/`);
    await page.click('#run');

    const answer = page.locator('.run[data-status="done"] .answer');
    await answer.waitFor({ timeout: 120_000 });
    const shown = (await answer.textContent()) ?? '';
    await page.screenshot({ path: join(outDir, 'app.png') });
    if (!shown.includes(`Hello ${NAME}`)) throw new Error(`The app showed an unexpected answer: ${shown}`);
    console.log(`PASS: the task completed and the app shows "${shown}"`);
  } catch (err) {
    await page.screenshot({ path: join(outDir, 'failure.png') }).catch(() => undefined);
    try {
      console.error(readFileSync(join(userData, 'logs', 'service.log'), 'utf8').slice(-4000));
    } catch {
      console.error('No service log was written.');
    }
    throw err;
  } finally {
    await app.close();
    site.close();
    stub.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
