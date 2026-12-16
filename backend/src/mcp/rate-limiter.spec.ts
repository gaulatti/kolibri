import { FixedWindowRateLimiter } from './rate-limiter';

describe('FixedWindowRateLimiter', () => {
  it('allows up to the limit and reports the seconds until the window resets', () => {
    const limiter = new FixedWindowRateLimiter(2, 10_000);
    expect(limiter.consume('k', 0)).toEqual({ allowed: true });
    expect(limiter.consume('k', 1)).toEqual({ allowed: true });
    expect(limiter.consume('k', 2_001)).toEqual({
      allowed: false,
      retryAfterSeconds: 8,
    });
  });

  it('starts a fresh window after the reset and keeps keys independent', () => {
    const limiter = new FixedWindowRateLimiter(1, 1_000);
    expect(limiter.consume('a', 0).allowed).toBe(true);
    expect(limiter.consume('a', 500).allowed).toBe(false);
    expect(limiter.consume('a', 1_000)).toEqual({ allowed: true });
    expect(limiter.consume('b', 500)).toEqual({ allowed: true });
  });

  it('never reports less than one second of retry delay', () => {
    const limiter = new FixedWindowRateLimiter(0, 1_000);
    expect(limiter.consume('a', 0)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it('peeks at a key without counting, and reports the block once the limit is reached', () => {
    const limiter = new FixedWindowRateLimiter(2, 10_000);
    expect(limiter.peek('k', 0)).toEqual({ allowed: true });
    expect(limiter.peek('k', 0)).toEqual({ allowed: true });
    limiter.consume('k', 0);
    limiter.consume('k', 0);
    expect(limiter.peek('k', 0)).toEqual({
      allowed: false,
      retryAfterSeconds: 10,
    });
    expect(limiter.peek('k', 2_001)).toEqual({
      allowed: false,
      retryAfterSeconds: 8,
    });
    expect(limiter.peek('k', 10_000)).toEqual({ allowed: true });
  });

  it('evicts the oldest key when the key capacity is reached', () => {
    const limiter = new FixedWindowRateLimiter(1, 60_000, 2);
    limiter.consume('first', 0);
    limiter.consume('second', 0);
    limiter.consume('third', 0);
    expect(limiter.consume('first', 0)).toEqual({ allowed: true });
  });
});
