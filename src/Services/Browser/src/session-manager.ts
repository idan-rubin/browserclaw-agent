import { BrowserClaw, type CrawlPage } from 'browserclaw';
import type { ServerResponse } from 'node:http';
import { isPortFree } from './port-probe.js';
import { HttpError } from './types.js';
import type {
  Session,
  SessionStatus,
  AgentLoopResult,
  SkillOutput,
  CatalogSkill,
  DomainSkillEntry,
  LlmConfig,
  UserMessage,
} from './types.js';
import { runAgentLoop } from './agent-loop.js';
import { generateSkill, generateSkillTags, mergeSkills } from './skill-generator.js';
import { advisorReview } from './advisor.js';
import { moderatePrompt } from './content-policy.js';
import { logPrompt } from './prompt-log.js';
import {
  requireEnv,
  requireEnvInt,
  USER_RESPONSE_TIMEOUT_MS,
  USER_INTERJECTION_ENABLED,
  MAX_INTERJECTIONS_PER_RUN,
  INTERJECTION_MIN_INTERVAL_MS,
} from './config.js';
import { getLLMCallCount, resetLLMCallCount, runWithLlmConfig, sanitizeErrorText } from './llm.js';
import { extractDomain, getSkillForDomain, getSkillsForDomains, saveSkill } from './skill-store.js';
import { saveLesson, extractDomainLessons, getLesson, userChosenDomains } from './lesson-store.js';
import { saveTrajectory, TRAJECTORY_STATUS } from './trajectory-store.js';
import { stampSSEPayload } from './sse-stamp.js';
import { ownerKey } from './owner.js';
import { ActionReview, ApprovalGate, assertPublicText } from './action-review.js';
import { logger } from './logger.js';
import { shouldProxyUrl, startSessionProxy, type SessionProxy } from './proxy.js';
import { perSessionDisplayEnabled, startSessionDisplay, type SessionDisplay } from './session-display.js';

interface ManagedSession {
  id: string;
  prompt: string;
  ip: string;
  owner: string;
  browser: BrowserClaw;
  page: CrawlPage;
  cdpPort: number;
  status: SessionStatus;
  createdAt: Date;
  lastActivityAt: Date;
  sseClients: Set<ServerResponse>;
  domain: string | null;
  startDomain: string | null;
  initialUrl?: string;
  approvals: ApprovalGate;
  result: AgentLoopResult | null;
  skill: SkillOutput | null;
  skillTags: string[];
  domainSkills: DomainSkillEntry[];
  abortController: AbortController;
  llmConfig: LlmConfig | undefined;
  providerIdentity: string;
  skipPostprocessing: boolean;
  pendingUserResponse: {
    resolve: (text: string) => void;
    reject: (err: Error) => void;
  } | null;
  /** Queue of user messages delivered while the agent was NOT blocked on ask_user. Drained at the top of each agent step. */
  userMessageQueue: UserMessage[];
  /** Per-session random token used to wrap user-interjection content in the LLM prompt so it can't spoof system instructions. */
  interjectionNonce: string;
  /** Running count of accepted interjections on this session — enforces the hard cap. */
  interjectionsReceived: number;
  /** Timestamp of the last accepted interjection — enforces the min-interval rate limit. */
  lastInterjectionAt: Date | null;
  proxy: SessionProxy | null;
  display: SessionDisplay | null;
  skipModeration: boolean;
  headless: boolean | undefined;
  proxySwapCount: number;
}

const MAX_SESSIONS = requireEnvInt('MAX_SESSIONS');
const SESSION_IDLE_TIMEOUT_MS = requireEnvInt('SESSION_IDLE_TIMEOUT_MS');
const SESSION_MAX_DURATION_MS = parseInt(process.env.SESSION_MAX_DURATION_MS ?? '1800000', 10);
const MAX_SSE_CLIENTS_PER_SESSION = 5;
const BASE_CDP_PORT = 9222;
const MIN_STEPS_FOR_SKILL = 3;
const MIN_STEPS_FOR_LESSON = 3;
const AUTO_CLOSE_DELAY_MS = 10_000;
const NON_ACTION_TYPES = new Set(['done', 'wait', 'fail', 'ask_user']);

const sessions = new Map<string, ManagedSession>();
const startingOwners = new Map<string, { ip: string; providerIdentity: string }>();
const configuredPerIp = Number(process.env.MAX_SESSIONS_PER_IP ?? '3');
const MAX_SESSIONS_PER_IP = Number.isInteger(configuredPerIp) && configuredPerIp > 0 ? configuredPerIp : 3;
let cleanupInterval: ReturnType<typeof setInterval> | null = null;

const CDP_PORT_SEARCH_LIMIT = 100;

