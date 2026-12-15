import type { NextRequest } from 'next/server';
import { canViewDisplay } from '@/lib/request';

// Traefik calls this on the VNC router before forwarding to websockify.
// Static noVNC assets need no ticket. The socket also requires a live TokenFile entry.
export function GET(request: NextRequest) {
  const uri = request.headers.get('x-forwarded-uri');
  if (uri === null) return new Response(null, { status: 403 });
  const url = new URL(uri, 'http://localhost');
  const tickets = url.searchParams.getAll('token');
  const asset = tickets.length === 0 && !url.pathname.endsWith('/websockify');
  const valid = tickets.length === 1 && canViewDisplay(request, tickets[0]);
  return new Response(null, { status: asset || valid ? 204 : 403, headers: { 'Cache-Control': 'no-store' } });
}
