import OpenAI from 'openai';
import type { APIError } from 'openai/error';
import { redactPrivateValues } from './action-review.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { parseJsonResponse } from './parse-json-response.js';
import { logger } from './logger.js';
import { LlmParseError } from './types.js';
import type { LlmConfig } from './types.js';

const LLM_TIMEOUT_MS = parseInt(process.env.LLM_TIMEOUT_MS ?? '30000', 10);
const LLM_CODEX_TIMEOUT_MS = parseInt(process.env.LLM_OAUTH_TIMEOUT_MS ?? '90000', 10);

// ── Sanitization ─────────────────────────────────────────────────────────────

/** Redact tokens, keys, and credentials from error text before logging. */
const SENSITIVE_PATTERN =
  /(?:eyJ[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|xox[bpas]-[A-Za-z0-9-]{20,}|AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|[A-Za-z0-9+/]{40,}={0,2})/g;

export function sanitizeErrorText(text: string): string {
  return text.replace(SENSITIVE_PATTERN, '[REDACTED]').slice(0, 500);
}

export interface ProviderError {
  status: number | null;
  message: string;
}

export function extractProviderError(err: unknown): ProviderError | null {
  if (err instanceof OpenAI.APIError) {
    const status = typeof err.status === 'number' ? err.status : null;
    const body = err.error as { message?: unknown } | undefined;
    if (typeof body?.message === 'string' && body.message.trim() !== '') {
      return { status, message: body.message.trim() };
    }
    if (typeof err.message === 'string' && err.message.trim() !== '') {
      let msg = err.message.trim();
      while (/^\d{3}\s+/.test(msg)) msg = msg.slice(msg.indexOf(' ') + 1).trim();
      return { status, message: msg };
    }
    return null;
  }

  if (!(err instanceof Error)) return null;
  const raw = err.message;
  const bodyStart = raw.indexOf('{');
  if (bodyStart !== -1) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw.slice(bodyStart));
    } catch (parseErr) {
      logger.warn(
        { err: parseErr instanceof Error ? parseErr.name : 'unknown' },
        'extractProviderError: substring after { is not JSON',
      );
    }
    if (parsed !== null && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const candidates: unknown[] = [
        (obj.error as { message?: unknown } | undefined)?.message,
        typeof obj.error === 'string' ? obj.error : undefined,
        obj.message,
        obj.detail,
      ];
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim() !== '') {
          const statusMatch = /^(\d{3})\s/.exec(raw);
          return { status: statusMatch ? parseInt(statusMatch[1], 10) : null, message: c };
        }
      }
    }
  }

  const m = /^(\d{3})\s+(.+)$/s.exec(raw);
  if (m) return { status: parseInt(m[1], 10), message: m[2].trim() };

  return null;
}

export function extractProviderMessage(err: unknown): string | null {
  return extractProviderError(err)?.message ?? null;
}

export function isFailFastError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const m = err.message;
  if (/insufficient_quota/i.test(m)) return true;
  if (/^(401|403)\s/.test(m)) return true;
  return /token_expired|invalid_api_key|invalid_grant|invalid_client|unauthorized/i.test(m);
}

// ── Per-session context via AsyncLocalStorage ──────────────────────────────
interface SessionLlmContext {
  redact?: boolean;
  llmConfig: LlmConfig;
  llmCallCount: number;
  inputTokens: number;
  outputTokens: number;
  byokClient?: OpenAI;
  signal?: AbortSignal;
}

function requireCtx(): SessionLlmContext {
  const ctx = sessionLlmStore.getStore();
  if (ctx === undefined) {
    throw new Error('LLM call outside of runWithLlmConfig — BYOK config is required');
  }
  return ctx;
}

export interface TokenUsage {
  input: number;
  output: number;
  total: number;
}

const sessionLlmStore = new AsyncLocalStorage<SessionLlmContext>();

/**
 * Run an async function with a BYOK LLM config scoped to the current async context.
 * All llm() / llmJson() calls inside `fn` will use the provided config
 * instead of the server's environment variables.
 */
export function runWithLlmConfig<T>(config: LlmConfig, fn: () => Promise<T>, redact = false): Promise<T> {
  return sessionLlmStore.run({ llmConfig: config, redact, llmCallCount: 0, inputTokens: 0, outputTokens: 0 }, fn);
}

/**
 * Cancel in-flight LLM calls made in the current BYOK context when `signal` aborts.
 */
export function setLlmAbortSignal(signal: AbortSignal): void {
  const ctx = sessionLlmStore.getStore();
  if (ctx) ctx.signal = signal;
}

function recordUsage(input: number, output: number): void {
  const ctx = requireCtx();
  ctx.inputTokens += input;
  ctx.outputTokens += output;
}