async function launchBrowserWithCdpRetry(launchOpts: Parameters<typeof BrowserClaw.launch>[0]): Promise<BrowserClaw> {
  try {
    return await BrowserClaw.launch(launchOpts);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (!message.includes('Failed to start Chrome CDP')) throw err;
    logger.warn({ cdpPort: launchOpts?.cdpPort }, 'BrowserClaw.launch hit CDP-ready race — retrying after 2s');
    await new Promise((r) => setTimeout(r, 2000));
    return await BrowserClaw.launch(launchOpts);
  }
}

async function swapToProxiedBrowser(
  managed: ManagedSession,
  holder: { page: CrawlPage; browser?: BrowserClaw },
): Promise<void> {
  if (managed.proxy !== null) return;

  const sessionToken = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  const proxy = await startSessionProxy(sessionToken);

  let newCdpPort: number;
  try {
    newCdpPort = await nextAvailableCdpPort();
  } catch (err) {
    await proxy.close();
    throw err;
  }

  const launchOpts = {
    headless: managed.headless,
    noSandbox: process.platform === 'linux',
    cdpPort: newCdpPort,
    stealth: true,
    isolated: true,
    ssrfPolicy: { dangerouslyAllowPrivateNetwork: process.env.SSRF_ALLOW_PRIVATE === 'true' },
    chromeArgs: [...windowArgs(managed.headless, managed.display), `--proxy-server=${proxy.url}`],
  };

  let newBrowser: BrowserClaw;
  try {
    newBrowser = await launchBrowserWithCdpRetry(launchOpts);
  } catch (err) {
    await proxy.close();
    throw err;
  }

  let newPage: CrawlPage;
  try {
    newPage = await newBrowser.currentPage();
  } catch (err) {
    await newBrowser.stop().catch((stopErr: unknown) => {
      logger.warn({ sessionId: managed.id, err: stopErr }, 'Failed to stop orphaned proxied browser');
    });
    await proxy.close();
    throw err;
  }

  if (managed.abortController.signal.aborted || !sessions.has(managed.id)) {
    logger.info({ sessionId: managed.id }, 'Session closed mid-swap — disposing new browser and proxy');
    await newBrowser.stop().catch((stopErr: unknown) => {
      logger.warn({ sessionId: managed.id, err: stopErr }, 'Failed to stop orphaned proxied browser');
    });
    await proxy.close();
    return;
  }

  const oldBrowser = managed.browser;
  managed.browser = newBrowser;
  managed.page = newPage;
  managed.cdpPort = newCdpPort;
  managed.proxy = proxy;
  managed.proxySwapCount += 1;
  holder.page = newPage;
  holder.browser = newBrowser;

  logger.info({ sessionId: managed.id, newCdpPort }, 'Swapped to proxied browser');

  oldBrowser.stop().catch((err: unknown) => {
    logger.warn({ sessionId: managed.id, err }, 'Failed to stop old browser after proxy swap');
  });
}

async function nextAvailableCdpPort(): Promise<number> {
  for (let port = BASE_CDP_PORT; port < BASE_CDP_PORT + CDP_PORT_SEARCH_LIMIT; port++) {
    if (await isPortFree(port)) {
      // Purge any stale session entries claiming this port — their Chrome died silently.
      const stale: string[] = [];
      for (const [id, s] of sessions) {
        if (s.cdpPort === port) stale.push(id);
      }
      for (const id of stale) {
        logger.warn({ sessionId: id, port }, 'Evicting stale session — CDP port is actually free');
        await closeSession(id);
      }
      return port;
    }
  }
  throw new HttpError(503, 'No free CDP ports available');
}

function windowArgs(headless: boolean | undefined, display: SessionDisplay | null): string[] {
  if (display !== null) return display.chromeArgs;
  return headless === true ? [] : ['--start-maximized'];
}

function getManagedSession(sessionId: string): ManagedSession {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, `Session ${sessionId} not found`);
  return session;
}

export function emitSSE(sessionId: string, event: string, data: unknown): void {
  const managed = sessions.get(sessionId);
  if (!managed) return;
  const stamped = stampSSEPayload(event, data);
  const payload = `event: ${event}\ndata: ${JSON.stringify(stamped)}\n\n`;
  for (const client of managed.sseClients) {
    client.write(payload);
  }
}

export function authorizeSession(id: string, owner: string): void {
  if (sessions.get(id)?.owner !== owner) throw new HttpError(404, 'Session not found');
}

export function respondToApproval(id: string, challenge: string, approved: boolean): void {
  getManagedSession(id).approvals.respond(challenge, approved);
}

export function issueDisplayToken(id: string): string | undefined {
  return getManagedSession(id).display?.issueToken();
}

