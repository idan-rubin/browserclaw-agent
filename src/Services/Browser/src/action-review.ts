import { NavigationRaceError, StaleRefError, TargetNotFoundError } from 'browserclaw';
import type { CrawlPage } from 'browserclaw';
import { HttpError, type AgentAction } from './types.js';

const PRIVATE_FIELD =
  /\b(?:password|passcode|pin|cvv|cvc|card number|security code|verification code|one.time (?:code|password)|otp|api key|access token|secret)\b/i;
const PRIVATE_VALUE = /\b(?:\d[ -]?){13,19}\b|\b(?:sk-|ghp_|Bearer )[a-z0-9_-]{12,}/i;
const SHORT_NUMBER = /^\s*\d{4,8}\s*$/;
const PUBLIC_NUMBER_FIELD =
  /\b(?:zip(?:code)?|postal(?:code)?|postcode|year|price|budget|rent|quantity|amount|search)\b/i;

class StaleReviewError extends Error {}

export function isStaleReviewError(err: unknown): boolean {
  return (
    err instanceof StaleReviewError ||
    err instanceof StaleRefError ||
    err instanceof TargetNotFoundError ||
    err instanceof NavigationRaceError
  );
}

export function redactPrivateValues(text: string): string {
  return text
    .replace(new RegExp(PRIVATE_VALUE, 'gi'), '[redacted]')
    .replace(
      /\b(password|passcode|pin|cvv|cvc|verification code|otp|api[_ -]?key|access[_ -]?token|secret)\s*(?:is\s+|[:=]\s*)\S+/gi,
      '$1 [redacted]',
    );
}

export function assertPublicText(text: string): void {
  if (PRIVATE_FIELD.test(text) || redactPrivateValues(text) !== text || SHORT_NUMBER.test(text)) {
    throw new HttpError(400, 'Keep passwords, payment details and verification codes out of browser tasks.');
  }
}

export interface Approval {
  id: string;
  description: string;
}

export class ApprovalGate {
  private current?: { request: Approval; settle: (allow: boolean) => void };

  get pending(): Approval | undefined {
    return this.current?.request;
  }

  async request(
    description: string,
    signal: AbortSignal,
    timeout: number,
    send: (approval: Approval) => void,
  ): Promise<boolean> {
    if (this.current !== undefined || signal.aborted) return false;
    const request = { id: crypto.randomUUID(), description };
    const decision = new Promise<boolean>((resolve) => {
      this.current = { request, settle: resolve };
    });
    const cancel = () => {
      if (this.current?.request.id === request.id) this.current.settle(false);
    };
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, timeout);
    try {
      send(request);
      return await decision;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (this.pending?.id === request.id) this.current = undefined;
    }
  }

  respond(id: string, allow: boolean): void {
    if (this.current?.request.id !== id) throw new HttpError(409, 'This approval is no longer active.');
    this.current.settle(allow);
    this.current = undefined;
  }
}

type Confirm = (description: string) => Promise<boolean>;

function destination(url: string): URL {
  const parsed = new URL(url);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username !== '' || parsed.password !== '') {
    throw new Error('Choose a public web address without credentials.');
  }
  assertPublicText(decodeURIComponent(parsed.href));
  return parsed;
}

// Read metadata only. Page text and model arguments never become executable source.
const TARGET_INFO = String.raw`(el) => {
  const form = el.form || el.closest('form');
  const link = el.closest('a[href]');
  const privateField = el.type === 'password' || /^(cc-|current-password|new-password|one-time-code)/i.test(el.autocomplete || '');
  return { origin: location.origin, privateField, name: el.name || '',
    destination: link ? link.href : el.hasAttribute('formaction') ? el.formAction : form ? form.action : '' };
}`;

