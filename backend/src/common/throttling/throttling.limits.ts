import { positiveIntegerFromEnvironment } from '../environment/positive-integer';

export const THROTTLE_WINDOW_MS = 60_000;
export const DEFAULT_REQUESTS_PER_MINUTE = 60;
export const DEFAULT_RUN_CREATES_PER_MINUTE = 10;

/** Requests per minute allowed for one user across all routes. */
export function requestsPerMinute(environment: NodeJS.ProcessEnv): number {
  return positiveIntegerFromEnvironment(
    environment,
    'API_REQUESTS_PER_MINUTE',
    DEFAULT_REQUESTS_PER_MINUTE,
  );
}

/** Run-creating requests per minute allowed for one user. */
export function runCreatesPerMinute(environment: NodeJS.ProcessEnv): number {
  return positiveIntegerFromEnvironment(
    environment,
    'RUN_CREATES_PER_MINUTE',
    DEFAULT_RUN_CREATES_PER_MINUTE,
  );
}
