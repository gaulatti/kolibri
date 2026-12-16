import type { Request } from 'express';
import { clientAddress } from './client-address';

function req(peer: string, headers: Record<string, string> = {}): Request {
  return { headers, socket: { remoteAddress: peer } } as unknown as Request;
}

describe('clientAddress', () => {
  it('separates two clients behind one proxy address by X-Real-IP', () => {
    const a = clientAddress(req('127.0.0.1', { 'x-real-ip': '203.0.113.1' }));
    const b = clientAddress(req('127.0.0.1', { 'x-real-ip': '203.0.113.2' }));
    expect(a).toBe('203.0.113.1');
    expect(b).toBe('203.0.113.2');
  });

  it('uses the rightmost X-Forwarded-For entry, never the client-controlled leftmost', () => {
    expect(
      clientAddress(
        req('10.1.2.3', { 'x-forwarded-for': '6.6.6.6, 203.0.113.5' }),
      ),
    ).toBe('203.0.113.5');
  });

  it('ignores forwarding headers from a peer that is not a proxy', () => {
    expect(clientAddress(req('198.51.100.7', { 'x-real-ip': '1.2.3.4' }))).toBe(
      '198.51.100.7',
    );
  });

  it('falls back to the peer, then to anonymous', () => {
    expect(clientAddress(req('127.0.0.1'))).toBe('127.0.0.1');
    expect(clientAddress({ headers: {} } as unknown as Request)).toBe(
      'anonymous',
    );
  });

  it('takes the last value of an array header and ignores blank ones', () => {
    const request = {
      headers: { 'x-real-ip': ['1.1.1.1', '203.0.113.9'] },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;
    expect(clientAddress(request)).toBe('203.0.113.9');
    expect(clientAddress(req('127.0.0.1', { 'x-real-ip': '  ' }))).toBe(
      '127.0.0.1',
    );
  });
});