export function assertSSECapacity(sessionId: string): void {
  if (getManagedSession(sessionId).sseClients.size >= MAX_SSE_CLIENTS_PER_SESSION) {
    throw new HttpError(429, 'Too many open streams for this session');
  }
}

export function addSSEClient(sessionId: string, res: ServerResponse): void {
  const managed = getManagedSession(sessionId);
  managed.sseClients.add(res);
  const pending = managed.approvals.pending;
  if (pending !== undefined)
    res.write(`event: approval_required\ndata: ${JSON.stringify(stampSSEPayload('approval_required', pending))}\n\n`);
  res.on('close', () => {
    managed.sseClients.delete(res);
    if (managed.sseClients.size === 0 && managed.status === 'running') {
      setTimeout(() => {
        const current = sessions.get(sessionId);
        if (current?.sseClients.size === 0 && current.status === 'running') {
          logger.info({ sessionId }, 'Closing session — all clients disconnected');
          void closeSession(sessionId);
        }
      }, 5_000);
    }
  });
}

export function startCleanupLoop(): void {
  cleanupInterval = setInterval(() => {
    const now = Date.now();
    const toClose: string[] = [];
    for (const [id, session] of sessions) {
      const idle = now - session.lastActivityAt.getTime();
      const age = now - session.createdAt.getTime();
      if ((idle > SESSION_IDLE_TIMEOUT_MS && session.status !== 'waiting_for_user') || age > SESSION_MAX_DURATION_MS) {
        toClose.push(id);
      }
    }
    void (async () => {
      for (const id of toClose) {
        logger.info({ sessionId: id }, 'Closing idle session');
        await closeSession(id);
      }
    })();
  }, 5_000);
}

export function stopCleanupLoop(): void {
  if (cleanupInterval !== null) clearInterval(cleanupInterval);
}

export async function createSession(
  prompt: string,
  url: string | undefined,
  headless: boolean | undefined,
  ip: string,
  owner: string,
  skipModeration: boolean | undefined,
  llmConfig: LlmConfig,
  skipPostprocessing?: boolean,
): Promise<{ session: Session }> {
  assertPublicText(prompt);
  if (url !== undefined) assertPublicText(decodeURIComponent(url));
  if (startingOwners.has(owner)) {
    throw new HttpError(429, 'A run is already starting');
  }
  const live = [...sessions.values()];
  const replacing = live.filter((s) => s.owner === owner).length;
  if (sessions.size - replacing + startingOwners.size >= MAX_SESSIONS) {
    throw new HttpError(429, `Maximum concurrent sessions (${String(MAX_SESSIONS)}) reached`);
  }
  const providerIdentity = ownerKey(llmConfig.api_key);
  const sameProvider =
    live.filter((s) => s.owner !== owner && s.providerIdentity === providerIdentity).length +
    [...startingOwners.values()].filter((s) => s.providerIdentity === providerIdentity).length;
  if (sameProvider >= MAX_SESSIONS_PER_IP)
    throw new HttpError(429, 'Too many concurrent runs for this provider account.');
  const sameIp =
    live.filter((s) => s.ip === ip && s.owner !== owner).length +
    [...startingOwners.values()].filter((starting) => starting.ip === ip).length;
  if (sameIp >= MAX_SESSIONS_PER_IP) {
    throw new HttpError(429, 'Too many runs from this network right now. Try again when one finishes.');
  }

  startingOwners.set(owner, { ip, providerIdentity });
  try {
    return await launchSession(prompt, url, headless, ip, owner, skipModeration, llmConfig, skipPostprocessing);
  } finally {
    startingOwners.delete(owner);
  }
}

