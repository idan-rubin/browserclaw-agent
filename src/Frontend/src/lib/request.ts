import { randomBytes, timingSafeEqual } from 'node:crypto';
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

export function clientId(request: NextRequest): { id: string; isNew: boolean } {
  const existing = request.cookies.get(CLIENT_COOKIE)?.value;
  if (existing !== undefined && CLIENT_ID_RE.test(existing)) return { id: existing, isNew: false };
  return { id: randomBytes(16).toString('hex'), isNew: true };
}

export function setClientCookie(response: NextResponse, request: NextRequest, id: string): void {
  const secure = request.headers.get('x-forwarded-proto') === 'https' || request.nextUrl.protocol === 'https:';
  response.cookies.set(CLIENT_COOKIE, id, {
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
