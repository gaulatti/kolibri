import { McpHttpError } from './mcp-errors';
import { McpProtocolService } from './mcp-protocol.service';
import type { McpToolsService } from './mcp-tools.service';
import { RpcError, type McpCaller } from './mcp.types';

const caller: McpCaller = {
  kind: 'oauth',
  user: { userReferenceId: 'user-1', cognitoSub: 'pompeii:alice' },
  scopes: ['kolibri:libraries:read'],
};

describe('McpProtocolService', () => {
  let tools: { list: jest.Mock; call: jest.Mock };
  let protocol: McpProtocolService;

  beforeEach(() => {
    tools = {
      list: jest.fn().mockReturnValue([{ name: 'x' }]),
      call: jest.fn(),
    };
    protocol = new McpProtocolService(tools as unknown as McpToolsService);
  });

  it('rejects anything that is not a single JSON-RPC 2.0 message with 400', async () => {
    await expect(protocol.handle([], caller)).rejects.toMatchObject({
      status: 400,
      errorCode: 'invalid_request',
    });
    await expect(
      protocol.handle({ jsonrpc: '1.0', id: 1, method: 'ping' }, caller),
    ).rejects.toBeInstanceOf(McpHttpError);
    await expect(
      protocol.handle({ jsonrpc: '2.0', id: 1 }, caller),
    ).rejects.toBeInstanceOf(McpHttpError);
  });

  it('acknowledges a notification with no reply', async () => {
    await expect(
      protocol.handle(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        caller,
      ),
    ).resolves.toBeUndefined();
  });

  it('answers initialize with the protocol version and tools capability', async () => {
    const reply = await protocol.handle(
      { jsonrpc: '2.0', id: 'a', method: 'initialize', params: {} },
      caller,
    );
    expect(reply).toMatchObject({
      jsonrpc: '2.0',
      id: 'a',
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'kolibri' },
      },
    });
  });

  it('answers ping and tools/list', async () => {
    await expect(
      protocol.handle({ jsonrpc: '2.0', id: 1, method: 'ping' }, caller),
    ).resolves.toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    await expect(
      protocol.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, caller),
    ).resolves.toEqual({
      jsonrpc: '2.0',
      id: 2,
      result: { tools: [{ name: 'x' }] },
    });
  });

  it('forwards tools/call with its name and arguments', async () => {
    tools.call.mockResolvedValue({ isError: false });
    const reply = await protocol.handle(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_library', arguments: { designSystemId: 'x' } },
      },
      caller,
    );
    expect(tools.call).toHaveBeenCalledWith(
      'get_library',
      { designSystemId: 'x' },
      caller,
    );
    expect(reply).toMatchObject({ result: { isError: false } });
  });

  it('answers an unknown method with JSON-RPC method-not-found', async () => {
    await expect(
      protocol.handle(
        { jsonrpc: '2.0', id: 4, method: 'resources/list' },
        caller,
      ),
    ).resolves.toEqual({
      jsonrpc: '2.0',
      id: 4,
      error: { code: -32601, message: 'Method not found: resources/list' },
    });
  });

  it('returns a JSON-RPC error for an RpcError raised by a tool, and rethrows anything else', async () => {
    tools.call.mockRejectedValueOnce(new RpcError(-32602, 'bad args'));
    await expect(
      protocol.handle(
        { jsonrpc: '2.0', id: 5, method: 'tools/call', params: {} },
        caller,
      ),
    ).resolves.toEqual({
      jsonrpc: '2.0',
      id: 5,
      error: { code: -32602, message: 'bad args' },
    });
    const failure = new Error('unexpected');
    tools.call.mockRejectedValueOnce(failure);
    await expect(
      protocol.handle(
        { jsonrpc: '2.0', id: 6, method: 'tools/call', params: {} },
        caller,
      ),
    ).rejects.toBe(failure);
  });
});
