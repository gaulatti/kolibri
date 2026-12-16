import type { RequestOutcome } from './mcp-metrics';

export class McpHttpError extends Error {
  constructor(
    readonly status: number,
    readonly outcome: RequestOutcome,
    readonly errorCode: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}
