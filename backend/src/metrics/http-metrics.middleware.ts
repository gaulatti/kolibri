import type { NextFunction, Request, Response } from 'express';
import { KolibriMetrics, UNMATCHED_ROUTE } from './kolibri-metrics';

/**
 * Records one sample per finished HTTP response. The route label is the matched
 * route template (for example /design-systems/:id), or UNMATCHED_ROUTE, never the URL.
 * Requests rejected by guards still match a route, so their 401/503 is counted.
 */
export function httpMetricsMiddleware(metrics: KolibriMetrics) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const startedAt = performance.now();
    response.on('finish', () => {
      metrics.recordHttpRequest(
        request.method,
        routeTemplate(request),
        response.statusCode,
        (performance.now() - startedAt) / 1000,
      );
    });
    next();
  };
}

function routeTemplate(request: Request): string {
  const path: unknown = (request.route as { path?: unknown } | undefined)?.path;
  return typeof path === 'string' ? path : UNMATCHED_ROUTE;
}
