import { type NextRequest, NextResponse } from 'next/server';
import { requireEnv } from '@/lib/env';
import { rejectCrossSite, runHeaders } from '@/lib/request';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const crossSite = rejectCrossSite(request);
  if (crossSite !== null) return crossSite;
  const { id } = await params;
  if (!/^[0-9a-f]{32}$/.test(id)) return NextResponse.json({ error: 'Invalid session ID' }, { status: 400 });

  const headers = runHeaders(request);
  if (!('X-Client-Id' in headers)) return NextResponse.json({ error: 'Run identity required' }, { status: 403 });
  try {
    const response = await fetch(`${requireEnv('BACKEND_URL')}/api/v1/sessions/${id}/display`, {
      method: 'POST',
      headers,
      cache: 'no-store',
      signal: request.signal,
    });
    if (!response.ok) return NextResponse.json({ error: 'Display unavailable' }, { status: response.status });
    const data = (await response.json()) as { display_token: string };
    return NextResponse.json({ display_token: data.display_token }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Service unavailable' }, { status: 503 });
  }
}