async function launchSession(
  prompt: string,
  url: string | undefined,
  headless: boolean | undefined,
  ip: string,
  owner: string,
  skipModeration: boolean | undefined,
  llmConfig: LlmConfig,
  skipPostprocessing: boolean | undefined,
): Promise<{ session: Session }> {
  if (skipModeration !== true) {
    const aiCheck = await runWithLlmConfig(llmConfig, () => moderatePrompt(prompt));
    if (!aiCheck.allowed) {
      throw new HttpError(422, aiCheck.reason ?? 'Prompt blocked by content policy.');
    }
  }

  const existingSessions = [...sessions.values()].filter((s) => s.owner === owner);
  for (const existing of existingSessions) {
    logger.info({ sessionId: existing.id }, 'Closing existing session — new session requested');
    await closeSession(existing.id);
  }

  const id = crypto.randomUUID().replace(/-/g, '');
  const cdpPort = await nextAvailableCdpPort();

  let display: SessionDisplay | null = null;
  if (headless !== true && perSessionDisplayEnabled()) {
    display = await startSessionDisplay(id, owner, requireEnv('BROWSER_INTERNAL_TOKEN'));
  }

  let proxy: SessionProxy | null = null;
  let browser: BrowserClaw;
  try {
    if (url !== undefined && shouldProxyUrl(url)) {
      const sessionToken = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
      proxy = await startSessionProxy(sessionToken);
    }
    browser = await launchBrowserWithCdpRetry({
      headless,
      noSandbox: process.platform === 'linux',
      cdpPort,
      stealth: true,
      isolated: true,
      ssrfPolicy: {
        dangerouslyAllowPrivateNetwork: process.env.SSRF_ALLOW_PRIVATE === 'true',
      },
      chromeArgs: [...windowArgs(headless, display), ...(proxy !== null ? [`--proxy-server=${proxy.url}`] : [])],
    });
  } catch (err) {
    logger.error({ cdpPort, err }, 'BrowserClaw.launch failed');
    if (proxy !== null) await proxy.close();
    display?.close();
    throw err;
  }

  let page: CrawlPage;
  try {
    page = await browser.currentPage();
    if (url !== undefined) await page.goto(url);
  } catch (err) {
    logger.error({ url, err }, 'Failed to open URL — stopping orphaned Chrome');
    await browser.stop().catch((stopErr: unknown) => {
      logger.error({ url, err: stopErr }, 'Failed to stop orphaned Chrome');
    });
    if (proxy !== null) await proxy.close();
    display?.close();
    throw err;
  }

  const now = new Date();

  const managed: ManagedSession = {
    id,
    prompt,
    ip,
    owner,
    browser,
    page,
    cdpPort,
    status: 'pending',
    createdAt: now,
    lastActivityAt: now,
    sseClients: new Set(),
    domain: url !== undefined ? extractDomain(url) : null,
    approvals: new ApprovalGate(),
    initialUrl: url,
    startDomain: url !== undefined ? extractDomain(url) : null,
    result: null,
    skill: null,
    skillTags: [],
    domainSkills: [],
    abortController: new AbortController(),
    llmConfig,
    providerIdentity: ownerKey(llmConfig.api_key),
    skipPostprocessing: skipPostprocessing === true,
    pendingUserResponse: null,
    userMessageQueue: [],
    interjectionNonce: crypto.randomUUID().replace(/-/g, ''),
    interjectionsReceived: 0,
    lastInterjectionAt: null,
    proxy,
    display,
    skipModeration: skipModeration === true,
    headless,
    proxySwapCount: proxy === null ? 0 : 1,
  };

  sessions.set(id, managed);
  logger.info({ sessionId: id, cdpPort, proxied: proxy !== null }, 'Created session');

  void logPrompt({
    timestamp: now.toISOString(),
    session_id: id,
    ip,
    prompt,
    url,
    status: 'started',
  });

  void startAgentLoop(id).catch((err: unknown) => {
    logger.error({ sessionId: id, err }, 'Agent loop failed');
  });

  return {
    session: {
      id,
      prompt,
      created_at: now.toISOString(),
      last_activity_at: now.toISOString(),
      status: 'pending',
    },
  };
}

