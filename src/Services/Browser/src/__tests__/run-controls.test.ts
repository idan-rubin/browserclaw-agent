import { afterEach, describe, it, expect, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { EventEmitter } from 'node:events';
import { createSession, closeAllSessions, sessionCount } from '../session-manager.js';
import { handleRequest } from '../routes.js';
import { residentialHost, shouldProxyUrl } from '../proxy.js';

vi.hoisted(() => {
  vi.stubEnv('BROWSER_INTERNAL_TOKEN', 'fixture-secret');
  vi.stubEnv('MAX_SESSIONS', '10');
  vi.stubEnv('MAX_SESSIONS_PER_IP', '1');
  vi.stubEnv('SESSION_IDLE_TIMEOUT_MS', '360000');
  vi.stubEnv('RESIDENTIAL_DOMAINS', 'Example.org');
  for (const name of ['HOST', 'PORT', 'USERNAME', 'PASSWORD']) vi.stubEnv('IPROYAL_' + name, 'fixture');
});
const issueToken = vi.fn(() => crypto.randomUUID());
vi.mock('../session-display.js', () => ({
  perSessionDisplayEnabled: () => true,
  startSessionDisplay: () => Promise.resolve({ chromeArgs: [], issueToken, close: vi.fn() }),
}));
vi.mock('../prompt-log.js', () => ({ logPrompt: vi.fn() }));
vi.mock('../agent-loop.js', () => ({
  runAgentLoop: () =>
    new Promise(() => {
      /* Remain active until the test closes the session. */
    }),
}));
vi.mock('../port-probe.js', () => ({ isPortFree: () => Promise.resolve(true) }));
vi.mock('browserclaw', () => ({
  BrowserClaw: {
    launch: () => Promise.resolve({ currentPage: () => Promise.resolve({}), stop: () => Promise.resolve() }),
  },
}));
vi.mock('../trajectory-store.js', () => ({ loadTrajectory: vi.fn().mockResolvedValue(null) }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const client = 'a'.repeat(32);
const other = 'b'.repeat(32);
function start(id: string, ip: string, key: string, headless = true) {
  return createSession('Search for example.org', undefined, headless, ip, 'client:' + id, true, {
    provider: 'openai',
    model: 'fixture',
    api_key: key,
  });
}
async function invoke(id: string, owner: string | undefined, method = 'GET', suffix = '') {
  const req = {
    headers: { 'x-client-id': owner },
    method,
    url: '/api/v1/sessions/' + id + suffix,
  } as unknown as IncomingMessage;
  const res = Object.assign(new EventEmitter(), { writeHead: vi.fn(), end: vi.fn(), write: vi.fn() });
  await handleRequest(req, res as unknown as ServerResponse);
  res.emit('close');
  return res.writeHead.mock.calls[0][0] as number;
}

afterEach(async () => {
  await closeAllSessions();
});

describe('run controls', () => {
  it('reserves per-provider, owner and network limits during startup and after launch', async () => {
    const running = start(client, '192.0.2.1', 'first');
    await expect(start(client, '192.0.2.2', 'second')).rejects.toMatchObject({ statusCode: 429 });
    await expect(start(other, '192.0.2.2', 'first')).rejects.toMatchObject({ statusCode: 429 });
    await expect(start(other, '192.0.2.1', 'second')).rejects.toMatchObject({ statusCode: 429 });
    await running;
    await expect(start(other, '192.0.2.2', 'first')).rejects.toMatchObject({ statusCode: 429 });
    expect(sessionCount()).toBe(1);
    await closeAllSessions();
    await expect(start(other, '192.0.2.2', 'first')).resolves.toMatchObject({ session: { status: 'pending' } });
  });
  it('requires the owner on all live operations and allows that owner to close the run', async () => {
    const {
      session: { id },
    } = await start(client, '192.0.2.1', 'first');
    expect(await invoke(id, undefined)).toBe(403);
    expect(await invoke(id, other)).toBe(404);
    expect(await invoke(id, other, 'GET', '/stream')).toBe(404);
    expect(await invoke(id, other, 'POST', '/respond')).toBe(404);
    expect(await invoke(id, other, 'DELETE')).toBe(404);
    expect(await invoke(id, client, 'POST', '/display')).toBe(404);
    expect(await invoke(id, client)).toBe(200);
    expect(await invoke(id, client, 'GET', '/stream')).toBe(200);
    expect(await invoke(id, client, 'DELETE')).toBe(200);
    expect(sessionCount()).toBe(0);
  });
  it('renews the owner’s display independently of the event stream', async () => {
    const {
      session: { id },
    } = await start(client, '192.0.2.1', 'first', false);
    expect(await invoke(id, undefined, 'POST', '/display')).toBe(403);
    expect(await invoke(id, other, 'POST', '/display')).toBe(404);
    expect(issueToken).not.toHaveBeenCalled();
    expect(await invoke(id, client, 'POST', '/display')).toBe(200);
    expect(await invoke(id, client, 'POST', '/display')).toBe(200);
    expect(issueToken).toHaveBeenCalledTimes(2);
    expect(sessionCount()).toBe(1);
    await closeAllSessions();
    expect(await invoke(id, client, 'POST', '/display')).toBe(404);
  });

  it('selects paid egress using only the current destination host', () => {
    expect(shouldProxyUrl('https://WWW.example.org./search')).toBe(true);
    expect(shouldProxyUrl('https://example.org')).toBe(true);
    expect(shouldProxyUrl('https://other.example/?q=example.org')).toBe(false);
    expect(shouldProxyUrl('https://notexample.org')).toBe(false);
    expect(shouldProxyUrl('example.org')).toBe(false);
    expect(residentialHost('example.org.invalid')).toBe(false);
  });
});
