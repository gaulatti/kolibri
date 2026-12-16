import {
  AdminDeleteUserCommand,
  ListUsersCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { Inject, Injectable } from '@nestjs/common';
import type { CognitoConfiguration } from './cognito.config';
import {
  COGNITO_CONFIGURATION,
  COGNITO_IDENTITY_PROVIDER_CLIENT,
} from './auth.constants';

export interface CognitoUserAdministrator {
  deleteUserBySub(cognitoSub: string): Promise<void>;
}

const COGNITO_SUB_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AwsCognitoUserAdministrator implements CognitoUserAdministrator {
  constructor(
    @Inject(COGNITO_CONFIGURATION)
    private readonly configuration: CognitoConfiguration,
    @Inject(COGNITO_IDENTITY_PROVIDER_CLIENT)
    private readonly client: CognitoIdentityProviderClient,
  ) {}

  // Admin APIs address users by username (federated Google users have a
  // provider-prefixed username), so the subject is resolved first. A user that
  // no longer exists is already deleted, which keeps account deletion retryable.
  async deleteUserBySub(cognitoSub: string): Promise<void> {
    if (!COGNITO_SUB_PATTERN.test(cognitoSub)) {
      throw new Error('Cognito subject must be a UUID');
    }
    const listed = await this.client.send(
      new ListUsersCommand({
        UserPoolId: this.configuration.userPoolId,
        Filter: `sub = "${cognitoSub}"`,
        Limit: 1,
      }),
    );
    const username = listed.Users?.[0]?.Username;
    if (!username) return;
    await this.client.send(
      new AdminDeleteUserCommand({
        UserPoolId: this.configuration.userPoolId,
        Username: username,
      }),
    );
  }
}
