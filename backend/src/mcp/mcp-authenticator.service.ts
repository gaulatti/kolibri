import { Inject, Injectable } from '@nestjs/common';
import {
  ANONYMOUS_CLIENT,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  RETRY_AFTER_SECONDS,
} from './mcp.constants';
import { McpHttpError } from './mcp-errors';
import { McpMetrics, type McpMetrics as McpMetricsRef } from './mcp-metrics';
import {
  OAuthProxyService,
  type OAuthProxyService as OAuthProxyServiceRef,
} from './oauth-proxy.service';
import {
  PompeiiSignInService,
  type PompeiiSignInService as PompeiiSignInServiceRef,
} from './pompeii-sign-in.service';
import {
  FailedSignInGuard,
  type FailedSignInGuard as FailedSignInGuardRef,
} from './failed-sign-in-guard';
import { FixedWindowRateLimiter } from './rate-limiter';
import { hashToken, isAuthorizeToken, isWellFormedToken } from './mcp-tokens';
import type { McpCaller } from './mcp.types';

const BEARER = /^Bearer\s+(\S+)$/i;

@Injectable()
export class McpAuthenticator {
  // Authorize calls per token.
  private readonly limiter = new FixedWindowRateLimiter(
    RATE_LIMIT_MAX_REQUESTS,
    RATE_LIMIT_WINDOW_MS,
  );

  // Parameters are typed through type-only aliases: a value-typed parameter makes
  // ts-jest emit an Object fallback that no test can reach. @Inject keeps the DI token.
  constructor(
    @Inject(PompeiiSignInService)
    private readonly signIn: PompeiiSignInServiceRef,
    @Inject(OAuthProxyService)
    private readonly oauth: OAuthProxyServiceRef,
    @Inject(McpMetrics)
    private readonly metrics: McpMetricsRef,
    @Inject(FailedSignInGuard)
    private readonly failures: FailedSignInGuardRef,
  ) {}

  async authenticate(
    authorization: string | undefined,
    client: string = ANONYMOUS_CLIENT,
  ): Promise<McpCaller> {
    const token = this.bearerToken(authorization, client);
    const issued = this.oauth.findAccessToken(token);
    if (issued) {
      this.metrics.recordAuthDecision('oauth_token');
      return { kind: 'oauth', user: issued.user, scopes: issued.scopes };
    }

    // Reserved before Authorize so a parallel burst cannot outrun the limit.
    this.reserveAttempt(client);
    if (!isAuthorizeToken(token)) {
      this.metrics.recordAuthDecision('malformed');
      throw this.unauthorized();
    }

    const verdict = this.limiter.consume(hashToken(token), Date.now());
    if (!verdict.allowed) {
      this.metrics.recordAuthDecision('rate_limited');
      throw new McpHttpError(
        429,
        'rate_limited',
        'rate_limited',
        'Too many authentication attempts',
        verdict.retryAfterSeconds,
      );
    }

    const result = await this.signIn.signIn(token);
    if (result.decision !== 'deny') this.failures.release(client);
    if (result.decision === 'allow') {
      return { kind: 'pat', user: result.user, scopes: result.scopes };
    }
    if (result.decision === 'deny') {
      throw new McpHttpError(
        403,
        'forbidden',
        'forbidden',
        'The personal access token is not permitted',
      );
    }
    throw new McpHttpError(
      503,
      'unavailable',
      'unavailable',
      'Authorization is temporarily unavailable',
      RETRY_AFTER_SECONDS,
    );
  }

  private bearerToken(
    authorization: string | undefined,
    client: string,
  ): string {
    const match = authorization ? BEARER.exec(authorization.trim()) : null;
    if (!match) {
      this.metrics.recordAuthDecision('missing');
      throw this.unauthorized();
    }
    const token = match[1];
    if (!isWellFormedToken(token)) {
      this.reserveAttempt(client);
      this.metrics.recordAuthDecision('malformed');
      throw this.unauthorized();
    }
    return token;
  }

  /** Counts one sign-in attempt for the client; a client over the limit gets 429. */
  private reserveAttempt(client: string): void {
    const verdict = this.failures.reserve(client);
    if (verdict.allowed) return;
    this.metrics.recordAuthDecision('rate_limited');
    throw new McpHttpError(
      429,
      'rate_limited',
      'rate_limited',
      'Too many failed sign-in attempts',
      verdict.retryAfterSeconds,
    );
  }

  private unauthorized(): McpHttpError {
    return new McpHttpError(
      401,
      'unauthorized',
      'unauthorized',
      'Authentication required',
    );
  }
}
