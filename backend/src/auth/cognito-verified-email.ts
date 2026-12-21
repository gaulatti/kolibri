import {
  GetUserCommand,
  type GetUserCommandOutput,
} from '@aws-sdk/client-cognito-identity-provider';
import { Inject, Injectable } from '@nestjs/common';
import { COGNITO_IDENTITY_PROVIDER_CLIENT } from './auth.constants';

export interface CognitoVerifiedEmailReader {
  /** The lowercased email, only when Cognito reports it as verified. */
  read(accessToken: string): Promise<string | undefined>;
}

/**
 * The one client call the reader makes. Declared as an interface so the
 * constructor parameter carries no runtime type reference to a value class.
 */
export interface CognitoGetUserClient {
  send(command: GetUserCommand): Promise<GetUserCommandOutput>;
}

/**
 * Reads the verified email of the access token's user with GetUser. Any
 * failure, or an email that is not verified, yields no email, so linking by
 * email fails closed. The token itself is never logged.
 */
@Injectable()
export class AwsCognitoVerifiedEmailReader implements CognitoVerifiedEmailReader {
  constructor(
    @Inject(COGNITO_IDENTITY_PROVIDER_CLIENT)
    private readonly client: CognitoGetUserClient,
  ) {}

  async read(accessToken: string): Promise<string | undefined> {
    try {
      const response = await this.client.send(
        new GetUserCommand({ AccessToken: accessToken }),
      );
      const attributes = response.UserAttributes ?? [];
      const value = (name: string): string | undefined =>
        attributes.find((attribute) => attribute.Name === name)?.Value;
      const email = value('email')?.trim().toLowerCase();
      if (value('email_verified') !== 'true' || !email) return undefined;
      return email;
    } catch {
      return undefined;
    }
  }
}
