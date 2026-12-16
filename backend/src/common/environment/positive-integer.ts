/**
 * Reads an optional positive integer from the environment. An unset or blank
 * value yields the fallback; a value that is not a positive integer stops the
 * start-up or request with a descriptive error instead of silently widening a
 * limit.
 */
export function positiveIntegerFromEnvironment(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
): number {
  const raw = environment[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}
