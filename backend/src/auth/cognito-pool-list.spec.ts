import { loadCognitoPools, parseCognitoPools } from './cognito.config';

const POOLS = [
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
];

const SINGLE = {
  AWS_REGION: 'us-east-1',
  COGNITO_USER_POOL_ID: 'us-east-1_Single',
  COGNITO_APP_CLIENT_ID: 'single-client',
};

describe('parseCognitoPools', () => {
  it('returns every valid entry with its region and label', () => {
    expect(parseCognitoPools(POOLS, 'us-east-1')).toEqual([
      {
        label: 'gaulatti',
        awsRegion: 'us-east-1',
        userPoolId: 'us-east-1_Gaulatti',
        appClientId: 'gaulatti-client',
      },
      {
        label: 'legacy',
        awsRegion: 'us-east-1',
        userPoolId: 'us-east-1_Legacy',
        appClientId: 'legacy-client',
      },
    ]);
  });

  it('trims the text fields of each entry', () => {
    expect(
      parseCognitoPools(
        [
          {
            label: ' gaulatti ',
            userPoolId: ' us-east-1_Gaulatti ',
            appClientId: ' client ',
          },
        ],
        'us-east-1',
      ),
    ).toEqual([
      {
        label: 'gaulatti',
        awsRegion: 'us-east-1',
        userPoolId: 'us-east-1_Gaulatti',
        appClientId: 'client',
      },
    ]);
  });

  it.each([
    ['not a list', { label: 'a' }],
    ['an empty list', []],
  ])('stops for %s', (_, raw) => {
    expect(() => parseCognitoPools(raw, 'us-east-1')).toThrow(
      'Cognito pool list must be a non-empty list',
    );
  });

  it.each([
    ['a string entry', ['nope']],
    ['a null entry', [null]],
    ['an array entry', [[]]],
  ])('stops for %s', (_, raw) => {
    expect(() => parseCognitoPools(raw, 'us-east-1')).toThrow(
      'Cognito pool entries must be objects',
    );
  });

  it.each([
    ['a missing label', { userPoolId: 'us-east-1_A', appClientId: 'c' }],
    [
      'a label that breaks the pattern',
      { label: 'Bad_Label', userPoolId: 'us-east-1_A', appClientId: 'c' },
    ],
    [
      'a blank label',
      { label: '  ', userPoolId: 'us-east-1_A', appClientId: 'c' },
    ],
  ])('stops for %s', (_, entry) => {
    expect(() => parseCognitoPools([entry], 'us-east-1')).toThrow(
      'Cognito pool label is invalid',
    );
  });

  it.each([
    ['a missing pool id', { label: 'a', appClientId: 'c' }],
    [
      'a pool id without a separator',
      { label: 'a', userPoolId: 'useast1pool', appClientId: 'c' },
    ],
    [
      'a pool in another region',
      { label: 'a', userPoolId: 'eu-west-1_A', appClientId: 'c' },
    ],
  ])('stops for %s', (_, entry) => {
    expect(() => parseCognitoPools([entry], 'us-east-1')).toThrow(
      'Cognito pool userPoolId must belong to AWS_REGION',
    );
  });

  it.each([
    ['a missing app client', { label: 'a', userPoolId: 'us-east-1_A' }],
    [
      'a blank app client',
      { label: 'a', userPoolId: 'us-east-1_A', appClientId: ' ' },
    ],
  ])('stops for %s', (_, entry) => {
    expect(() => parseCognitoPools([entry], 'us-east-1')).toThrow(
      'Cognito pool appClientId is required',
    );
  });

  it('stops when two entries share a label', () => {
    expect(() =>
      parseCognitoPools(
        [
          { label: 'same', userPoolId: 'us-east-1_A', appClientId: 'a' },
          { label: 'same', userPoolId: 'us-east-1_B', appClientId: 'b' },
        ],
        'us-east-1',
      ),
    ).toThrow('Cognito pool labels must be unique');
  });

  it('stops when two entries share a user pool, so an issuer names one pool', () => {
    expect(() =>
      parseCognitoPools(
        [
          { label: 'one', userPoolId: 'us-east-1_A', appClientId: 'a' },
          { label: 'two', userPoolId: 'us-east-1_A', appClientId: 'b' },
        ],
        'us-east-1',
      ),
    ).toThrow('Cognito pool userPoolIds must be unique');
  });
});

describe('loadCognitoPools', () => {
  it('reads the single pool of the legacy fields, labelled default, when COGNITO_POOLS is absent', () => {
    expect(loadCognitoPools({ ...SINGLE })).toEqual([
      {
        label: 'default',
        awsRegion: 'us-east-1',
        userPoolId: 'us-east-1_Single',
        appClientId: 'single-client',
      },
    ]);
  });

  it('treats a blank COGNITO_POOLS as absent', () => {
    expect(loadCognitoPools({ ...SINGLE, COGNITO_POOLS: '   ' })).toEqual([
      expect.objectContaining({ label: 'default' }),
    ]);
  });

  it('reads the pool list when COGNITO_POOLS is present', () => {
    expect(
      loadCognitoPools({
        ...SINGLE,
        COGNITO_POOLS: JSON.stringify(POOLS),
      }),
    ).toEqual([
      expect.objectContaining({
        label: 'gaulatti',
        userPoolId: 'us-east-1_Gaulatti',
      }),
      expect.objectContaining({
        label: 'legacy',
        userPoolId: 'us-east-1_Legacy',
      }),
    ]);
  });

  it('stops the start when COGNITO_POOLS is not JSON, without echoing it', () => {
    expect(() =>
      loadCognitoPools({ ...SINGLE, COGNITO_POOLS: '{not json' }),
    ).toThrow('COGNITO_POOLS must be a JSON list of pools');
  });

  it('stops the start when COGNITO_POOLS is invalid', () => {
    expect(() =>
      loadCognitoPools({
        ...SINGLE,
        COGNITO_POOLS: JSON.stringify([{ label: 'x' }]),
      }),
    ).toThrow('Cognito pool userPoolId must belong to AWS_REGION');
  });

  it('requires AWS_REGION when COGNITO_POOLS is present', () => {
    expect(() =>
      loadCognitoPools({
        COGNITO_POOLS: JSON.stringify(POOLS),
      }),
    ).toThrow('AWS_REGION');
  });

  it('reads process.env when no environment is given', () => {
    const saved = { ...process.env };
    Object.assign(process.env, SINGLE);
    delete process.env.COGNITO_POOLS;
    try {
      expect(loadCognitoPools()).toEqual([
        expect.objectContaining({
          label: 'default',
          userPoolId: 'us-east-1_Single',
        }),
      ]);
    } finally {
      process.env = saved;
    }
  });

  it('still requires the legacy fields when COGNITO_POOLS is absent', () => {
    expect(() => loadCognitoPools({ AWS_REGION: 'us-east-1' })).toThrow(
      'COGNITO_USER_POOL_ID',
    );
  });
});
