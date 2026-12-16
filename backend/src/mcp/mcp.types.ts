import type { AuthenticatedUser } from '../auth/authenticated-user';

export type McpCaller = {
  kind: 'pat' | 'oauth';
  user: AuthenticatedUser;
  scopes: readonly string[];
};

export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | {
      jsonrpc: '2.0';
      id: string | number | null;
      error: { code: number; message: string };
    };

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export const RPC_METHOD_NOT_FOUND = -32601;
export const RPC_INVALID_PARAMS = -32602;
