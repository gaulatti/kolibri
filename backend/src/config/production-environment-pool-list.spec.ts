import { applyProductionEnvironment } from './production-environment';

const PRODUCTION = {
  NODE_ENV: 'production',
  KOLIBRI_STACK_NAME: 'InfrastructureStack',
  AWS_REGION: 'us-east-1',
  SECRET_ARN: 'arn:aws:secretsmanager:us-east-1:1:secret:shared',
  UNIQUE_KEY: 'opaque-kolibri-key',
};

function envelope(cognito: unknown): { send: jest.Mock } {
  return {
    send: jest.fn().mockResolvedValue({
      SecretString: JSON.stringify({
        'opaque-kolibri-key': {
          cognito,
          cors: { allowedOrigins: ['https://a.example'] },
        },
      }),
    }),
  };
}

const POOLS = [
  {
    label: 'gaulatti',
    userPoolId: 'us-east-1_Gaulatti',
    appClientId: 'gaulatti-client',
    unlisted: 'never-copied',
  },
  {
    label: 'legacy',
    userPoolId: 'us-east-1_Legacy',
    appClientId: 'legacy-client',
  },
];

describe('applyProductionEnvironment with a cognito pool list', () => {
  it('takes the first pool as the primary pool and writes the whole list for the backend', async () => {
    const environment: NodeJS.ProcessEnv = {
      ...PRODUCTION,
      COGNITO_USER_POOL_ID: 'stale-pool',
      COGNITO_APP_CLIENT_ID: 'stale-client',
    };
    await applyProductionEnvironment(environment, envelope({ pools: POOLS }));

    expect(environment.COGNITO_USER_POOL_ID).toBe('us-east-1_Gaulatti');
    expect(environment.COGNITO_APP_CLIENT_ID).toBe('gaulatti-client');
    expect(JSON.parse(environment.COGNITO_POOLS ?? 'null')).toEqual([
      {
        label: 'gaulatti',
        userPoolId: 'us-east-1_Gaulatti',
        appClientId: 'gaulatti-client',
      },
      {
        label: 'legacy',
        userPoolId: 'us-east-1_Legacy',
        appClientId: 'legacy-client',
      },
    ]);
  });

  it('does not read the legacy single fields when the pool list is present', async () => {
    const environment: NodeJS.ProcessEnv = { ...PRODUCTION };
    await applyProductionEnvironment(
      environment,
      envelope({ pools: POOLS, userPoolId: 'ignored', appClientId: 'ignored' }),
    );

    expect(environment.COGNITO_USER_POOL_ID).toBe('us-east-1_Gaulatti');
    expect(environment.COGNITO_APP_CLIENT_ID).toBe('gaulatti-client');
  });

  it('removes a stale COGNITO_POOLS when the entry has only the single pool', async () => {
    const environment: NodeJS.ProcessEnv = {
      ...PRODUCTION,
      COGNITO_POOLS:
        '[{"label":"stale","userPoolId":"us-east-1_Stale","appClientId":"s"}]',
    };
    await applyProductionEnvironment(
      environment,
      envelope({
        userPoolId: 'us-east-1_Single',
        appClientId: 'single-client',
      }),
    );

    expect(environment.COGNITO_USER_POOL_ID).toBe('us-east-1_Single');
    expect(environment).not.toHaveProperty('COGNITO_POOLS');
  });

  it('stops the start when the pool list is present but AWS_REGION is not set', async () => {
    const environment: NodeJS.ProcessEnv = { ...PRODUCTION };
    delete environment.AWS_REGION;
    await expect(
      applyProductionEnvironment(environment, envelope({ pools: POOLS })),
    ).rejects.toThrow('userPoolId must belong to AWS_REGION');
    expect(environment).not.toHaveProperty('COGNITO_POOLS');
  });

  it.each([
    ['an empty list', { pools: [] }, 'non-empty list'],
    [
      'a pool outside AWS_REGION',
      { pools: [{ label: 'a', userPoolId: 'eu-west-1_A', appClientId: 'c' }] },
      'userPoolId',
    ],
    [
      'a duplicate label',
      { pools: [POOLS[0], { ...POOLS[1], label: 'gaulatti' }] },
      'labels must be unique',
    ],
    [
      'a malformed label',
      { pools: [{ ...POOLS[0], label: 'Bad Label' }] },
      'label is invalid',
    ],
  ])(
    'stops the start for %s and leaves the environment unchanged',
    async (_, cognito, message) => {
      const environment: NodeJS.ProcessEnv = { ...PRODUCTION };
      await expect(
        applyProductionEnvironment(environment, envelope(cognito)),
      ).rejects.toThrow(message);
      expect(environment).toEqual(PRODUCTION);
    },
  );
});
