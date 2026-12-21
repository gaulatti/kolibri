import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { CognitoPoolConfiguration } from './cognito.config';
import { COGNITO_POOL_LIST, COGNITO_TOKEN_VERIFIER } from './auth.constants';

export type VerifiedCognitoIdentity = {
  sub?: string;
  /** Present only when the verified token carries an email claim. */
  email?: string;
  auth_time?: number;
  /** The label of the configured pool that issued the verified token. */
  pool: string;
};

export interface CognitoTokenVerifier {
  verify(accessToken: string): Promise<VerifiedCognitoIdentity>;
}

type VerifiedPayload = Omit<VerifiedCognitoIdentity, 'pool'> & { iss: string };

function issuerOf(pool: CognitoPoolConfiguration): string {
  return `https://cognito-idp.${pool.awsRegion}.amazonaws.com/${pool.userPoolId}`;
}

@Injectable()
export class AwsCognitoTokenVerifier implements CognitoTokenVerifier {
  private readonly verifier: {
    verify(accessToken: string): Promise<VerifiedPayload>;
  };
  private readonly labelByIssuer: ReadonlyMap<string, string>;

  constructor(
    @Inject(COGNITO_POOL_LIST) pools: CognitoPoolConfiguration[],
  ) {
    this.labelByIssuer = new Map(
      pools.map((pool) => [issuerOf(pool), pool.label]),
    );
    this.verifier = CognitoJwtVerifier.create(
      pools.map((pool) => ({
        userPoolId: pool.userPoolId,
        tokenUse: 'access' as const,
        clientId: pool.appClientId,
        includeRawJwtInErrors: false,
      })),
    );
  }

  async verify(accessToken: string): Promise<VerifiedCognitoIdentity> {
    let payload: VerifiedPayload;
    try {
      payload = await this.verifier.verify(accessToken);
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired authentication token',
      );
    }
    // The verifier refuses an issuer it was not built for; the label lookup
    // refuses it again rather than trusting that check alone.
    const pool = this.labelByIssuer.get(payload.iss);
    if (pool === undefined) {
      throw new UnauthorizedException(
        'Invalid or expired authentication token',
      );
    }
    return { ...payload, pool };
  }
}

export const cognitoTokenVerifierProvider = {
  provide: COGNITO_TOKEN_VERIFIER,
  useClass: AwsCognitoTokenVerifier,
};
