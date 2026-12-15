import { isIP } from 'node:net';
import { requireEnv, backendHeaders } from './env';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { type NextRequest, NextResponse } from 'next/server';

export const CLIENT_COOKIE = 'bc_client';
const CLIENT_ID_RE = /^[0-9a-f]{32}$/;
const CLIENT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export class BodyTooLargeError extends Error {}

export function rejectCrossSite(request: NextRequest): NextResponse | null {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return NextResponse.json({ error: 'forbidden', code: 'CROSS_SITE' }, { status: 403 });
  }
  const origin = request.headers.get('origin');
  if (origin === null) return null;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return NextResponse.json({ error: 'forbidden', code: 'CROSS_SITE' }, { status: 403 });
  }
  if (originHost !== request.headers.get('host')) {
    return NextResponse.json({ error: 'forbidden', code: 'CROSS_SITE' }, { status: 403 });
  }
  return null;
}

export async function readJsonBody(request: NextRequest, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new BodyTooLargeError();
  if (request.body === null) throw new SyntaxError('Empty body');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf-8')) as unknown;
}

export function bodyErrorResponse(err: unknown): NextResponse {
  if (err instanceof BodyTooLargeError) {
    return NextResponse.json({ error: 'payload_too_large', code: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
  }
  return NextResponse.json({ error: 'bad_request', code: 'INVALID_JSON' }, { status: 400 });
}

function signature(id: string): string {
  return createHmac('sha256', requireEnv('BROWSER_INTERNAL_TOKEN'))
    .update('bc-client-v1:' + id)
    .digest('hex');
}

function verifiedClient(request: NextRequest): string | undefined {
  const parts = (request.cookies.get(CLIENT_COOKIE)?.value ?? '').split('.');
  if (parts.length !== 2) return undefined;
  const [id, mac] = parts;
  if (!CLIENT_ID_RE.test(id) || !/^[a-f0-9]{64}$/.test(mac)) return undefined;
  return timingSafeEqual(Buffer.from(mac), Buffer.from(signature(id))) ? id : undefined;
}

export function clientId(request: NextRequest): { id: string; isNew: boolean } {
  const existing = verifiedClient(request);
  return { id: existing ?? randomBytes(16).toString('hex'), isNew: existing === undefined };
}

export function runHeaders(request: NextRequest): Record<string, string> {
  const owner = verifiedClient(request);
  return owner !== undefined ? { ...backendHeaders(), 'X-Client-Id': owner } : backendHeaders();
}

export function canViewDisplay(request: NextRequest, ticket: string): boolean {
  const owner = verifiedClient(request);
  const match = /^(\d{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(ticket);
  if (owner === undefined || match === null || Number(match[1]) <= Date.now()) return false;
  const [, expires, nonce, mac] = match;
  const expected = createHmac('sha256', requireEnv('BROWSER_INTERNAL_TOKEN'))
    .update('display:client:' + owner + ':' + expires + ':' + nonce)
    .digest();
  return timingSafeEqual(expected, Buffer.from(mac, 'hex'));
}

export function clientAddress(request: NextRequest): string {
  if (process.env.TRUST_INGRESS !== 'true') return '127.0.0.1';
  const peer = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return peer !== undefined && isIP(peer) !== 0 ? peer : '127.0.0.1';
}

export function setClientCookie(response: NextResponse, request: NextRequest, id: string): void {
  const secure = request.headers.get('x-forwarded-proto') === 'https' || request.nextUrl.protocol === 'https:';
  response.cookies.set(CLIENT_COOKIE, id + '.' + signature(id), {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: CLIENT_COOKIE_MAX_AGE,
  });
}

export function compareKeyMatches(request: NextRequest): boolean {
  const expected = process.env.COMPARE_GUID;
  const provided = request.headers.get('x-compare-key');
  if (expected == null || expected === '' || provided === null) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
