import { positiveIntegerFromEnvironment } from '../common/environment/positive-integer';

export const DEFAULT_MAX_ACTIVE_RUNS_PER_USER = 2;
export const DEFAULT_RUN_LEASE_SECONDS = 900;

/** Pending or running generations one user may have at the same time. */
export function maxActiveRunsPerUser(environment: NodeJS.ProcessEnv): number {
  return positiveIntegerFromEnvironment(
    environment,
    'MAX_ACTIVE_RUNS_PER_USER',
    DEFAULT_MAX_ACTIVE_RUNS_PER_USER,
  );
}

/**
 * A run whose last update is older than this lease is treated as orphaned
 * when the service starts.
 */
export function runLeaseMilliseconds(environment: NodeJS.ProcessEnv): number {
  return (
    positiveIntegerFromEnvironment(
      environment,
      'GENERATION_RUN_LEASE_SECONDS',
      DEFAULT_RUN_LEASE_SECONDS,
    ) * 1_000
  );
}
