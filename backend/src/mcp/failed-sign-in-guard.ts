import { Injectable } from '@nestjs/common';
import { FAILED_SIGN_IN_MAX, FAILED_SIGN_IN_WINDOW_MS } from './mcp.constants';
import { FixedWindowRateLimiter, type RateLimitVerdict } from './rate-limiter';

/**
 * Per-client limit on failed sign-ins, shared by the bearer path and the consent form.
 * An attempt is reserved before Authorize is called, so a parallel burst cannot
 * outrun the limit; a sign-in that is allowed (or undecidable) gives it back.
 */
@Injectable()
export class FailedSignInGuard {
  private readonly attempts = new FixedWindowRateLimiter(
    FAILED_SIGN_IN_MAX,
    FAILED_SIGN_IN_WINDOW_MS,
  );

  reserve(client: string, now: number = Date.now()): RateLimitVerdict {
    const verdict = this.attempts.consume(client, now);
    if (!verdict.allowed) this.attempts.release(client);
    return verdict;
  }

  release(client: string): void {
    this.attempts.release(client);
  }
}