export const BYOK_PROVIDERS: Partial<Record<string, { baseURL: string; useMaxCompletionTokens: boolean }>> = {
  anthropic: { baseURL: 'https://api.anthropic.com/v1/', useMaxCompletionTokens: false },
  openai: { baseURL: 'https://api.openai.com/v1', useMaxCompletionTokens: true },
  'openai-oauth': { baseURL: 'https://chatgpt.com/backend-api', useMaxCompletionTokens: true },
  gemini: { baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/', useMaxCompletionTokens: false },
};

interface ProviderConfig {
  provider: string;
  baseURL: string;
  useMaxCompletionTokens: boolean;
}

export interface LLMRequest {
  system: string;
  message: string;
  maxTokens: number;
  json?: boolean;
}

// The Codex backend rejects json_object unless the input mentions JSON; an unconstrained json_schema forces an object either way.
const JSON_OBJECT_FORMAT = { type: 'json_schema', name: 'json_object', strict: false, schema: { type: 'object' } };

export interface LLMResponse {
  text: string;
}

async function callCodexResponsesAPI(
  provider: ProviderConfig,
  model: string,
  req: LLMRequest,
  apiKey: string,
  signal: AbortSignal,
  imageBase64?: string,
): Promise<LLMResponse> {
  const url = `${provider.baseURL}/codex/responses`;

  const content =
    imageBase64 === undefined
      ? req.message
      : [
          { type: 'input_text', text: req.message },
          { type: 'input_image', image_url: `data:image/png;base64,${imageBase64}` },
        ];
  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      originator: 'openclaw',
      'User-Agent': 'openclaw/1.0',
    },
    body: JSON.stringify({
      model,
      instructions: req.system,
      input: [{ role: 'user', content }],
      store: false,
      stream: true,
      reasoning: { effort: 'low' },
      ...(req.json === true && { text: { format: JSON_OBJECT_FORMAT } }),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`${String(res.status)} ${sanitizeErrorText(errText)}`);
  }

  const body = await res.text();
  const lines = body.split('\n');
  const streamedParts: string[] = [];
  let completedText = '';
  let sawCompleted = false;
  for (const line of lines) {
    if (!line.startsWith('data: ')) continue;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(line.slice(6)) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (data.type === 'response.output_text.done') {
      const text = data.text as string | undefined;
      if (text !== undefined && text !== '') streamedParts.push(text);
    } else if (data.type === 'response.completed') {
      sawCompleted = true;
      const resp = data.response as Record<string, unknown> | undefined;
      const usage = resp?.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      if (usage) recordUsage(usage.input_tokens ?? 0, usage.output_tokens ?? 0);
      const output = (resp?.output as Record<string, unknown>[] | undefined)?.[0];
      const content = (output?.content as Record<string, unknown>[] | undefined)?.[0];
      completedText = (content?.text as string | undefined) ?? '';
    }
  }
  // The completed event repeats the streamed text; use it only when nothing was streamed.
  const text = streamedParts.length > 0 ? streamedParts.join('') : completedText;
  if (sawCompleted && text !== '') return { text };

  throw new Error('Codex Responses API returned no completed response');
}

async function callChatCompletions(
  provider: ProviderConfig,
  model: string,
  req: LLMRequest,
  client: OpenAI,
  signal: AbortSignal,
  imageBase64?: string,
): Promise<LLMResponse> {
  const response = await client.chat.completions.create(
    {
      model,
      ...(provider.useMaxCompletionTokens ? { max_completion_tokens: req.maxTokens } : { max_tokens: req.maxTokens }),
      messages: [
        { role: 'system', content: req.system },
        {
          role: 'user',
          content:
            imageBase64 === undefined
              ? req.message
              : [
                  { type: 'image_url', image_url: { url: `data:image/png;base64,${imageBase64}` } },
                  { type: 'text', text: req.message },
                ],
        },
      ],
    },
    { signal },
  );

  if (response.usage) {
    recordUsage(response.usage.prompt_tokens, response.usage.completion_tokens);
  }
  const content = response.choices[0]?.message.content ?? null;
  if (content === null && imageBase64 === undefined) throw new Error('LLM returned empty response');
  return { text: content ?? '' };
}

export function getLLMCallCount(): number {
  return requireCtx().llmCallCount;
}

export function getTokenUsage(): TokenUsage {
  const ctx = requireCtx();
  return { input: ctx.inputTokens, output: ctx.outputTokens, total: ctx.inputTokens + ctx.outputTokens };
}

export function resetLLMCallCount(): void {
  const ctx = requireCtx();
  ctx.llmCallCount = 0;
  ctx.inputTokens = 0;
  ctx.outputTokens = 0;
}

const LLM_MAX_RETRIES = 2;
const LLM_RETRY_BASE_MS = 1000;

