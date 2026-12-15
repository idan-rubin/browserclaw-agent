import type { CrawlPage } from 'browserclaw';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ActionReview, ApprovalGate, assertPublicText, redactPrivateValues } from '../action-review.js';
import { extractItemsFromUrls } from '../skills/extract-items.js';
import type { BrowserClaw } from 'browserclaw';

const origin = 'https://example.org';
const url = origin + '/search';
const snapshot = '- textbox "Search" [ref=e1]';
const info = { origin, privateField: false, name: 'search', destination: origin + '/results' };
const input = { action: 'type', reasoning: 'Search', text: 'maps', ref: 'e1' } as const;
function fixture() {
  const target = {
    url: vi.fn().mockResolvedValue(url),
    snapshot: vi.fn().mockResolvedValue({ snapshot }),
    evaluate: vi.fn().mockResolvedValue(info),
  };
  const confirm = vi.fn().mockResolvedValue(true);
  return { target, page: target as unknown as CrawlPage, confirm, review: new ActionReview(url, confirm) };
}

describe('reviewed actions', () => {
  it('shows the destination and exact value, then checks the same target again', async () => {
    const { page, target, review, confirm } = fixture();
    await review.authorize(input, page, url, snapshot);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(info.destination));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('maps'));
    expect(target.evaluate).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['ZIP code', '10001'],
    ['Maximum price', '2500'],
    ['Search', '2026'],
  ])('lets the owner review a numeric %s value', async (label, text) => {
    const { page, target, review, confirm } = fixture();
    const field = `- textbox "${label}" [ref=e1]`;
    target.snapshot.mockResolvedValue({ snapshot: field });
    target.evaluate.mockResolvedValue({ ...info, name: '' });
    await review.authorize({ ...input, text }, page, url, field);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(`Send: "${text}"`));
    expect(target.evaluate).toHaveBeenCalledTimes(2);
  });

  it('reviews each numeric option using the select field name', async () => {
    const { page, target, review, confirm } = fixture();
    const field = '- combobox "From" [ref=e1]';
    target.snapshot.mockResolvedValue({ snapshot: field });
    target.evaluate.mockResolvedValue({ ...info, name: 'startYear' });
    const select = { action: 'select' as const, reasoning: 'Filter', ref: 'e1', options: ['2025', '2026'] };
    await review.authorize(select, page, url, field);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Send: "2025"\nSend: "2026"'));
  });

  it('keeps the numeric exception limited to public field values', async () => {
    const { page, target, review, confirm } = fixture();
    const numeric = { ...input, text: '123456' };
    expect(() => {
      assertPublicText(numeric.text);
    }).toThrow();
    await expect(review.authorize({ ...numeric, action: 'ask_user' }, page, url, snapshot)).rejects.toThrow();
    target.evaluate.mockResolvedValueOnce({ ...info, name: 'verificationCode' });
    await expect(review.authorize(numeric, page, url, snapshot)).rejects.toThrow();
    target.evaluate.mockResolvedValueOnce({ ...info, name: 'code' });
    await expect(review.authorize(numeric, page, url, '- textbox "Code" [ref=e1]: "Search"')).rejects.toThrow();
    await expect(review.authorize({ ...numeric, query: '2026' }, page, url, snapshot)).rejects.toThrow();
    await expect(review.authorize({ ...input, text: '1234567890123456' }, page, url, snapshot)).rejects.toThrow();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('requires approval before reading another origin and before sending a search', async () => {
    const { page, target, review, confirm } = fixture();
    await review.checkPage(page);
    await review.authorize({ action: 'extract', reasoning: 'Read' }, page, url, snapshot);
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockResolvedValue(false);
    await expect(
      review.authorize({ action: 'web_search', query: 'news', reasoning: 'Read' }, page, url, snapshot),
    ).rejects.toThrow(/declined/);
    target.url.mockResolvedValue('https://other.example/');
    await expect(review.checkPage(page)).rejects.toThrow(/not approved/);
  });

  it('rejects a changed form, stale label, or moved tab after confirmation', async () => {
    const { page, target, review } = fixture();
    target.evaluate.mockResolvedValueOnce(info).mockResolvedValueOnce({ ...info, destination: origin + '/other' });
    await expect(review.authorize(input, page, url, snapshot)).rejects.toThrow(/changed/);
    target.snapshot.mockResolvedValueOnce({ snapshot: '- textbox "Name" [ref=e1]' });
    await expect(review.authorize(input, page, url, snapshot)).rejects.toThrow(/changed/);
    target.url.mockResolvedValueOnce(url).mockResolvedValueOnce(origin + '/other');
    await expect(review.authorize(input, page, url, snapshot)).rejects.toThrow(/changed/);
  });

  it('keeps private entries out of prompts, history and browser fields', async () => {
    expect(() => {
      assertPublicText('Find the museum hours');
    }).not.toThrow();
    expect(() => {
      assertPublicText('verification code: 123456');
    }).toThrow();
    expect(redactPrivateValues('otp: 123456')).not.toContain('123456');
    const { target, review, page, confirm } = fixture();
    target.evaluate.mockResolvedValue({ ...info, privateField: true });
    await expect(review.authorize(input, page, url, snapshot)).rejects.toThrow(/safely/);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('does not read a detail tab redirected to an unapproved origin', async () => {
    const tab = {
      id: 'detail',
      waitFor: vi.fn(),
      url: vi.fn().mockResolvedValue('https://elsewhere.example/'),
      evaluate: vi.fn(),
    };
    const browser = { open: vi.fn().mockResolvedValue(tab), close: vi.fn().mockResolvedValue(undefined) };
    const result = await extractItemsFromUrls(browser as unknown as BrowserClaw, [url], { enforceOrigin: true });
    expect(result.failedUrls).toEqual([url]);
    expect(tab.evaluate).not.toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalledWith('detail');
  });
});

describe('pending decisions', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it('accepts only a matching, single-use response', async () => {
    const gate = new ApprovalGate();
    const signal = new AbortController().signal;
    const first = gate.request('Search', signal, 5000, vi.fn());
    const id = gate.pending?.id ?? '';
    expect(() => {
      gate.respond('old', true);
    }).toThrow();
    expect(await gate.request('Concurrent', signal, 5000, vi.fn())).toBe(false);
    gate.respond(id, true);
    expect(() => {
      gate.respond(id, true);
    }).toThrow();
    expect(await first).toBe(true);
    const next = gate.request('Other', signal, 5000, vi.fn());
    expect(() => {
      gate.respond(id, true);
    }).toThrow();
    gate.respond(gate.pending?.id ?? '', false);
    expect(await next).toBe(false);
  });

  it('fails closed on timeout and cancellation', async () => {
    vi.useFakeTimers();
    const gate = new ApprovalGate();
    const controller = new AbortController();
    const first = gate.request('Go', controller.signal, 500, vi.fn());
    vi.advanceTimersByTime(500);
    expect(await first).toBe(false);
    const second = gate.request('Go', controller.signal, 500, vi.fn());
    controller.abort();
    expect(await second).toBe(false);
    expect(gate.pending).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