async function targetDetails(
  page: CrawlPage,
  ref: string | undefined,
  snapshot: string,
  origin: string,
): Promise<{ description: string; allowsNumbers: boolean }> {
  const lines = ref === undefined ? [] : snapshot.split('\n').filter((line) => line.includes('[ref=' + ref + ']'));
  if (ref !== undefined && !/^[\w:-]+$/.test(ref)) throw new Error('Invalid field reference.');
  if (ref !== undefined && lines.length !== 1) throw new StaleReviewError('The selected field is no longer available.');
  const info =
    ref === undefined
      ? await page.evaluate('() => (' + TARGET_INFO + ')(document.activeElement)')
      : await page.evaluate(TARGET_INFO, { ref });
  if (
    typeof info !== 'object' ||
    info === null ||
    !('origin' in info) ||
    info.origin !== origin ||
    !('privateField' in info) ||
    info.privateField !== false ||
    !('name' in info) ||
    typeof info.name !== 'string' ||
    !('destination' in info) ||
    typeof info.destination !== 'string'
  ) {
    throw new Error('Cannot review this field safely.');
  }
  const label = lines[0]?.trim() ?? 'Focused element';
  // Only the label and field name identify a numeric input, never its ref or current value.
  const field = (label.split('[ref=')[0] + ' ' + info.name).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  if (PRIVATE_FIELD.test(label + ' ' + info.name) || PRIVATE_FIELD.test(field))
    throw new Error('Private fields require manual entry.');
  const to = info.destination === '' ? '' : '\nDestination: ' + destination(info.destination).href;
  return {
    description: 'Page label: ' + JSON.stringify(label) + '\nField: ' + JSON.stringify(info.name) + to,
    allowsNumbers: PUBLIC_NUMBER_FIELD.test(field),
  };
}

export class ActionReview {
  private origin: string | undefined;

  constructor(
    initialUrl: string | undefined,
    private readonly confirm: Confirm,
  ) {
    this.origin =
      initialUrl === undefined || initialUrl === '' || initialUrl === 'about:blank'
        ? undefined
        : destination(initialUrl).origin;
  }

  async checkPage(page: CrawlPage): Promise<string> {
    const url = await page.url();
    if (url === 'about:blank' || url === '') return url;
    const { origin } = destination(url);
    if (origin === this.origin) return url;
    if (!(await this.confirm('Allow the agent to read the page at ' + origin + '?')) || (await page.url()) !== url) {
      throw new Error('Page access was not approved.');
    }
    this.origin = origin;
    return url;
  }

  async authorize(action: AgentAction, page: CrawlPage, expected: string, snapshot: string): Promise<void> {
    if (['done', 'fail', 'wait', 'scroll'].includes(action.action)) return;
    if (action.action === 'ask_user') {
      assertPublicText(action.text ?? action.reasoning);
      return;
    }
    if ((await page.url()) !== expected) throw new StaleReviewError('The page changed before review.');
    const current = expected === '' || expected === 'about:blank' ? undefined : destination(expected).origin;
    if (current !== undefined && current !== this.origin) throw new Error('The current site has not been approved.');
    if (action.action === 'extract' && (action.urls?.length ?? 0) === 0) return;
    if (['type', 'click', 'select'].includes(action.action) && action.ref === undefined)
      throw new Error('A field is required.');
    if (action.action === 'keyboard' && action.ref !== undefined)
      throw new Error('Keyboard input uses the focused field.');
    const inspect = action.ref !== undefined || action.action === 'keyboard';
    const target = inspect ? await targetDetails(page, action.ref, snapshot, current ?? '') : undefined;
    const next = action.action === 'navigate' && action.url !== undefined ? destination(action.url) : undefined;
    const urls = action.urls?.map((url) => destination(url).href);
    const values = [next?.href, ...(urls ?? []), action.key, action.query, action.tab_id].filter(
      (value): value is string => value !== undefined,
    );
    for (const value of values) assertPublicText(value);
    // Only the actual input to a recognized public field can be a short number.
    const addInput = (value: string, kind: 'type' | 'select') => {
      if (action.action !== kind || target?.allowsNumbers !== true || !SHORT_NUMBER.test(value))
        assertPublicText(value);
      values.push(value);
    };
    if (action.text !== undefined) addInput(action.text, 'type');
    for (const option of action.options ?? []) addInput(option, 'select');
    const details = [
      'Action: ' + action.action,
      'Current site: ' + (current ?? 'a blank tab'),
      target?.description,
      ...values.map((value) => 'Send: ' + JSON.stringify(value)),
    ]
      .filter(Boolean)
      .join('\n');
    if (!(await this.confirm(details))) throw new Error('Action declined or approval expired.');
    if (target !== undefined) {
      if ((await page.url()) !== expected) throw new StaleReviewError('The page changed during review.');
      const fresh = (await page.snapshot({ interactive: true, compact: true })).snapshot;
      if ((await targetDetails(page, action.ref, fresh, current ?? '')).description !== target.description)
        throw new StaleReviewError('The selected field changed during review.');
    }
    if ((await page.url()) !== expected) throw new StaleReviewError('The page changed during review.');
    if (next !== undefined) this.origin = next.origin;
  }
}
