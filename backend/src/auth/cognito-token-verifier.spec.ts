import { UnauthorizedException } from '@nestjs/common';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { AwsCognitoTokenVerifier } from './cognito-token-verifier';
import type { CognitoPoolConfiguration } from './cognito.config';

const FIRST: CognitoPoolConfiguration = {
  label: 'legacy',
  awsRegion: 'us-east-1',
  userPoolId: 'us-east-1_legacy',
  appClientId: 'legacy-client',
};
const SECOND: CognitoPoolConfiguration = {
  label: 'gaulatti',
  awsRegion: 'us-east-1',
  userPoolId: 'us-east-1_gaulatti',
  appClientId: 'gaulatti-client',
};

describe('AwsCognitoTokenVerifier', () => {
  const verify = jest.fn();
  const create = jest.spyOn(CognitoJwtVerifier, 'create');

  beforeEach(() => {
    jest.clearAllMocks();
    create.mockReturnValue({ verify } as never);
  });

  afterAll(() => create.mockRestore());

  it('builds one access-token verifier per configured pool and returns its identity with the pool label', async () => {
    verify.mockResolvedValue({
      sub: 'cognito-sub',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_gaulatti',
    });
    const verifier = new AwsCognitoTokenVerifier([FIRST, SECOND]);

    await expect(verifier.verify('access-token')).resolves.toEqual({
      sub: 'cognito-sub',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_gaulatti',
      pool: 'gaulatti',
    });
    expect(create).toHaveBeenCalledWith([
      {
        userPoolId: 'us-east-1_legacy',
        tokenUse: 'access',
        clientId: 'legacy-client',
        includeRawJwtInErrors: false,
      },
      {
        userPoolId: 'us-east-1_gaulatti',
        tokenUse: 'access',
        clientId: 'gaulatti-client',
        includeRawJwtInErrors: false,
      },
    ]);
  });

  it('accepts a token from each configured pool with that pool label', async () => {
    const verifier = new AwsCognitoTokenVerifier([FIRST, SECOND]);
    verify.mockResolvedValueOnce({
      sub: 'legacy-sub',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_legacy',
    });
    await expect(verifier.verify('legacy-token')).resolves.toMatchObject({
      pool: 'legacy',
    });
    verify.mockResolvedValueOnce({
      sub: 'gaulatti-sub',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_gaulatti',
    });
    await expect(verifier.verify('gaulatti-token')).resolves.toMatchObject({
      pool: 'gaulatti',
    });
  });

  it('refuses a token from a pool that is not configured', async () => {
    const verifier = new AwsCognitoTokenVerifier([FIRST]);
    verify.mockResolvedValue({
      sub: 'stranger-sub',
      iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_unknown',
    });

    await expect(verifier.verify('unknown-pool-token')).rejects.toEqual(
      new UnauthorizedException('Invalid or expired authentication token'),
    );
  });

  it('maps verification details to a safe unauthorized response', async () => {
    verify.mockRejectedValue(new Error('sensitive verifier detail'));
    const verifier = new AwsCognitoTokenVerifier([FIRST]);

    await expect(verifier.verify('invalid-token')).rejects.toEqual(
      new UnauthorizedException('Invalid or expired authentication token'),
    );
  });
});