async function startAgentLoop(sessionId: string): Promise<void> {
  const managed = getManagedSession(sessionId);
  managed.status = 'running';

  const emitter = (event: string, data: unknown) => {
    managed.lastActivityAt = new Date();
    emitSSE(sessionId, event, data);
  };

  let skillsLoadedCount = 0;
  let skillOutcome: 'saved' | 'improved' | 'refined' | 'validated' | 'none' = 'none';

  try {
    // Fetch domain skill if we have a domain
    let domainSkill: CatalogSkill | null = null;
    if (managed.domain !== null) {
      try {
        const fetchStart = Date.now();
        domainSkill = await getSkillForDomain(managed.owner, managed.domain);
        const fetchMs = Date.now() - fetchStart;
        if (domainSkill) {
          skillsLoadedCount = 1;
          logger.info({ domain: managed.domain, fetchMs, title: domainSkill.skill.title }, 'Found domain skill');
          emitter('skills_loaded', {
            count: 1,
            domain: managed.domain,
            title: domainSkill.skill.title,
            run_count: domainSkill.run_count,
            fetch_ms: fetchMs,
          });
        }
      } catch (err) {
        logger.error({ domain: managed.domain, err }, 'Failed to fetch domain skill');
      }
    }

    // All LLM work (agent loop + skill gen + judging) runs inside the BYOK
    // config scope when the user provides their own key.
    const runAllLlmWork = async () => {
      resetLLMCallCount();
      const waitForUser = USER_INTERJECTION_ENABLED ? () => waitForUserResponse(sessionId) : undefined;
      const pageHolder: {
        page: CrawlPage;
        browser: BrowserClaw;
        ensureProxyForUrl: (url: string) => Promise<void>;
      } = {
        page: managed.page,
        browser: managed.browser,
        ensureProxyForUrl: async (url: string) => {
          if (!shouldProxyUrl(url)) return;
          if (managed.proxy !== null) return;
          try {
            await swapToProxiedBrowser(managed, pageHolder);
          } catch (err) {
            logger.warn({ sessionId, url, err }, 'Proxy swap failed — continuing direct');
          }
        },
      };
      const userChatHooks = USER_INTERJECTION_ENABLED
        ? { drainMessages: () => drainUserMessages(sessionId), nonce: managed.interjectionNonce }
        : undefined;
      const result = await runAgentLoop(
        managed.prompt,
        pageHolder,
        emitter,
        managed.abortController.signal,
        waitForUser,
        managed.browser,
        domainSkill,
        undefined,
        userChatHooks,
        {
          review: new ActionReview(managed.initialUrl, async (description) => {
            managed.status = 'waiting_for_user';
            try {
              return await managed.approvals.request(
                description,
                managed.abortController.signal,
                USER_RESPONSE_TIMEOUT_MS,
                (approval) => {
                  emitter('approval_required', approval);
                },
              );
            } finally {
              managed.status = 'running';
              managed.lastActivityAt = new Date();
              emitter('approval_closed', {});
            }
          }),
          getLesson: (task) => getLesson(managed.owner, task),
          getSkill: async (domain: string) => {
            try {
              const skill = await getSkillForDomain(managed.owner, domain);
              if (skill !== null && domainSkill === null) {
                domainSkill = skill;
                skillsLoadedCount = 1;
                logger.info({ domain, title: skill.skill.title }, 'Lazy-loaded domain skill');
              }
              return skill;
            } catch (err) {
              logger.warn({ domain, err: err instanceof Error ? err.message : err }, 'Failed to lazy-load skill');
              return null;
            }
          },
        },
      );
      const llmCalls = getLLMCallCount();

      // Sync back the page reference in case the agent switched tabs
      managed.page = pageHolder.page;
      managed.result = result;
      managed.status = result.success
        ? 'completed'
        : result.status === 'canceled-timeout'
          ? 'canceled-timeout'
          : 'failed';

      // Capture domain from first navigate action if not set
      if (managed.domain === null) {
        const nav = result.steps.find(
          (s) => s.action.action === 'navigate' && s.action.url !== undefined && s.action.url !== '',
        );
        if (nav?.action.url !== undefined && nav.action.url !== '') {
          managed.domain = extractDomain(nav.action.url);
        } else if (result.final_url !== undefined && result.final_url !== '') {
          managed.domain = extractDomain(result.final_url);
        }
      }

      await saveTrajectory(managed.owner, {
        session_id: sessionId,
        prompt: managed.prompt,
        status: result.success
          ? TRAJECTORY_STATUS.completed
          : result.status === 'canceled-timeout'
            ? TRAJECTORY_STATUS.canceledTimeout
            : TRAJECTORY_STATUS.failed,
        steps: result.steps,
        answer: result.answer,
        error: result.error,
        duration_ms: result.duration_ms,
        saved_at: new Date().toISOString(),
      });

      // Save lessons from every run (both success and failure).
      // skipPostprocessing runs don't contribute to the shared catalog.
      if (!managed.skipPostprocessing && result.steps.length >= MIN_STEPS_FOR_LESSON) {
        try {
          const domainLessons = extractDomainLessons(
            result.steps,
            result.success,
            userChosenDomains(managed.prompt, managed.startDomain),
          );
          if (domainLessons.length > 0) {
            await saveLesson(managed.owner, managed.prompt, domainLessons);
            logger.info({ lessons: domainLessons.length, success: result.success }, 'Saved task lessons');
          }
        } catch (err) {
          logger.error({ err }, 'Failed to save task lessons');
        }
      }

      if (result.success) {
        if (!managed.skipPostprocessing) {
          skillOutcome = await tryGenerateSkill(managed, emitter, domainSkill);
          await aggregateDomainSkills(managed, domainSkill, emitter);
        }
        emitter('completed', {
          steps_completed: result.steps.length,
          duration_ms: result.duration_ms,
          llm_calls: llmCalls,
          answer: result.answer,
          domain: managed.domain,
          skills_used: skillsLoadedCount > 0,
          skills_loaded: skillsLoadedCount,
          skill_outcome: skillOutcome,
        });
      } else {
        emitter('failed', {
          step: result.steps.length,
          error: result.error,
          answer: result.answer,
          llm_calls: llmCalls,
          terminal_status: managed.status,
        });
      }

      void logPrompt({
        timestamp: new Date().toISOString(),
        session_id: sessionId,
        ip: managed.ip,
        prompt: managed.prompt,
        url: result.final_url ?? '',
        status: managed.status,
        steps: result.steps.length,
        duration_ms: result.duration_ms,
        error: result.error,
        domain: managed.domain ?? undefined,
        skills_loaded: skillsLoadedCount,
        skill_outcome: skillOutcome,
        walls_hit: result.walls_hit,
        sites_visited: result.sites_visited,
        records_extracted: result.records_extracted,
        proxy_swap_count: managed.proxySwapCount,
        crashed: false,
      });
    };

    if (managed.llmConfig) {
      await runWithLlmConfig(managed.llmConfig, runAllLlmWork, true);
    } else {
      await runAllLlmWork();
    }
  } catch (err) {
    managed.status = 'failed';
    const rawMessage = err instanceof Error ? err.message : 'Agent loop crashed';
    const message = sanitizeErrorText(rawMessage);
    const stack = err instanceof Error && err.stack !== undefined ? sanitizeErrorText(err.stack) : undefined;
    logger.error({ sessionId, crashed: true, message, stack }, 'Agent loop crashed');
    emitter('failed', { step: 0, error: message });
    void logPrompt({
      timestamp: new Date().toISOString(),
      session_id: sessionId,
      ip: managed.ip,
      prompt: managed.prompt,
      status: 'failed',
      duration_ms: Date.now() - managed.createdAt.getTime(),
      error: message,
      domain: managed.domain ?? undefined,
      proxy_swap_count: managed.proxySwapCount,
      crashed: true,
    });
  }

  setTimeout(() => {
    closeSession(sessionId).catch((err: unknown) => {
      logger.error({ sessionId, err }, 'Auto-close failed');
    });
  }, AUTO_CLOSE_DELAY_MS);
}

