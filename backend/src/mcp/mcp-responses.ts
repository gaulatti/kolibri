import type { Response } from 'express';
import { McpHttpError } from './mcp-errors';
import { type McpMetrics } from './mcp-metrics';

/** Writes an McpHttpError as a JSON error response and records its outcome. */
export function sendError(
  response: Response,
  metrics: McpMetrics,
  error: unknown,
  publicUrl: string,
): void {
  if (!(error instanceof McpHttpError)) throw error;
  metrics.recordRequest(error.outcome);
  if (error.status === 401) {
    response.set(
      'WWW-Authenticate',
      `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource"`,
    );
  }
  if (error.retryAfterSeconds !== undefined) {
    response.set('Retry-After', String(error.retryAfterSeconds));
  }
  response.status(error.status).json({
    error: error.errorCode,
    error_description: error.message,
  });
}
