import { McpAuthenticator } from './mcp-authenticator.service';
import { FailedSignInGuard } from './failed-sign-in-guard';
import { McpHttpError } from './mcp-errors';
import { McpMetrics } from './mcp-metrics';
import type { OAuthProxyService } from './oauth-proxy.service';
import type { PompeiiSignInService } from './pompeii-sign-in.service';

// A well-formed Pompeii personal access token: the prefix and 43 base64url characters.
const TOKEN = 'pmp_pat_' + 'a'.repeat(43);
const JWT = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhbGljZSJ9.c2lnbmF0dXJl';

describe('McpAuthenticator', () => {
  let signIn: { signIn: jest.Mock };
  let oauth: { findAccessToken: jest.Mock };
  let metrics: McpMetrics;
  let authenticator: McpAuthenticator;
  let now: number;

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    signIn = { signIn: jest.fn() };
    oauth = { findAccessToken: jest.fn().mockReturnValue(undefined) };
    metrics = new McpMetrics();
    authenticator = new McpAuthenticator(
      signIn as unknown as PompeiiSignInService,
      oauth as unknown as OAuthProxyService,
      metrics,
      new FailedSignInGuard(),
    );
  });

  afterEach(() => jest.restoreAllMocks());

  async function failureOf(promise: Promise<unknown>): Promise<McpHttpError> {
    try {
      await promise;
    } catch (error) {
      return error as McpHttpError;
    }
    throw new Error('expected the authentication to fail');
  }

  it('refuses a missing or non-bearer Authorization header with 401', async () => {
    const missing = await failureOf(authenticator.authenticate(undefined));
    expect(missing).toMatchObject({ status: 401, outcome: 'unauthorized' });
    const basic = await failureOf(authenticator.authenticate('Basic abc'));
    expect(basic.status).toBe(401);
    expect(signIn.signIn).not.toHaveBeenCalled();
  });

  it('refuses a malformed personal access token with 401 and never calls Authorize', async () => {
    const error = await failureOf(authenticator.authenticate('Bearer short'));
    expect(error.status).toBe(401);
    expect(signIn.signIn).not.toHaveBeenCalled();
    expect(oauth.findAccessToken).not.toHaveBeenCalled();
    expect(metrics.render()).toContain(
      'kolibri_mcp_auth_total{result="malformed"} 1',
    );
  });

  it.each([
    ['a pmp_pat_ value with 42 characters', 'pmp_pat_' + 'a'.repeat(42)],
    ['a pmp_pat_ value with 44 characters', 'pmp_pat_' + 'a'.repeat(44)],
    [
      'a pmp_pat_ value with a non-base64url character',
      'pmp_pat_' + 'a'.repeat(42) + '!',
    ],
    [
      'a pmp_pat_ value with a padding character',
      'pmp_pat_' + 'a'.repeat(42) + '=',
    ],
    ['a value with the pat_ prefix', 'pat_' + 'a'.repeat(40)],
    ['a value with no recognised shape', 'opaque-' + 'b'.repeat(40)],
  ])('refuses %s with 401 and zero Authorize calls', async (_label, token) => {
    const error = await failureOf(
      authenticator.authenticate(`Bearer ${token}`),
    );
    expect(error).toMatchObject({ status: 401, outcome: 'unauthorized' });
    expect(signIn.signIn).not.toHaveBeenCalled();
  });

  it('sends a JWT bearer to Authorize', async () => {
    const user = { userReferenceId: 'user-3', cognitoSub: 'pompeii:carol' };
    signIn.signIn.mockResolvedValue({ decision: 'allow', user, scopes: [] });
    await expect(
      authenticator.authenticate(`Bearer ${JWT}`),
    ).resolves.toMatchObject({ kind: 'pat', user });
    expect(signIn.signIn).toHaveBeenCalledWith(JWT);
  });

  it('accepts a token issued by the OAuth proxy without calling Authorize', async () => {
    const user = { userReferenceId: 'user-1', cognitoSub: 'pompeii:alice' };
    oauth.findAccessToken.mockReturnValue({
      user,
      scopes: ['kolibri:libraries:read'],
    });
    await expect(
      authenticator.authenticate(`Bearer ${TOKEN}`),
    ).resolves.toEqual({
      kind: 'oauth',
      user,
      scopes: ['kolibri:libraries:read'],
    });
    expect(signIn.signIn).not.toHaveBeenCalled();
    expect(metrics.render()).toContain(
      'kolibri_mcp_auth_total{result="oauth_token"} 1',
    );
  });

  it('returns a PAT caller when Authorize allows the token', async () => {
    const user = { userReferenceId: 'user-2', cognitoSub: 'pompeii:bob' };
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user,
      scopes: ['kolibri:libraries:read'],
    });
    await expect(
      authenticator.authenticate(`bearer ${TOKEN}`),
    ).resolves.toEqual({
      kind: 'pat',
      user,
      scopes: ['kolibri:libraries:read'],
    });
    expect(signIn.signIn).toHaveBeenCalledWith(TOKEN);
  });

  it('refuses a denied token with 403', async () => {
    signIn.signIn.mockResolvedValue({ decision: 'deny' });
    const error = await failureOf(
      authenticator.authenticate(`Bearer ${TOKEN}`),
    );
    expect(error).toMatchObject({ status: 403, outcome: 'forbidden' });
  });

  it('answers an undecidable Authorize with 503 and Retry-After 5', async () => {
    signIn.signIn.mockResolvedValue({ decision: 'undecidable' });
    const error = await failureOf(
      authenticator.authenticate(`Bearer ${TOKEN}`),
    );
    expect(error).toMatchObject({
      status: 503,
      outcome: 'unavailable',
      retryAfterSeconds: 5,
    });
  });

  it('limits Authorize calls per token and returns 429 with a delay', async () => {
    signIn.signIn.mockResolvedValue({ decision: 'undecidable' });
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await failureOf(authenticator.authenticate(`Bearer ${TOKEN}`));
    }
    const limited = await failureOf(
      authenticator.authenticate(`Bearer ${TOKEN}`),
    );
    expect(limited).toMatchObject({ status: 429, outcome: 'rate_limited' });
    expect(limited.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(signIn.signIn).toHaveBeenCalledTimes(60);
  });

  it('returns 429 with Retry-After after repeated denied sign-ins from one client, without calling Authorize', async () => {
    signIn.signIn.mockResolvedValue({ decision: 'deny' });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const denied = await failureOf(
        authenticator.authenticate(
          `Bearer ${'pmp_pat_' + String(attempt).padStart(43, 'a')}`,
          '198.51.100.4',
        ),
      );
      expect(denied.status).toBe(403);
    }
    now += 20_000;
    const limited = await failureOf(
      authenticator.authenticate(`Bearer ${TOKEN}`, '198.51.100.4'),
    );
    expect(limited).toMatchObject({ status: 429, outcome: 'rate_limited' });
    expect(limited.retryAfterSeconds).toBe(40);
    expect(signIn.signIn).toHaveBeenCalledTimes(10);
  });

  it('counts malformed credentials as failed sign-ins for the same client', async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const refused = await failureOf(
        authenticator.authenticate(`Bearer nope${attempt}`, '198.51.100.9'),
      );
      expect(refused.status).toBe(401);
    }
    const limited = await failureOf(
      authenticator.authenticate(`Bearer ${TOKEN}`, '198.51.100.9'),
    );
    expect(limited).toMatchObject({ status: 429, outcome: 'rate_limited' });
    expect(signIn.signIn).not.toHaveBeenCalled();
    expect(metrics.render()).toContain(
      'kolibri_mcp_auth_total{result="rate_limited"} 1',
    );
  });

  it('keeps failed sign-in limits independent between clients', async () => {
    signIn.signIn.mockResolvedValue({ decision: 'deny' });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await failureOf(
        authenticator.authenticate(`Bearer ${TOKEN}`, '192.0.2.1'),
      );
    }
    await expect(
      failureOf(authenticator.authenticate(`Bearer ${TOKEN}`, '192.0.2.2')),
    ).resolves.toMatchObject({ status: 403 });
  });

  it('still accepts an OAuth token from a client that is blocked for failed sign-ins', async () => {
    const user = { userReferenceId: 'user-1', cognitoSub: 'pompeii:alice' };
    signIn.signIn.mockResolvedValue({ decision: 'deny' });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await failureOf(
        authenticator.authenticate(`Bearer ${TOKEN}`, '192.0.2.5'),
      );
    }
    oauth.findAccessToken.mockReturnValue({ user, scopes: [] });
    await expect(
      authenticator.authenticate(`Bearer ${TOKEN}`, '192.0.2.5'),
    ).resolves.toMatchObject({ kind: 'oauth' });
  });

  it('sends a JWT longer than 512 characters to Authorize', async () => {
    const longJwt = ['h'.repeat(300), 'p'.repeat(300), 's'.repeat(200)].join(
      '.',
    );
    expect(longJwt.length).toBeGreaterThan(512);
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: { id: 'u' },
      scopes: [],
    });
    await authenticator.authenticate(`Bearer ${longJwt}`, '192.0.2.8');
    expect(signIn.signIn).toHaveBeenCalledWith(longJwt);
  });

  it('holds a parallel burst of distinct tokens from one client to the limit', async () => {
    let release: (value: unknown) => void = () => undefined;
    signIn.signIn.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const burst = Array.from({ length: 15 }, (_, n) =>
      authenticator
        .authenticate(
          `Bearer ${'pmp_pat_' + String(n).padStart(43, 'b')}`,
          '192.0.2.50',
        )
        .catch((error: McpHttpError) => error),
    );
    await Promise.resolve();
    expect(signIn.signIn).toHaveBeenCalledTimes(10);
    release({ decision: 'deny' });
    const results = await Promise.all(burst);
    expect(
      results.filter((r) => (r as McpHttpError).status === 429),
    ).toHaveLength(5);
  });

  it('uses an injected failed sign-in guard', async () => {
    const guard = new FailedSignInGuard();
    const reserve = jest.spyOn(guard, 'reserve');
    const injected = new McpAuthenticator(
      signIn as unknown as PompeiiSignInService,
      oauth as unknown as OAuthProxyService,
      metrics,
      guard,
    );
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      userReferenceId: 'u',
      cognitoSub: 's',
    });
    await injected.authenticate(`Bearer ${TOKEN}`, 'c1').catch(() => undefined);
    expect(reserve).toHaveBeenCalled();
  });
});