async function aggregateDomainSkills(
  managed: ManagedSession,
  initialDomainSkill: CatalogSkill | null,
  emitter: (event: string, data: unknown) => void,
): Promise<void> {
  const result = managed.result;
  if (!result) return;

  // Collect all unique domains from step URLs + final URL
  const visitedDomains = new Set<string>();
  for (const step of result.steps) {
    if (step.url !== undefined && step.url !== '') {
      const d = extractDomain(step.url);
      if (d !== '') visitedDomains.add(d);
    }
    if (step.action.url !== undefined && step.action.url !== '') {
      const d = extractDomain(step.action.url);
      if (d !== '') visitedDomains.add(d);
    }
  }
  if (result.final_url !== undefined && result.final_url !== '') {
    const d = extractDomain(result.final_url);
    if (d !== '') visitedDomains.add(d);
  }
  if (managed.domain !== null) {
    visitedDomains.add(managed.domain);
  }

  if (visitedDomains.size === 0) return;

  const entries: DomainSkillEntry[] = [];

  // If we generated a skill this run, add it as 'generated'
  if (managed.domain !== null && managed.skill !== null) {
    entries.push({
      domain: managed.domain,
      skill: managed.skill,
      source: 'generated',
      tags: managed.skillTags,
      run_count: 1,
    });
    visitedDomains.delete(managed.domain);
  }

  // For the initial domain, if skill was loaded from catalog but NOT regenerated (e.g. validated),
  // add it as 'catalog'
  if (initialDomainSkill && !entries.some((e) => e.domain === initialDomainSkill.domain)) {
    entries.push({
      domain: initialDomainSkill.domain,
      skill: initialDomainSkill.skill,
      source: 'catalog',
      tags: initialDomainSkill.tags,
      run_count: initialDomainSkill.run_count,
    });
    visitedDomains.delete(initialDomainSkill.domain);
  }

  // Fetch catalog skills for remaining visited domains
  if (visitedDomains.size > 0) {
    try {
      const catalogSkills = await getSkillsForDomains(managed.owner, [...visitedDomains]);
      for (const [domain, catalogSkill] of catalogSkills) {
        entries.push({
          domain,
          skill: catalogSkill.skill,
          source: 'catalog',
          tags: catalogSkill.tags,
          run_count: catalogSkill.run_count,
        });
      }
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : err },
        'Failed to fetch catalog skills for visited domains',
      );
    }
  }

  managed.domainSkills = entries;

  if (entries.length > 0) {
    emitter('domain_skills', { skills: entries, count: entries.length });
  }
}

