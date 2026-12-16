import { Injectable } from '@nestjs/common';
import {
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  RETRY_AFTER_SECONDS,
} from './mcp.constants';
import { McpHttpError } from './mcp-errors';
import { McpMetrics } from './mcp-metrics';
import { OAuthProxyService } from './oauth-proxy.service';
import { PompeiiSignInService } from './pompeii-sign-in.service';
import { FixedWindowRateLimiter } from './rate-limiter';
import { hashToken, isWellFormedToken } from './mcp-tokens';
import type { McpCaller } from './mcp.types';

const BEARER = /^Bearer\s+(\S+)$/i;

@Injectable()
export class McpAuthenticator {
  private readonly limiter = new FixedWindowRateLimiter(
    RATE_LIMIT_MAX_REQUESTS,
    RATE_LIMIT_WINDOW_MS,
  );

  constructor(
    private readonly signIn: PompeiiSignInService,
    private readonly oauth: OAuthProxyService,
    private readonly metrics: McpMetrics,
  ) {}

  async authenticate(authorization: string | undefined): Promise<McpCaller> {
    const token = this.bearerToken(authorization);
    const issued = this.oauth.findAccessToken(token);
    if (issued) {
      this.metrics.recordAuthDecision('oauth_token');
      return { kind: 'oauth', user: issued.user, scopes: issued.scopes };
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

  private bearerToken(authorization: string | undefined): string {
    const match = authorization ? BEARER.exec(authorization.trim()) : null;
    if (!match) {
      this.metrics.recordAuthDecision('missing');
      throw this.unauthorized();
    }
    const token = match[1];
    if (!isWellFormedToken(token)) {
      this.metrics.recordAuthDecision('malformed');
      throw this.unauthorized();
    }
    return token;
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
