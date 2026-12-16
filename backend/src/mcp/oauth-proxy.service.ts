import { createHash, createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { BoundedStore, type Expiring } from './bounded-store';
import {
  ACCESS_TOKEN_TTL_MS,
  ANONYMOUS_CLIENT,
  AUTHORIZATION_CODE_TTL_MS,
  CLIENT_TTL_MS,
  MAX_STORE_ENTRIES,
  MCP_CONFIGURATION,
  RETRY_AFTER_SECONDS,
  TRANSACTION_TTL_MS,
} from './mcp.constants';
import { type McpConfiguration } from './mcp.config';
import { McpHttpError } from './mcp-errors';
import {
  FailedSignInGuard,
  type FailedSignInGuard as FailedSignInGuardRef,
} from './failed-sign-in-guard';
import {
  hashToken,
  isAuthorizeToken,
  randomToken,
  safeEqual,
} from './mcp-tokens';
import {
  PompeiiSignInService,
  type PompeiiSignInService as PompeiiSignInServiceRef,
} from './pompeii-sign-in.service';

type Client = Expiring & { clientId: string; redirectUris: string[] };
type Transaction = Expiring & {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  bindingId: string;
};
type AuthorizationCode = Expiring & {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  user: AuthenticatedUser;
  scopes: readonly string[];
};
type AccessToken = Expiring & {
  user: AuthenticatedUser;
  scopes: readonly string[];
};

export type AuthorizeRequest = {
  transactionId: string;
  bindingId: string;
  csrf: string;
};

export type ConsentInput = {
  transactionId: string;
  csrf: string;
  binding: string | undefined;
  pat: string;
  client?: string;
};

export type TokenResponse = {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  scope: string;
};

const MAX_REDIRECT_URI_LENGTH = 2048;
const MAX_STATE_LENGTH = 512;
const VERIFIER_SHAPE = /^[A-Za-z0-9._~-]{43,128}$/;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
]);

@Injectable()
export class OAuthProxyService {
  private readonly clients = new BoundedStore<Client>(MAX_STORE_ENTRIES);
  private readonly transactions = new BoundedStore<Transaction>(
    MAX_STORE_ENTRIES,
  );
  private readonly codes = new BoundedStore<AuthorizationCode>(
    MAX_STORE_ENTRIES,
  );
  private readonly tokens = new BoundedStore<AccessToken>(MAX_STORE_ENTRIES);

  constructor(
    @Inject(MCP_CONFIGURATION)
    private readonly config: McpConfiguration,
    // Type-only alias, not the value import: see McpAuthenticator for why.
    @Inject(PompeiiSignInService)
    private readonly signIn: PompeiiSignInServiceRef,
    @Inject(FailedSignInGuard)
    private readonly failures: FailedSignInGuardRef,
  ) {}

  protectedResourceMetadata(): Record<string, unknown> {
    return {
      resource: `${this.config.publicUrl}/mcp`,
      authorization_servers: [this.config.publicUrl],
      bearer_methods_supported: ['header'],
    };
  }

