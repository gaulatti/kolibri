import { Inject, Injectable } from '@nestjs/common';
import { McpHttpError } from './mcp-errors';
import { asRecord } from './mcp-http';
import {
  McpToolsService,
  type McpToolsService as McpToolsServiceRef,
} from './mcp-tools.service';
import {
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
} from './mcp.constants';
import {
  type JsonRpcResponse,
  type McpCaller,
  RPC_METHOD_NOT_FOUND,
  RpcError,
} from './mcp.types';

/** Stateless JSON-RPC dispatch for one Streamable HTTP message. */
@Injectable()
export class McpProtocolService {
  // Type-only alias, not the value import: see McpAuthenticator for why.
  constructor(
    @Inject(McpToolsService)
    private readonly tools: McpToolsServiceRef,
  ) {}

  async handle(
    body: unknown,
    caller: McpCaller,
  ): Promise<JsonRpcResponse | undefined> {
    const message = asRecord(body);
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      throw new McpHttpError(
        400,
        'bad_request',
        'invalid_request',
        'Expected one JSON-RPC 2.0 message',
      );
    }
    if (!('id' in message)) return undefined;
    const id = message.id as string | number | null;
    try {
      const result = await this.dispatch(
        message.method,
        asRecord(message.params),
        caller,
      );
      return { jsonrpc: '2.0', id, result };
    } catch (error) {
      if (!(error instanceof RpcError)) throw error;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: error.code, message: error.message },
      };
    }
  }

  private async dispatch(
    method: string,
    params: Record<string, unknown>,
    caller: McpCaller,
  ): Promise<unknown> {
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
        };
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: this.tools.list() };
      case 'tools/call':
        return this.tools.call(params.name, params.arguments, caller);
      default:
        throw new RpcError(RPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  }
}
