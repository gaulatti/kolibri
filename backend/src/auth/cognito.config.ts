export type CognitoConfiguration = {
  awsRegion: string;
  userPoolId: string;
  appClientId: string;
};

function required(
  environment: NodeJS.ProcessEnv,
  variableName: string,
): string {
  const value = environment[variableName]?.trim();
  if (!value) {
    throw new Error(
      `Missing required Cognito environment variable: ${variableName}`,
    );
  }
  return value;
}

export function loadCognitoConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
): CognitoConfiguration {
  const awsRegion = required(environment, 'AWS_REGION');
  const userPoolId = required(environment, 'COGNITO_USER_POOL_ID');
  const appClientId = required(environment, 'COGNITO_APP_CLIENT_ID');
  const poolRegion = userPoolId.split('_', 1)[0];

  if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d$/.test(awsRegion)) {
    throw new Error('AWS_REGION must be a valid AWS region identifier');
  }
  if (!userPoolId.includes('_') || poolRegion !== awsRegion) {
    throw new Error('COGNITO_USER_POOL_ID must belong to AWS_REGION');
  }

  return { awsRegion, userPoolId, appClientId };
}

/** One user pool Kolibri accepts access tokens from, named by a stable label. */
export type CognitoPoolConfiguration = CognitoConfiguration & {
  label: string;
};

const POOL_LABEL_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
/** The label of the single pool read from the legacy single-pool fields. */
export const DEFAULT_COGNITO_POOL_LABEL = 'default';

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

/**
 * Validates a list of pools from the system secret or `COGNITO_POOLS`. Every
 * entry needs a label, a user pool in `awsRegion` and an app client; labels and
 * pool ids must be unique, so a token's issuer names exactly one pool.
 */
export function parseCognitoPools(
  raw: unknown,
  awsRegion: string,
): CognitoPoolConfiguration[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Cognito pool list must be a non-empty list');
  }
  const labels = new Set<string>();
  const userPoolIds = new Set<string>();
  return raw.map((entry: unknown): CognitoPoolConfiguration => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error('Cognito pool entries must be objects');
    }
    const fields = entry as Record<string, unknown>;
    const label = text(fields.label);
    if (!label || !POOL_LABEL_PATTERN.test(label)) {
      throw new Error('Cognito pool label is invalid');
    }
    const userPoolId = text(fields.userPoolId);
    if (
      !userPoolId ||
      !userPoolId.includes('_') ||
      userPoolId.split('_', 1)[0] !== awsRegion
    ) {
      throw new Error('Cognito pool userPoolId must belong to AWS_REGION');
    }
    const appClientId = text(fields.appClientId);
    if (!appClientId) {
      throw new Error('Cognito pool appClientId is required');
    }
    if (labels.has(label)) {
      throw new Error('Cognito pool labels must be unique');
    }
    if (userPoolIds.has(userPoolId)) {
      throw new Error('Cognito pool userPoolIds must be unique');
    }
    labels.add(label);
    userPoolIds.add(userPoolId);
    return { label, awsRegion, userPoolId, appClientId };
  });
}

/**
 * The pools tokens are accepted from: `COGNITO_POOLS` when it is set, otherwise
 * the single pool of the legacy fields, labelled `default`.
 */
export function loadCognitoPools(
  environment: NodeJS.ProcessEnv = process.env,
): CognitoPoolConfiguration[] {
  const raw = environment.COGNITO_POOLS?.trim();
  if (!raw) {
    return [
      {
        ...loadCognitoConfiguration(environment),
        label: DEFAULT_COGNITO_POOL_LABEL,
      },
    ];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('COGNITO_POOLS must be a JSON list of pools');
  }
  return parseCognitoPools(parsed, required(environment, 'AWS_REGION'));
}