function sdkRetryDelay(error: APIError, fallback: number): number | undefined {
  const headers = error.headers;
  const retry = headers?.['x-should-retry'];
  const status = error.status;
  const transient = status === 408 || status === 409 || status === 429 || (status !== undefined && status >= 500);
  if (retry === 'false' || (retry !== 'true' && !transient)) return undefined;

  // Keep the SDK's retry hints while making the wait cancelable.
  const ms = Number(headers?.['retry-after-ms']);
  if (ms > 0 && ms < 60000) return ms;
  const retryAfter = headers?.['retry-after'];
  if (retryAfter != null) {
    const seconds = Number(retryAfter);
    const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (wait > 0 && wait < 60000) return wait;
  }
  return fallback;
}

function retryDelayMs(err: unknown, attempt: number): number | undefined {
  const fallback = LLM_RETRY_BASE_MS * 2 ** attempt;
  if (err instanceof OpenAI.APIConnectionError) return fallback;
  if (err instanceof OpenAI.APIError) return sdkRetryDelay(err as APIError, fallback);

  // The Codex transport uses fetch directly.
  if (err instanceof TypeError && (err.message.includes('fetch') || err.message.includes('network'))) return fallback;
  if (err instanceof Error && /^(408|429|5\d\d)\s/.test(err.message)) return fallback;
  return undefined;
}

async function retryTransient<T>(fn: () => Promise<T>, signal: AbortSignal, label: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await fn();
    } catch (err) {
      signal.throwIfAborted();
      const delayMs = retryDelayMs(err, attempt);
      if (attempt >= LLM_MAX_RETRIES || delayMs === undefined) throw err;
      logger.warn(
        {
          attempt: attempt + 1,
          maxRetries: LLM_MAX_RETRIES,
          delayMs,
          error: err instanceof Error ? sanitizeErrorText(err.message) : 'unknown',
        },
        `${label}: transient error, retrying`,
      );
      await delay(delayMs, undefined, { signal });
    }
  }
}

function resolveProvider(config: LlmConfig): ProviderConfig {
  const byok = BYOK_PROVIDERS[config.provider];
  if (!byok) throw new Error(`Unsupported provider: ${config.provider}`);
  return {
    provider: config.provider,
    baseURL: byok.baseURL,
    useMaxCompletionTokens: byok.useMaxCompletionTokens,
  };
}

async function requestModel(input: LLMRequest, imageBase64?: string): Promise<LLMResponse> {
  const ctx = requireCtx();
  ctx.llmCallCount++;
  const req =
    ctx.redact === true
      ? { ...input, message: redactPrivateValues(input.message), system: redactPrivateValues(input.system) }
      : input;

  const config = ctx.llmConfig;
  const provider = resolveProvider(config);
  const codex = config.provider === 'openai-oauth';
  const timeoutMs = codex ? LLM_CODEX_TIMEOUT_MS : LLM_TIMEOUT_MS;
  const label = codex ? 'LLM call (BYOK OAuth)' : imageBase64 === undefined ? 'LLM call (BYOK)' : 'LLM vision call';
  const deadline = new AbortController();
  const signal = ctx.signal === undefined ? deadline.signal : AbortSignal.any([ctx.signal, deadline.signal]);
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          deadline.abort(new Error(`${label} timed out after ${String(timeoutMs)}ms`));
        }, timeoutMs)
      : undefined;

  try {
    return await retryTransient(
      () => {
        if (codex) return callCodexResponsesAPI(provider, config.model, req, config.api_key, signal, imageBase64);
        ctx.byokClient ??= new OpenAI({ apiKey: config.api_key, baseURL: provider.baseURL, maxRetries: 0 });
        return callChatCompletions(provider, config.model, req, ctx.byokClient, signal, imageBase64);
      },
      signal,
      label,
    );
  } catch (err) {
    // The SDK and the abortable backoff can wrap the original cancellation reason.
    signal.throwIfAborted();
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function llm(req: LLMRequest): Promise<LLMResponse> {
  return requestModel(req);
}

export async function llmJson<T>(req: LLMRequest): Promise<T> {
  const { text } = await llm({ ...req, json: true });
  try {
    return parseJsonResponse(text) as T;
  } catch (err) {
    if (err instanceof SyntaxError) {
      logger.warn(
        {
          parseError: err.message,
          rawSnippet: text.length > 500 ? `${text.slice(0, 500)}…[truncated ${String(text.length - 500)} chars]` : text,
          rawLength: text.length,
        },
        'LLM JSON parse failed',
      );
      throw new LlmParseError(err.message, text);
    }
    throw err;
  }
}

/**
 * Call the LLM with a screenshot image for visual extraction.
 */
export async function llmVision(system: string, message: string, imageBase64: string): Promise<string> {
  const response = await requestModel({ system, message, maxTokens: 2048 }, imageBase64);
  return response.text;
}
