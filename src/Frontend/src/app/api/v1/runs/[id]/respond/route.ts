import { type NextRequest, NextResponse } from 'next/server';
import { requireEnv, backendHeaders } from '@/lib/env';
import { bodyErrorResponse, readJsonBody, rejectCrossSite } from '@/lib/request';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{32}$/i;
const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid session ID' }, { status: 400 });
  }
  const crossSite = rejectCrossSite(request);
  if (crossSite !== null) return crossSite;
  const backendUrl = requireEnv('BACKEND_URL');

  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_BODY_BYTES);
  } catch (err) {
    return bodyErrorResponse(err);
  }

  try {
    const res = await fetch(`${backendUrl}/api/v1/sessions/${id}/respond`, {
      method: 'POST',
      headers: {
        ...backendHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as unknown;
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: 'Service unavailable' }, { status: 503 });
  }
}
