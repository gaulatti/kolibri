import { MAX_STORE_ENTRIES } from './mcp.constants';

export type RateLimitVerdict =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

type Window = { count: number; resetAt: number };

export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly capacity = MAX_STORE_ENTRIES,
  ) {}

  /** Reports whether the key is over its limit without counting a new attempt. */
  peek(key: string, now: number): RateLimitVerdict {
    const window = this.windows.get(key);
    if (!window || window.resetAt <= now || window.count < this.limit) {
      return { allowed: true };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((window.resetAt - now) / 1000)),
    };
  }

  /** Gives back one counted attempt. */
  release(key: string): void {
    const window = this.windows.get(key);
    if (window && window.count > 0) window.count -= 1;
  }

  consume(key: string, now: number): RateLimitVerdict {
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      if (!window && this.windows.size >= this.capacity) {
        this.windows.delete(this.windows.keys().next().value as string);
      }
      window = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    if (window.count <= this.limit) return { allowed: true };
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((window.resetAt - now) / 1000)),
    };
  }
}
