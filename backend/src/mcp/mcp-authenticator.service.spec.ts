import { McpAuthenticator } from './mcp-authenticator.service';
import { McpHttpError } from './mcp-errors';
import { McpMetrics } from './mcp-metrics';
import type { OAuthProxyService } from './oauth-proxy.service';
import type { PompeiiSignInService } from './pompeii-sign-in.service';

const TOKEN = 'pat_' + 'a'.repeat(40);

describe('McpAuthenticator', () => {
  let signIn: { signIn: jest.Mock };
  let oauth: { findAccessToken: jest.Mock };
  let metrics: McpMetrics;
  let authenticator: McpAuthenticator;

  beforeEach(() => {
    signIn = { signIn: jest.fn() };
    oauth = { findAccessToken: jest.fn().mockReturnValue(undefined) };
    metrics = new McpMetrics();
    authenticator = new McpAuthenticator(
      signIn as unknown as PompeiiSignInService,
      oauth as unknown as OAuthProxyService,
      metrics,
    );
  });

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
      'mcp_auth_decisions_total{decision="malformed"} 1',
    );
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
});
