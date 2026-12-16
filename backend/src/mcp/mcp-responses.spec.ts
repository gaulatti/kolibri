import type { Response } from 'express';
import { McpHttpError } from './mcp-errors';
import { McpMetrics } from './mcp-metrics';
import { sendError } from './mcp-responses';

type FakeResponse = {
  set: jest.Mock;
  status: jest.Mock;
  json: jest.Mock;
};

function fakeResponse(): FakeResponse {
  const response: FakeResponse = {
    set: jest.fn(),
    status: jest.fn(),
    json: jest.fn(),
  };
  response.set.mockReturnValue(response);
  response.status.mockReturnValue(response);
  return response;
}

describe('sendError', () => {
  it('rethrows anything that is not an MCP HTTP error', () => {
    const metrics = { recordRequest: jest.fn() };
    expect(() =>
      sendError(
        fakeResponse() as unknown as Response,
        metrics as unknown as McpMetrics,
        new Error('boom'),
        'https://x',
      ),
    ).toThrow('boom');
    expect(metrics.recordRequest).not.toHaveBeenCalled();
  });

  it('sends a 401 with the protected-resource challenge and no retry header', () => {
    const response = fakeResponse();
    const metrics = { recordRequest: jest.fn() };
    sendError(
      response as unknown as Response,
      metrics as unknown as McpMetrics,
      new McpHttpError(
        401,
        'unauthorized',
        'unauthorized',
        'Authentication required',
      ),
      'https://x',
    );
    expect(response.set.mock.calls).toContainEqual([
      'WWW-Authenticate',
      'Bearer resource_metadata="https://x/.well-known/oauth-protected-resource"',
    ]);
    expect(response.set.mock.calls).toHaveLength(1);
    expect(response.status).toHaveBeenCalledWith(401);
    expect(metrics.recordRequest).toHaveBeenCalledWith('unauthorized');
  });

  it('sends Retry-After when the error carries a delay', () => {
    const response = fakeResponse();
    const metrics = { recordRequest: jest.fn() };
    sendError(
      response as unknown as Response,
      metrics as unknown as McpMetrics,
      new McpHttpError(503, 'unavailable', 'unavailable', 'Later', 5),
      'https://x',
    );
    expect(response.set.mock.calls).toContainEqual(['Retry-After', '5']);
    expect(response.json).toHaveBeenCalledWith({
      error: 'unavailable',
      error_description: 'Later',
    });
  });
});
