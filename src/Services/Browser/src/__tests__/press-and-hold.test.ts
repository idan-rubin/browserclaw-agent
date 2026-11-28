import { describe, it, expect, vi } from 'vitest';
import type { CrawlPage } from 'browserclaw';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { pressAndHold, MAX_HOLD_MS } = await import('../skills/press-and-hold.js');

function challengePage(): { page: CrawlPage; press: ReturnType<typeof vi.fn> } {
  const press = vi.fn().mockResolvedValue(undefined);
  const button = { text: 'Press & Hold', width: 200, height: 60, x: 300, y: 400, tag: 'DIV', source: 'main' };
  const evaluate = vi.fn((script: string) => {
    if (script.includes('BUTTON_Y_OFFSET'))
      return Promise.resolve(JSON.stringify({ found: true, best: button, candidates: [button] }));
    if (script.includes('innerText.match')) return Promise.resolve(false);
    return Promise.resolve(true);
  });
  const page = { evaluate, pressAndHold: press, waitFor: vi.fn().mockResolvedValue(undefined) };
  return { page: page as unknown as CrawlPage, press };
}

describe('pressAndHold', () => {
  it('caps a requested hold at the longest hold browserclaw accepts', async () => {
    const { page, press } = challengePage();

    expect(await pressAndHold(page, { holdMs: 60_000 })).toBe(true);

    expect(press).toHaveBeenCalledTimes(1);
    expect((press.mock.calls[0][2] as { holdMs: number }).holdMs).toBe(MAX_HOLD_MS);
  });

  it('keeps a requested hold that is within the limit', async () => {
    const { page, press } = challengePage();

    await pressAndHold(page, { holdMs: 12_000 });

    expect((press.mock.calls[0][2] as { holdMs: number }).holdMs).toBe(12_000);
  });
});
