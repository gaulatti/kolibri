import type { Request, Response } from 'express';
import { McpHttpError } from './mcp-errors';
import { McpMetrics } from './mcp-metrics';
import { OAuthController } from './oauth.controller';
import type { OAuthProxyService } from './oauth-proxy.service';
import type { McpConfiguration } from './mcp.config';

function fakeResponse() {
  const response = {
    set: jest.fn(),
    status: jest.fn(),
    json: jest.fn(),
    cookie: jest.fn(),
    clearCookie: jest.fn(),
    redirect: jest.fn(),
    type: jest.fn(),
    send: jest.fn(),
  };
  for (const method of ['set', 'status', 'type'] as const) {
    response[method].mockReturnValue(response);
  }
  return response;
}

describe('OAuthController', () => {
  const configuration: McpConfiguration = {
    publicUrl: 'https://api.example.test',
    redirectHosts: [],
    consentSecret: Buffer.from('s'),
  };
  let oauth: Record<string, jest.Mock>;
  let metrics: McpMetrics;
  let controller: OAuthController;

  beforeEach(() => {
    oauth = {
      protectedResourceMetadata: jest.fn().mockReturnValue({ resource: 'r' }),
      authorizationServerMetadata: jest.fn().mockReturnValue({ issuer: 'i' }),
      register: jest.fn(),
      beginAuthorization: jest.fn(),
      consent: jest.fn(),
      exchangeCode: jest.fn(),
    };
    metrics = new McpMetrics();
    controller = new OAuthController(
      configuration,
      oauth as unknown as OAuthProxyService,
      metrics,
    );
  });

  it('publishes both discovery documents as JSON', () => {
    const first = fakeResponse();
    controller.protectedResource(first as unknown as Response);
    expect(first.json).toHaveBeenCalledWith({ resource: 'r' });
    const second = fakeResponse();
    controller.authorizationServer(second as unknown as Response);
    expect(second.json).toHaveBeenCalledWith({ issuer: 'i' });
  });

  it('registers a client with 201 and reports refusals as JSON errors', () => {
    oauth.register.mockReturnValue({ client_id: 'c' });
    const ok = fakeResponse();
    controller.register({ redirect_uris: ['x'] }, ok as unknown as Response);
    expect(ok.status).toHaveBeenCalledWith(201);
    oauth.register.mockImplementation(() => {
      throw new McpHttpError(
        400,
        'bad_request',
        'invalid_redirect_uri',
        'nope',
      );
    });
    const refused = fakeResponse();
    controller.register({}, refused as unknown as Response);
    expect(refused.status).toHaveBeenCalledWith(400);
    expect(refused.json).toHaveBeenCalledWith({
      error: 'invalid_redirect_uri',
      error_description: 'nope',
    });
  });

  it('starts sign-in with a binding cookie and the consent page', () => {
    oauth.beginAuthorization.mockReturnValue({
      transactionId: 'tx-1',
      bindingId: 'bind-1',
      csrf: 'csrf-1',
    });
    const response = fakeResponse();
    controller.authorize({ client_id: 'c' }, response as unknown as Response);
    expect(response.cookie).toHaveBeenCalledWith(
      'kolibri_mcp_binding',
      'bind-1',
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/oauth',
      }),
    );
    expect(response.type).toHaveBeenCalledWith('text/html');
    expect(response.send).toHaveBeenCalledWith(
      expect.stringContaining('value="tx-1"'),
    );
  });

  it('answers a failed authorization start with a JSON error and no cookie', () => {
    oauth.beginAuthorization.mockImplementation(() => {
      throw new McpHttpError(
        400,
        'bad_request',
        'invalid_client',
        'Unknown client_id',
      );
    });
    const response = fakeResponse();
    controller.authorize({}, response as unknown as Response);
    expect(response.cookie).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(400);
  });

  it('passes the binding cookie to consent and redirects to the client on success', async () => {
    oauth.consent.mockResolvedValue('https://claude.ai/cb?code=abc');
    const request = {
      headers: {
        cookie: 'kolibri_mcp_binding=bind-1',
        'x-real-ip': '10.0.0.9',
      },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;
    const response = fakeResponse();
    await controller.callback(
      request,
      { transaction_id: 'tx-1', csrf: 'csrf-1', pat: 'pat_x' },
      response as unknown as Response,
    );
    expect(oauth.consent).toHaveBeenCalledWith({
      transactionId: 'tx-1',
      csrf: 'csrf-1',
      binding: 'bind-1',
      pat: 'pat_x',
      client: '10.0.0.9',
    });
    expect(response.clearCookie).toHaveBeenCalledWith('kolibri_mcp_binding', {
      path: '/oauth',
    });
    expect(response.redirect).toHaveBeenCalledWith(
      303,
      'https://claude.ai/cb?code=abc',
    );
  });

  it('treats absent form fields as empty and reports the refusal', async () => {
    oauth.consent.mockRejectedValue(
      new McpHttpError(
        400,
        'bad_request',
        'invalid_request',
        'The sign-in is not bound',
      ),
    );
    const response = fakeResponse();
    await controller.callback(
      { headers: {} } as unknown as Request,
      null,
      response as unknown as Response,
    );
    expect(oauth.consent).toHaveBeenCalledWith({
      transactionId: '',
      csrf: '',
      binding: undefined,
      pat: '',
      client: 'anonymous',
    });
    expect(response.redirect).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(400);
  });

  it('exchanges a code at the token endpoint without caching', () => {
    oauth.exchangeCode.mockReturnValue({ access_token: 't' });
    const response = fakeResponse();
    controller.token(
      { grant_type: 'authorization_code' },
      response as unknown as Response,
    );
    expect(response.set).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(response.json).toHaveBeenCalledWith({ access_token: 't' });
  });

  it('answers a refused token exchange with a JSON error', () => {
    oauth.exchangeCode.mockImplementation(() => {
      throw new McpHttpError(
        400,
        'bad_request',
        'invalid_grant',
        'The authorization code is invalid',
      );
    });
    const response = fakeResponse();
    controller.token({}, response as unknown as Response);
    expect(response.json).toHaveBeenCalledWith({
      error: 'invalid_grant',
      error_description: 'The authorization code is invalid',
    });
  });

  it('rethrows unexpected failures from the token endpoint', () => {
    oauth.exchangeCode.mockImplementation(() => {
      throw new Error('unexpected');
    });
    expect(() =>
      controller.token({}, fakeResponse() as unknown as Response),
    ).toThrow('unexpected');
    expect(metrics.render()).toContain(
      'kolibri_mcp_requests_total{outcome="ok"} 0',
    );
    expect(metrics.render()).toContain(
      'kolibri_mcp_oauth_total{step="token",result="other"} 1',
    );
  });

  it('records one oauth step metric per register, authorize, callback and token call', async () => {
    oauth.register.mockReturnValue({ client_id: 'c' });
    controller.register({}, fakeResponse() as unknown as Response);
    oauth.beginAuthorization.mockReturnValue({
      transactionId: 'tx',
      bindingId: 'bind',
      csrf: 'csrf',
    });
    controller.authorize({}, fakeResponse() as unknown as Response);
    oauth.consent.mockResolvedValue('https://claude.ai/cb?code=abc');
    await controller.callback(
      { headers: { cookie: 'kolibri_mcp_binding=bind' } } as unknown as Request,
      { transaction_id: 'tx', csrf: 'csrf', pat: 'p' },
      fakeResponse() as unknown as Response,
    );
    oauth.exchangeCode.mockReturnValue({ access_token: 't' });
    controller.token({}, fakeResponse() as unknown as Response);
    const output = metrics.render();
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="register",result="ok"} 1',
    );
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="authorize",result="ok"} 1',
    );
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="callback",result="ok"} 1',
    );
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="token",result="ok"} 1',
    );
  });

  it('labels a refused OAuth step with its HTTP outcome', async () => {
    oauth.consent.mockRejectedValue(
      new McpHttpError(503, 'unavailable', 'unavailable', 'later'),
    );
    await controller.callback(
      { headers: {} } as unknown as Request,
      {},
      fakeResponse() as unknown as Response,
    );
    oauth.beginAuthorization.mockImplementation(() => {
      throw new McpHttpError(400, 'bad_request', 'invalid_client', 'no');
    });
    controller.authorize({}, fakeResponse() as unknown as Response);
    const output = metrics.render();
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="callback",result="unavailable"} 1',
    );
    expect(output).toContain(
      'kolibri_mcp_oauth_total{step="authorize",result="bad_request"} 1',
    );
  });
});