async function tryGenerateSkill(
  managed: ManagedSession,
  emitter: (event: string, data: unknown) => void,
  loaded: CatalogSkill | null,
): Promise<'saved' | 'improved' | 'refined' | 'validated' | 'none'> {
  const result = managed.result;
  if (!result) return 'none';

  const actionSteps = result.steps.filter((s) => !NON_ACTION_TYPES.has(s.action.action));
  if (actionSteps.length < MIN_STEPS_FOR_SKILL) return 'none';

  const review = await advisorReview(managed.prompt, result);
  if (!review.success) {
    logger.info({ sessionId: managed.id }, 'Advisor flagged quality issues');
    emitter('advisor_note', { reasoning: review.reasoning });
  }

  const domain = managed.domain;
  const existing = loaded !== null && loaded.domain === domain ? loaded : null;
  const workedOnDomain =
    domain !== null && actionSteps.some((s) => s.url !== undefined && s.url !== '' && extractDomain(s.url) === domain);

  try {
    const skill = await generateSkill(managed.prompt, result, domain);
    managed.skill = skill;
    emitter('skill_generated', { skill });

    if (domain !== null && workedOnDomain) {
      try {
        const tags = await generateSkillTags(managed.prompt, skill);
        managed.skillTags = tags;

        if (existing) {
          const oldSteps = existing.skill.metadata.total_steps;
          const newSteps = result.steps.length;

          if (newSteps < oldSteps) {
            // Fewer steps — improved (more efficient). Carry run history forward.
            const runCount = existing.run_count + 1;
            await saveSkill(managed.owner, domain, skill, tags, runCount);
            logger.info({ domain: domain, oldSteps, newSteps, runCount }, 'Skill improved');
            emitter('skill_improved', {
              domain: domain,
              title: skill.title,
              previous_steps: oldSteps,
              new_steps: newSteps,
            });
            return 'improved';
          } else if (newSteps > oldSteps * 1.5) {
            // Significantly more steps — merge skills to incorporate new learnings
            const merged = await mergeSkills(existing.skill, managed.prompt, result, domain);
            managed.skill = merged;
            const runCount = existing.run_count + 1;
            await saveSkill(managed.owner, domain, merged, tags, runCount);
            logger.info(
              { domain: domain, oldSteps, newSteps, mergedSteps: merged.steps.length, runCount },
              'Skill refined',
            );
            emitter('skill_refined', {
              domain: domain,
              title: merged.title,
              previous_steps: oldSteps,
              run_steps: newSteps,
              merged_steps: merged.steps.length,
              new_tips: merged.tips.length - existing.skill.tips.length,
            });
            return 'refined';
          } else {
            // Similar step count — validated
            const runCount = existing.run_count + 1;
            await saveSkill(managed.owner, domain, existing.skill, existing.tags, runCount);
            logger.info({ domain: domain, title: existing.skill.title, runCount }, 'Skill validated');
            emitter('skill_validated', {
              domain: domain,
              title: existing.skill.title,
              steps: oldSteps,
              run_count: runCount,
            });
            return 'validated';
          }
        } else {
          await saveSkill(managed.owner, domain, skill, tags);
          emitter('skill_saved', { domain: domain, title: skill.title, tags });
          return 'saved';
        }
      } catch {
        logger.error({ domain: domain, save_failed: true }, 'Failed to save skill');
      }
    }
    return 'none';
  } catch {
    logger.error({ sessionId: managed.id, skill_generation_failed: true }, 'Skill generation failed');
    return 'none';
  }
}

export function getSession(sessionId: string): Session {
  const managed = getManagedSession(sessionId);
  return {
    id: managed.id,
    prompt: managed.prompt,
    created_at: managed.createdAt.toISOString(),
    last_activity_at: managed.lastActivityAt.toISOString(),
    status: managed.status,
  };
}

export function getSessionResult(sessionId: string): {
  result: AgentLoopResult | null;
  skill: SkillOutput | null;
  domain_skills: DomainSkillEntry[];
} {
  const managed = getManagedSession(sessionId);
  return { result: managed.result, skill: managed.skill, domain_skills: managed.domainSkills };
}

export function waitForUserResponse(sessionId: string): Promise<string> {
  const managed = getManagedSession(sessionId);
  managed.status = 'waiting_for_user';

  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      managed.pendingUserResponse = null;
      managed.status = 'running';
      reject(new Error('User response timed out'));
    }, USER_RESPONSE_TIMEOUT_MS);

    managed.pendingUserResponse = {
      resolve: (text: string) => {
        clearTimeout(timeout);
        managed.pendingUserResponse = null;
        managed.status = 'running';
        managed.lastActivityAt = new Date();
        resolve(text);
      },
      reject: (err: Error) => {
        clearTimeout(timeout);
        managed.pendingUserResponse = null;
        managed.status = 'running';
        reject(err);
      },
    };
  });
}

