import { afterEach, describe, it, expect, vi } from 'vitest';
import OpenAI from 'openai';
import { Response as NodeFetchResponse } from 'node-fetch';
import * as sdk from '../index.js';
import { BYOK_PROVIDERS, llm, llmVision, runWithLlmConfig, setLlmAbortSignal } from '../llm.js';
import type { LlmProvider } from '../types.js';

const REQUIRED_PROVIDERS: LlmProvider[] = ['anthropic', 'openai', 'openai-oauth', 'gemini'];

describe('BYOK_PROVIDERS', () => {
  it.each(REQUIRED_PROVIDERS)('"%s" exists with a base URL', (provider) => {
    const entry = BYOK_PROVIDERS[provider];
    expect(entry).toBeDefined();
    expect(entry?.baseURL).toBeTruthy();
  });

  it('openai and openai-oauth have different base URLs', () => {
    expect(BYOK_PROVIDERS.openai?.baseURL).not.toBe(BYOK_PROVIDERS['openai-oauth']?.baseURL);
  });
});

describe('vision requests', () => {
  it.each([
    ['openai', 'gpt-6.2-sol', 'max_completion_tokens'],
    ['gemini', 'gemini-4-hydrogen', 'max_tokens'],
  ] as const)('uses the %s token limit field for screenshots', async (provider, model, limitField) => {
    const create = vi.spyOn(OpenAI.Chat.Completions.prototype, 'create').mockRejectedValue(new Error('intercepted'));
    try {
      await expect(
        runWithLlmConfig({ provider, model, api_key: 'test' }, () => llmVision('Read', 'What is visible?', 'aW1n')),
      ).rejects.toThrow('intercepted');
      const [request] = create.mock.calls[0];
      expect(request).toMatchObject({ model, [limitField]: 2048 });
      expect(request).not.toHaveProperty(limitField === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens');
    } finally {
      create.mockRestore();
    }
  });
});

describe('API-key request cancellation', () => {
  const config = { provider: 'openai' as const, model: 'test', api_key: 'test' };
  const text = () => llm({ system: 'Read', message: 'Hello', maxTokens: 32 });
  const screenshot = () => llmVision('Read', 'What is visible?', 'aW1n');

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function pendingTransport() {
    return vi.spyOn(OpenAI.prototype, 'fetchWithTimeout').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('transport aborted'));
          });
        }),
    );
  }

  it.each([
    ['text', text],
    ['screenshot', screenshot],
  ] as const)('aborts the active %s transport when the run is canceled', async (_name, call) => {
    const send = pendingTransport();
    const controller = new AbortController();
    const request = runWithLlmConfig(config, async () => {
      setLlmAbortSignal(controller.signal);
      return await call();
    });
    const rejected = expect(request).rejects.toThrow('run canceled');
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledOnce();
    });
    controller.abort(new Error('run canceled'));

    await rejected;
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });

  it('aborts a screenshot on its deadline without scheduling another attempt', async () => {
    vi.useFakeTimers();
    const send = pendingTransport();
    const rejected = expect(runWithLlmConfig(config, screenshot)).rejects.toThrow('timed out after');
    await vi.runAllTimersAsync();

    await rejected;
    expect(send.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });

  it('limits a failing screenshot to three HTTP attempts', async () => {
    const send = vi
      .spyOn(OpenAI.prototype, 'fetchWithTimeout')
      .mockImplementation(() =>
        Promise.resolve(new NodeFetchResponse('busy', { status: 503, headers: { 'retry-after-ms': '1' } })),
      );

    await expect(runWithLlmConfig(config, screenshot)).rejects.toThrow('busy');
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('honors provider retry hints and retries a transient failure', async () => {
    const create = vi
      .spyOn(OpenAI.Chat.Completions.prototype, 'create')
      .mockRejectedValueOnce(new OpenAI.APIError(429, undefined, 'busy', { 'retry-after-ms': '1' }))
      .mockRejectedValue(new OpenAI.APIError(503, undefined, 'stop retrying', { 'x-should-retry': 'false' }));

    await expect(runWithLlmConfig(config, text)).rejects.toThrow('stop retrying');
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe('public entry point', () => {
  it('exposes the model calls so a host can proxy its subscription', () => {
    expect(typeof sdk.llm).toBe('function');
    expect(typeof sdk.llmJson).toBe('function');
    expect(typeof sdk.runWithLlmConfig).toBe('function');
  });
});
