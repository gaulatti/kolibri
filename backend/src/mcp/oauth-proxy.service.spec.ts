import { createHash } from 'node:crypto';
import { FailedSignInGuard } from './failed-sign-in-guard';
import { OAuthProxyService } from './oauth-proxy.service';
import type { McpConfiguration } from './mcp.config';
import type { PompeiiSignInService } from './pompeii-sign-in.service';
import { AUTHORIZATION_CODE_TTL_MS, TRANSACTION_TTL_MS } from './mcp.constants';

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const USER = { userReferenceId: 'user-1', cognitoSub: 'pompeii:alice' };
const PAT = 'pmp_pat_' + 'a'.repeat(43);

function captured(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

async function capturedAsync(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

describe('OAuthProxyService', () => {
  let signIn: { signIn: jest.Mock };
  let service: OAuthProxyService;
  let now: number;

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    signIn = { signIn: jest.fn() };
    const configuration: McpConfiguration = {
      publicUrl: 'https://api.example.test',
      redirectHosts: ['claude.ai', 'localhost'],
      consentSecret: Buffer.from('test-secret'),
    };
    service = new OAuthProxyService(
      configuration,
      signIn as unknown as PompeiiSignInService,
      new FailedSignInGuard(),
    );
  });

  afterEach(() => jest.restoreAllMocks());

  function registerClient(): string {
    return String(service.register({ redirect_uris: [REDIRECT] }).client_id);
  }

  function authorizeQuery(
    clientId: string,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      state: 'state-1',
      ...overrides,
    };
  }

  async function issueCode(clientId: string): Promise<string> {
    const started = service.beginAuthorization(authorizeQuery(clientId));
    const location = await service.consent({
      transactionId: started.transactionId,
      csrf: started.csrf,
      binding: started.bindingId,
      pat: PAT,
    });
    return new URL(location).searchParams.get('code') as string;
  }

  function exchange(clientId: string, code: string) {
    return service.exchangeCode({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      client_id: clientId,
      redirect_uri: REDIRECT,
    });
  }

  it('publishes discovery metadata rooted at the public URL', () => {
    expect(service.protectedResourceMetadata()).toMatchObject({
      resource: 'https://api.example.test/mcp',
    });
    expect(service.authorizationServerMetadata()).toMatchObject({
      issuer: 'https://api.example.test',
      token_endpoint: 'https://api.example.test/oauth/token',
      code_challenge_methods_supported: ['S256'],
    });
  });

  it('registers a client whose redirect host is on the allowlist', () => {
    const body = service.register({ redirect_uris: [REDIRECT] });
    expect(body).toMatchObject({
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
    });
    expect(typeof body.client_id).toBe('string');
  });

  it('refuses registration for an unlisted host with 400', () => {
    expect(
      captured(() =>
        service.register({ redirect_uris: ['https://evil.test/cb'] }),
      ),
    ).toMatchObject({ status: 400, errorCode: 'invalid_redirect_uri' });
  });

  it('allows plain http only to loopback hosts and requires https for other allowlisted hosts', () => {
    expect(
      service.register({ redirect_uris: ['http://localhost:8080/cb'] }),
    ).toMatchObject({ redirect_uris: ['http://localhost:8080/cb'] });
    expect(
      captured(() =>
        service.register({ redirect_uris: ['http://claude.ai/cb'] }),
      ),
    ).toMatchObject({
      status: 400,
      errorCode: 'invalid_redirect_uri',
      message: 'redirect_uri must use https for non-loopback hosts',
    });
    expect(
      service.register({ redirect_uris: ['https://claude.ai/cb'] }),
    ).toMatchObject({ redirect_uris: ['https://claude.ai/cb'] });
  });

  it('treats a non-object registration body as having no redirect URIs', () => {
    expect(captured(() => service.register(null))).toMatchObject({
      errorCode: 'invalid_client_metadata',
    });
  });

  it('refuses registration with no redirect URIs, a non-URL, a non-http scheme or an oversized entry', () => {
    expect(captured(() => service.register({}))).toMatchObject({
      errorCode: 'invalid_client_metadata',
    });
    expect(
      captured(() => service.register({ redirect_uris: ['not a url'] })),
    ).toMatchObject({ errorCode: 'invalid_redirect_uri' });
    expect(
      captured(() =>
        service.register({ redirect_uris: ['ftp://claude.ai/cb'] }),
      ),
    ).toMatchObject({ errorCode: 'invalid_redirect_uri' });
    expect(
      captured(() => service.register({ redirect_uris: [''] })),
    ).toMatchObject({ errorCode: 'invalid_client_metadata' });
    expect(
      captured(() =>
        service.register({
          redirect_uris: [REDIRECT, `https://claude.ai/${'a'.repeat(2100)}`],
        }),
      ),
    ).toMatchObject({ errorCode: 'invalid_client_metadata' });
  });

  it('refuses an authorization for an unknown client or an unregistered redirect', () => {
    const clientId = registerClient();
    expect(
      captured(() => service.beginAuthorization(authorizeQuery('nope'))),
    ).toMatchObject({ errorCode: 'invalid_client' });
    expect(
      captured(() =>
        service.beginAuthorization(
          authorizeQuery(clientId, { redirect_uri: 'https://claude.ai/other' }),
        ),
      ),
    ).toMatchObject({ errorCode: 'invalid_request' });
  });

  it('requires response_type=code and S256 PKCE on authorization', () => {
    const clientId = registerClient();
    expect(
      captured(() =>
        service.beginAuthorization(
          authorizeQuery(clientId, { response_type: 'token' }),
        ),
      ),
    ).toMatchObject({ errorCode: 'unsupported_response_type' });
    expect(
      captured(() =>
        service.beginAuthorization(
          authorizeQuery(clientId, { code_challenge_method: 'plain' }),
        ),
      ),
    ).toMatchObject({ errorCode: 'invalid_request' });
    expect(
      captured(() =>
        service.beginAuthorization(
          authorizeQuery(clientId, { code_challenge: '' }),
        ),
      ),
    ).toMatchObject({ errorCode: 'invalid_request' });
  });

  it('starts a bound transaction and returns the consent material', () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(
      authorizeQuery(clientId, { state: undefined }),
    );
    expect(started.transactionId).toEqual(expect.any(String));
    expect(started.bindingId).toEqual(expect.any(String));
    expect(started.csrf).toEqual(expect.any(String));
  });

  it('completes consent with a valid binding and form, issuing a code with the state', async () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(authorizeQuery(clientId));
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: ['kolibri:libraries:read'],
    });
    const location = new URL(
      await service.consent({
        transactionId: started.transactionId,
        csrf: started.csrf,
        binding: started.bindingId,
        pat: PAT,
      }),
    );
    expect(location.origin + location.pathname).toBe(REDIRECT);
    expect(location.searchParams.get('state')).toBe('state-1');
    expect(location.searchParams.get('code')).toEqual(expect.any(String));
  });

  it('omits state from the redirect when none was supplied', async () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(
      authorizeQuery(clientId, { state: undefined }),
    );
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: [],
    });
    const location = new URL(
      await service.consent({
        transactionId: started.transactionId,
        csrf: started.csrf,
        binding: started.bindingId,
        pat: PAT,
      }),
    );
    expect(location.searchParams.has('state')).toBe(false);
  });

  it('refuses an unbound callback with 400 and never calls Authorize', async () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(authorizeQuery(clientId));
    expect(
      await capturedAsync(
        service.consent({
          transactionId: started.transactionId,
          csrf: started.csrf,
          binding: undefined,
          pat: PAT,
        }),
      ),
    ).toMatchObject({ status: 400 });
    expect(
      await capturedAsync(
        service.consent({
          transactionId: started.transactionId,
          csrf: started.csrf,
          binding: 'another-binding',
          pat: PAT,
        }),
      ),
    ).toMatchObject({ status: 400 });
    expect(signIn.signIn).not.toHaveBeenCalled();
  });

  it('refuses a forged consent form with 400', async () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(authorizeQuery(clientId));
    expect(
      await capturedAsync(
        service.consent({
          transactionId: started.transactionId,
          csrf: 'forged-value-of-some-length',
          binding: started.bindingId,
          pat: PAT,
        }),
      ),
    ).toMatchObject({ status: 400, errorCode: 'invalid_request' });
    expect(signIn.signIn).not.toHaveBeenCalled();
  });

  it('refuses a replayed consent because the transaction is single-use', async () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(authorizeQuery(clientId));
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: [],
    });
    const input = {
      transactionId: started.transactionId,
      csrf: started.csrf,
      binding: started.bindingId,
      pat: PAT,
    };
    await service.consent(input);
    expect(await capturedAsync(service.consent(input))).toMatchObject({
      status: 400,
      message: 'The sign-in request has expired',
    });
  });

  it('refuses a consent started longer ago than the transaction lifetime', async () => {
    const clientId = registerClient();
    const started = service.beginAuthorization(authorizeQuery(clientId));
    now += TRANSACTION_TTL_MS;
    expect(
      await capturedAsync(
        service.consent({
          transactionId: started.transactionId,
          csrf: started.csrf,
          binding: started.bindingId,
          pat: PAT,
        }),
      ),
    ).toMatchObject({ status: 400 });
    expect(signIn.signIn).not.toHaveBeenCalled();
  });

  it('turns a denied sign-in into 403 and an undecidable one into 503 with Retry-After', async () => {
    const clientId = registerClient();
    const first = service.beginAuthorization(authorizeQuery(clientId));
    signIn.signIn.mockResolvedValueOnce({ decision: 'deny' });
    expect(
      await capturedAsync(
        service.consent({
          transactionId: first.transactionId,
          csrf: first.csrf,
          binding: first.bindingId,
          pat: PAT,
        }),
      ),
    ).toMatchObject({ status: 403 });

    const second = service.beginAuthorization(authorizeQuery(clientId));
    signIn.signIn.mockResolvedValueOnce({ decision: 'undecidable' });
    expect(
      await capturedAsync(
        service.consent({
          transactionId: second.transactionId,
          csrf: second.csrf,
          binding: second.bindingId,
          pat: PAT,
        }),
      ),
    ).toMatchObject({ status: 503, retryAfterSeconds: 5 });
  });

  it('exchanges a code once for a bearer token and refuses the replay', async () => {
    const clientId = registerClient();
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: ['kolibri:libraries:read', 'kolibri:generations:write'],
    });
    const code = await issueCode(clientId);
    const token = exchange(clientId, code);
    expect(token).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'kolibri:libraries:read kolibri:generations:write',
    });
    expect(service.findAccessToken(token.access_token)).toEqual({
      user: USER,
      scopes: ['kolibri:libraries:read', 'kolibri:generations:write'],
    });
    expect(service.findAccessToken('unknown-token-value-here')).toBeUndefined();
    expect(captured(() => exchange(clientId, code))).toMatchObject({
      errorCode: 'invalid_grant',
    });
  });

  it('refuses an expired authorization code', async () => {
    const clientId = registerClient();
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: [],
    });
    const code = await issueCode(clientId);
    now += AUTHORIZATION_CODE_TTL_MS;
    expect(captured(() => exchange(clientId, code))).toMatchObject({
      errorCode: 'invalid_grant',
    });
  });

  it('refuses a code presented with the wrong client, redirect or verifier, and an unsupported grant', async () => {
    const clientId = registerClient();
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: [],
    });
    expect(
      captured(() => service.exchangeCode({ grant_type: 'password' })),
    ).toMatchObject({ errorCode: 'unsupported_grant_type' });

    const wrongClient = await issueCode(clientId);
    expect(
      captured(() =>
        service.exchangeCode({
          grant_type: 'authorization_code',
          code: wrongClient,
          code_verifier: VERIFIER,
          client_id: 'someone-else',
          redirect_uri: REDIRECT,
        }),
      ),
    ).toMatchObject({ errorCode: 'invalid_grant' });

    const wrongRedirect = await issueCode(clientId);
    expect(
      captured(() =>
        service.exchangeCode({
          grant_type: 'authorization_code',
          code: wrongRedirect,
          code_verifier: VERIFIER,
          client_id: clientId,
          redirect_uri: 'https://claude.ai/other',
        }),
      ),
    ).toMatchObject({ errorCode: 'invalid_grant' });

    const wrongVerifier = await issueCode(clientId);
    expect(
      captured(() =>
        service.exchangeCode({
          grant_type: 'authorization_code',
          code: wrongVerifier,
          code_verifier: 'w'.repeat(43),
          client_id: clientId,
          redirect_uri: REDIRECT,
        }),
      ),
    ).toMatchObject({ errorCode: 'invalid_grant' });

    const malformedVerifier = await issueCode(clientId);
    expect(
      captured(() =>
        service.exchangeCode({
          grant_type: 'authorization_code',
          code: malformedVerifier,
          code_verifier: 'short',
          client_id: clientId,
          redirect_uri: REDIRECT,
        }),
      ),
    ).toMatchObject({ errorCode: 'invalid_grant' });
  });

  it('refuses new registrations once the client store is full', () => {
    for (let index = 0; index < 1000; index += 1) registerClient();
    expect(
      captured(() => service.register({ redirect_uris: [REDIRECT] })),
    ).toMatchObject({ status: 503, retryAfterSeconds: 5 });
  });

  it('refuses new transactions once the transaction store is full', () => {
    const clientId = registerClient();
    for (let index = 0; index < 1000; index += 1) {
      service.beginAuthorization(authorizeQuery(clientId));
    }
    expect(
      captured(() => service.beginAuthorization(authorizeQuery(clientId))),
    ).toMatchObject({ status: 503 });
  });

  it('refuses a consent when the authorization-code store is full', async () => {
    const clientId = registerClient();
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: [],
    });
    for (let index = 0; index < 1000; index += 1) await issueCode(clientId);
    expect(await capturedAsync(issueCode(clientId))).toMatchObject({
      status: 503,
    });
  });

  it('refuses a token exchange once the access-token store is full', async () => {
    const clientId = registerClient();
    signIn.signIn.mockResolvedValue({
      decision: 'allow',
      user: USER,
      scopes: [],
    });
    const codes: string[] = [];
    for (let index = 0; index < 1000; index += 1) {
      codes.push(await issueCode(clientId));
    }
    for (const code of codes) exchange(clientId, code);
    const extra = await issueCode(clientId);
    expect(captured(() => exchange(clientId, extra))).toMatchObject({
      status: 503,
    });
  });

  it('refuses a malformed pat at consent with 401 and no Authorize call, then 429 for the client', async () => {
    const clientId = registerClient();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const started = service.beginAuthorization(authorizeQuery(clientId));
      expect(
        await capturedAsync(
          service.consent({
            transactionId: started.transactionId,
            csrf: started.csrf,
            binding: started.bindingId,
            pat: 'pmp_pat_short',
            client: '192.0.2.77',
          }),
        ),
      ).toMatchObject({ status: 401 });
    }
    const started = service.beginAuthorization(authorizeQuery(clientId));
    const limited = await capturedAsync(
      service.consent({
        transactionId: started.transactionId,
        csrf: started.csrf,
        binding: started.bindingId,
        pat: PAT,
        client: '192.0.2.77',
      }),
    );
    expect(limited).toMatchObject({ status: 429, outcome: 'rate_limited' });
    expect(signIn.signIn).not.toHaveBeenCalled();
  });

  it('counts denied consent sign-ins toward the client limit', async () => {
    const clientId = registerClient();
    signIn.signIn.mockResolvedValue({ decision: 'deny' });
    const statuses: unknown[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const started = service.beginAuthorization(authorizeQuery(clientId));
      const error = (await capturedAsync(
        service.consent({
          transactionId: started.transactionId,
          csrf: started.csrf,
          binding: started.bindingId,
          pat: PAT,
          client: '192.0.2.78',
        }),
      )) as { status: number };
      statuses.push(error.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(403));
    expect(statuses[10]).toBe(429);
    expect(signIn.signIn).toHaveBeenCalledTimes(10);
  });

  it('accepts an injected failed sign-in guard', () => {
    const injected = new OAuthProxyService(
      {
        publicUrl: 'https://api.example.test',
        redirectHosts: ['claude.ai'],
        consentSecret: Buffer.from('test-secret'),
      },
      signIn as unknown as PompeiiSignInService,
      new FailedSignInGuard(),
    );
    expect(injected).toBeInstanceOf(OAuthProxyService);
  });
});
