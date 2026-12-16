import type { Request } from 'express';
import { ANONYMOUS_CLIENT } from './mcp.constants';

const PRIVATE_PEER =
  /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i;

/**
 * The address of the calling client. The backend runs behind a reverse proxy on a
 * loopback or private address, so request.ip is the proxy. Forwarding headers are
 * believed only when the peer is such a proxy, and then only the value the proxy
 * itself wrote: X-Real-IP, else the rightmost X-Forwarded-For entry (the leftmost
 * is client-controlled).
 */
export function clientAddress(request: Request): string {
  const peer = request.socket?.remoteAddress || request.ip || '';
  if (peer && PRIVATE_PEER.test(peer)) {
    const real = headerValue(request.headers['x-real-ip']);
    if (real) return real;
    const forwarded = headerValue(request.headers['x-forwarded-for']);
    const last = forwarded?.split(',').pop()?.trim();
    if (last) return last;
  }
  return peer || ANONYMOUS_CLIENT;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value[value.length - 1] : value;
  return text?.trim() || undefined;
}
