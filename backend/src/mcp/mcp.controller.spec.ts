import type { Request, Response } from 'express';
import { McpController } from './mcp.controller';
import { McpHttpError } from './mcp-errors';
import { McpMetrics } from './mcp-metrics';
import type { McpAuthenticator } from './mcp-authenticator.service';
import type { McpProtocolService } from './mcp-protocol.service';
import type { McpConfiguration } from './mcp.config';

function fakeResponse() {
  const response = {
    set: jest.fn(),
    status: jest.fn(),
    json: jest.fn(),
    end: jest.fn(),
    type: jest.fn(),
    send: jest.fn(),
  };
  for (const method of ['set', 'status', 'type'] as const) {
    response[method].mockReturnValue(response);
  }
  return response;
}

function requestWith(headers: Record<string, string>): Request {
  return { headers } as unknown as Request;
}

describe('McpController', () => {
  const configuration: McpConfiguration = {
    publicUrl: 'https://api.example.test',
    redirectHosts: [],
    consentSecret: Buffer.from('s'),
  };
  let authenticator: { authenticate: jest.Mock };
  let protocol: { handle: jest.Mock };
  let metrics: McpMetrics;
  let controller: McpController;

  beforeEach(() => {
    authenticator = { authenticate: jest.fn() };
    protocol = { handle: jest.fn() };
    metrics = new McpMetrics();
    controller = new McpController(
      configuration,
      authenticator as unknown as McpAuthenticator,
      protocol as unknown as McpProtocolService,
      metrics,
    );
  });

  it('answers an authenticated message with 200 and its JSON-RPC reply', async () => {
    const caller = {
      kind: 'pat',
      user: { userReferenceId: 'u', cognitoSub: 'c' },
      scopes: [],
    };
    authenticator.authenticate.mockResolvedValue(caller);
    protocol.handle.mockResolvedValue({ jsonrpc: '2.0', id: 1, result: {} });
    const response = fakeResponse();
    await controller.post(
      requestWith({ authorization: 'Bearer token-value-12345678901234' }),
      response as unknown as Response,
      { jsonrpc: '2.0', id: 1, method: 'ping' },
    );
    expect(authenticator.authenticate).toHaveBeenCalledWith(
      'Bearer token-value-12345678901234',
      'anonymous',
    );
    expect(protocol.handle).toHaveBeenCalledWith(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      caller,
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      jsonrpc: '2.0',
      id: 1,
      result: {},
    });
    expect(metrics.render()).toContain(
      'kolibri_mcp_requests_total{outcome="ok"} 1',
    );
  });

  it('keys failed sign-in limits by the caller address', async () => {
    authenticator.authenticate.mockResolvedValue({ kind: 'pat' });
    protocol.handle.mockResolvedValue(undefined);
    const request = {
      headers: { authorization: 'Bearer token-value-12345678901234' },
      ip: '203.0.113.7',
    } as unknown as Request;
    await controller.post(request, fakeResponse() as unknown as Response, {});
    expect(authenticator.authenticate).toHaveBeenCalledWith(
      'Bearer token-value-12345678901234',
      '203.0.113.7',
    );
  });

  it('answers a notification with 202 and no body', async () => {
    authenticator.authenticate.mockResolvedValue({ kind: 'pat' });
    protocol.handle.mockResolvedValue(undefined);
    const response = fakeResponse();
    await controller.post(requestWith({}), response as unknown as Response, {});
    expect(response.status).toHaveBeenCalledWith(202);
    expect(response.end).toHaveBeenCalled();
  });

  it('sends an authentication refusal as a JSON error with the challenge header', async () => {
    authenticator.authenticate.mockRejectedValue(
      new McpHttpError(
        401,
        'unauthorized',
        'unauthorized',
        'Authentication required',
      ),
    );
    const response = fakeResponse();
    await controller.post(requestWith({}), response as unknown as Response, {});
    expect(response.set).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer resource_metadata="https://api.example.test/.well-known/oauth-protected-resource"',
    );
    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith({
      error: 'unauthorized',
      error_description: 'Authentication required',
    });
  });

  it('propagates unexpected failures rather than hiding them', async () => {
    authenticator.authenticate.mockRejectedValue(new Error('unexpected'));
    await expect(
      controller.post(
        requestWith({}),
        fakeResponse() as unknown as Response,
        {},
      ),
    ).rejects.toThrow('unexpected');
  });

  it('serves the connect page to a browser GET', () => {
    const response = fakeResponse();
    controller.get(
      requestWith({ accept: 'text/html,application/xhtml+xml' }),
      response as unknown as Response,
    );
    expect(response.type).toHaveBeenCalledWith('text/html');
    expect(response.send).toHaveBeenCalledWith(
      expect.stringContaining('https://api.example.test/mcp'),
    );
  });

  it('refuses a GET that does not accept HTML with 405 and Allow POST', () => {
    const response = fakeResponse();
    controller.get(
      requestWith({ accept: 'text/event-stream' }),
      response as unknown as Response,
    );
    expect(response.set).toHaveBeenCalledWith('Allow', 'POST');
    expect(response.status).toHaveBeenCalledWith(405);
    expect(metrics.render()).toContain(
      'kolibri_mcp_requests_total{outcome="method_not_allowed"} 1',
    );
  });

  it('refuses a GET with no Accept header with 405', () => {
    const response = fakeResponse();
    controller.get(requestWith({}), response as unknown as Response);
    expect(response.status).toHaveBeenCalledWith(405);
  });

  it('refuses DELETE with 405', () => {
    const response = fakeResponse();
    controller.remove(response as unknown as Response);
    expect(response.status).toHaveBeenCalledWith(405);
    expect(response.set).toHaveBeenCalledWith('Allow', 'POST');
  });
});