  authorizationServerMetadata(): Record<string, unknown> {
    const base = this.config.publicUrl;
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    };
  }

  register(body: unknown): Record<string, unknown> {
    const redirectUris = stringArray(objectOrEmpty(body).redirect_uris);
    if (redirectUris.length === 0) {
      throw invalid(
        400,
        'invalid_client_metadata',
        'redirect_uris must list at least one URI',
      );
    }
    for (const uri of redirectUris) this.assertAllowedRedirect(uri);

    const clientId = randomToken();
    const issuedAt = Date.now();
    const stored = this.clients.put(
      clientId,
      { clientId, redirectUris, expiresAt: issuedAt + CLIENT_TTL_MS },
      issuedAt,
    );
    if (!stored) throw this.capacityExhausted();
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(issuedAt / 1000),
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
      response_types: ['code'],
    };
  }

  beginAuthorization(query: Record<string, unknown>): AuthorizeRequest {
    const now = Date.now();
    const client = this.clients.get(stringOf(query.client_id), now);
    if (!client) throw invalid(400, 'invalid_client', 'Unknown client_id');
    const redirectUri = stringOf(query.redirect_uri);
    if (!client.redirectUris.includes(redirectUri)) {
      throw invalid(400, 'invalid_request', 'redirect_uri is not registered');
    }
    if (query.response_type !== 'code') {
      throw invalid(400, 'unsupported_response_type', 'Use response_type=code');
    }
    const codeChallenge = stringOf(query.code_challenge);
    if (!codeChallenge || query.code_challenge_method !== 'S256') {
      throw invalid(400, 'invalid_request', 'PKCE with S256 is required');
    }
    const state = stringOf(query.state).slice(0, MAX_STATE_LENGTH) || null;
    const transactionId = randomToken();
    const bindingId = randomToken();
    const stored = this.transactions.put(
      transactionId,
      {
        clientId: client.clientId,
        redirectUri,
        state,
        codeChallenge,
        bindingId,
        expiresAt: now + TRANSACTION_TTL_MS,
      },
      now,
    );
    if (!stored) throw this.capacityExhausted();
    return {
      transactionId,
      bindingId,
      csrf: this.csrfFor(transactionId, bindingId),
    };
  }

  /** Completes sign-in: verifies the binding and form, then asks Pompeii Authorize. */
  async consent(input: ConsentInput): Promise<string> {
    const now = Date.now();
    const transaction = this.transactions.get(input.transactionId, now);
    if (!transaction) {
      throw invalid(400, 'invalid_request', 'The sign-in request has expired');
    }
    if (!input.binding || !safeEqual(input.binding, transaction.bindingId)) {
      throw invalid(400, 'invalid_request', 'The sign-in is not bound');
    }
    const expectedCsrf = this.csrfFor(input.transactionId, input.binding);
    if (!safeEqual(input.csrf, expectedCsrf)) {
      throw invalid(400, 'invalid_request', 'The consent form is invalid');
    }
    this.transactions.take(input.transactionId, now);

    const client = input.client ?? ANONYMOUS_CLIENT;
    const verdict = this.failures.reserve(client);
    if (!verdict.allowed) {
      throw new McpHttpError(
        429,
        'rate_limited',
        'rate_limited',
        'Too many failed sign-in attempts',
        verdict.retryAfterSeconds,
      );
    }
    if (!isAuthorizeToken(input.pat)) {
      throw new McpHttpError(
        401,
        'unauthorized',
        'unauthorized',
        'The personal access token is malformed',
      );
    }
    const result = await this.signIn.signIn(input.pat);
    if (result.decision !== 'deny') this.failures.release(client);
    if (result.decision === 'deny') {
      throw new McpHttpError(
        403,
        'forbidden',
        'forbidden',
        'The personal access token is not permitted',
      );
    }
    if (result.decision === 'undecidable') {
      throw new McpHttpError(
        503,
        'unavailable',
        'unavailable',
        'Authorization is temporarily unavailable',
        RETRY_AFTER_SECONDS,
      );
    }

    const code = randomToken();
    const stored = this.codes.put(
      hashToken(code),
      {
        clientId: transaction.clientId,
        redirectUri: transaction.redirectUri,
        codeChallenge: transaction.codeChallenge,
        user: result.user,
        scopes: result.scopes,
        expiresAt: now + AUTHORIZATION_CODE_TTL_MS,
      },
      now,
    );
    if (!stored) throw this.capacityExhausted();
    const target = new URL(transaction.redirectUri);
    target.searchParams.set('code', code);
    if (transaction.state !== null) {
      target.searchParams.set('state', transaction.state);
    }
    return target.toString();
  }

  exchangeCode(body: Record<string, unknown>): TokenResponse {
    if (body.grant_type !== 'authorization_code') {
      throw invalid(
        400,
        'unsupported_grant_type',
        'Use grant_type=authorization_code',
      );
    }
    const now = Date.now();
    // Taking the code consumes it: a replay finds nothing.
    const code = this.codes.take(hashToken(stringOf(body.code)), now);
    const verifier = stringOf(body.code_verifier);
    if (!code || !VERIFIER_SHAPE.test(verifier)) {
      throw invalid(400, 'invalid_grant', 'The authorization code is invalid');
    }
    const matches =
      code.clientId === stringOf(body.client_id) &&
      code.redirectUri === stringOf(body.redirect_uri) &&
      safeEqual(challengeOf(verifier), code.codeChallenge);
    if (!matches) {
      throw invalid(400, 'invalid_grant', 'The authorization code is invalid');
    }

    const accessToken = randomToken();
    const stored = this.tokens.put(
      hashToken(accessToken),
      {
        user: code.user,
        scopes: code.scopes,
        expiresAt: now + ACCESS_TOKEN_TTL_MS,
      },
      now,
    );
    if (!stored) throw this.capacityExhausted();
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      scope: code.scopes.join(' '),
    };
  }

  findAccessToken(
    token: string,
  ): { user: AuthenticatedUser; scopes: readonly string[] } | undefined {
    const issued = this.tokens.get(hashToken(token), Date.now());
    return issued ? { user: issued.user, scopes: issued.scopes } : undefined;
  }

  private assertAllowedRedirect(uri: string): void {
    let parsed: URL;
    try {
      parsed = new URL(uri);
    } catch {
      throw invalid(400, 'invalid_redirect_uri', 'redirect_uri is not a URL');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw invalid(
        400,
        'invalid_redirect_uri',
        'redirect_uri must be http(s)',
      );
    }
    const host = parsed.hostname.toLowerCase();
    if (!this.config.redirectHosts.includes(host)) {
      throw invalid(
        400,
        'invalid_redirect_uri',
        'redirect host is not allowed',
      );
    }
    // Plain http is allowed only to loopback hosts; every other host must use https.
    if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(host)) {
      throw invalid(
        400,
        'invalid_redirect_uri',
        'redirect_uri must use https for non-loopback hosts',
      );
    }
  }

  private csrfFor(transactionId: string, bindingId: string): string {
    return createHmac('sha256', this.config.consentSecret)
      .update(`${transactionId}.${bindingId}`)
      .digest('base64url');
  }

  private capacityExhausted(): McpHttpError {
    return new McpHttpError(
      503,
      'unavailable',
      'unavailable',
      'Sign-in capacity is temporarily exhausted',
      RETRY_AFTER_SECONDS,
    );
  }
}

function invalid(status: number, code: string, message: string): McpHttpError {
  return new McpHttpError(status, 'bad_request', code, message);
}

function objectOrEmpty(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const valid = value.every(
    (item) =>
      typeof item === 'string' &&
      item.length > 0 &&
      item.length <= MAX_REDIRECT_URI_LENGTH,
  );
  return valid ? (value as string[]) : [];
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function challengeOf(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}