/**
 * Accept a user message. When the flag is off, preserves the legacy behavior —
 * only accepts replies while the agent is blocked on ask_user. When on, always
 * enqueues (subject to rate limit + hard cap); if the agent is blocked on
 * ask_user, additionally resolves the waiting promise so existing callers keep
 * working unchanged.
 */
export async function enqueueUserMessage(sessionId: string, text: string): Promise<void> {
  const managed = getManagedSession(sessionId);

  assertPublicText(text);
  if (managed.approvals.pending !== undefined) throw new HttpError(409, 'Review the pending action first.');
  if (!USER_INTERJECTION_ENABLED && managed.pendingUserResponse === null) {
    logger.warn(
      { sessionId, chars: text.length },
      'User message rejected — interjections disabled and agent not awaiting reply',
    );
    throw new HttpError(409, 'Session is not waiting for user input');
  }

  if (USER_INTERJECTION_ENABLED && managed.pendingUserResponse === null) {
    if (managed.interjectionsReceived >= MAX_INTERJECTIONS_PER_RUN) {
      logger.warn({ sessionId, cap: MAX_INTERJECTIONS_PER_RUN }, 'User message rejected — interjection cap reached');
      throw new HttpError(429, `Too many messages (cap: ${String(MAX_INTERJECTIONS_PER_RUN)} per run)`);
    }
    if (managed.lastInterjectionAt !== null) {
      const elapsed = Date.now() - managed.lastInterjectionAt.getTime();
      if (elapsed < INTERJECTION_MIN_INTERVAL_MS) {
        const waitSec = Math.ceil((INTERJECTION_MIN_INTERVAL_MS - elapsed) / 1000);
        logger.warn({ sessionId, waitSec }, 'User message rejected — rate limit');
        throw new HttpError(429, `Rate limit — wait ${String(waitSec)}s before sending again`);
      }
    }
  }

  if (!managed.skipModeration && managed.llmConfig !== undefined) {
    const aiCheck = await runWithLlmConfig(managed.llmConfig, () => moderatePrompt(text));
    if (!aiCheck.allowed) {
      logger.warn({ sessionId, reason: aiCheck.reason }, 'User message blocked by content policy');
      throw new HttpError(422, aiCheck.reason ?? 'Message blocked by content policy.');
    }
  }

  // Direct reply to an ask_user: unblock the agent loop via the existing
  // `user_response` history path. Skip the interjection queue — otherwise the
  // same text is processed twice (once as the reply that unblocks the step,
  // again as a "USER INTERJECTION" injected into the next step's prompt).
  if (managed.pendingUserResponse !== null) {
    managed.lastActivityAt = new Date();
    logger.info({ sessionId, chars: text.length }, 'User message → ask_user reply');
    managed.pendingUserResponse.resolve(text);
    return;
  }

  const now = new Date();
  managed.userMessageQueue.push({ text, receivedAt: now });
  managed.interjectionsReceived += 1;
  managed.lastInterjectionAt = now;
  managed.lastActivityAt = now;
  logger.info(
    {
      sessionId,
      chars: text.length,
      queueDepth: managed.userMessageQueue.length,
      received: managed.interjectionsReceived,
    },
    'User message queued for next step',
  );
}

/**
 * Drain and return all pending user messages. Called by the agent loop at the
 * top of each step.
 */
export function drainUserMessages(sessionId: string): UserMessage[] {
  const managed = getManagedSession(sessionId);
  const drained = managed.userMessageQueue;
  managed.userMessageQueue = [];
  if (drained.length > 0) {
    logger.info({ sessionId, count: drained.length }, 'Draining user messages into next agent step');
  }
  return drained;
}

export function getInterjectionNonce(sessionId: string): string {
  return getManagedSession(sessionId).interjectionNonce;
}

export async function closeSession(sessionId: string): Promise<void> {
  const session = sessions.get(sessionId);
  if (!session) return;
  if (session.pendingUserResponse !== null) {
    session.pendingUserResponse.reject(new Error('Session closed'));
  }
  session.abortController.abort();
  sessions.delete(sessionId);

  for (const client of session.sseClients) {
    client.end();
  }

  try {
    await session.browser.stop();
  } catch (err) {
    logger.error({ sessionId, err }, 'Failed to stop browser');
  }
  if (session.proxy !== null) {
    await session.proxy.close();
  }
  session.display?.close();
  logger.info({ sessionId }, 'Closed session');
}

export async function closeAllSessions(): Promise<void> {
  for (const id of sessions.keys()) {
    await closeSession(id);
  }
}

export function sessionCount(): number {
  return sessions.size;
}
