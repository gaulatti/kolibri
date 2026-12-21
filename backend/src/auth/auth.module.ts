import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserIdentity, UserReference } from '../persistence/entities';
import {
  requestsPerMinute,
  THROTTLE_WINDOW_MS,
} from '../common/throttling/throttling.limits';
import { UserThrottlerGuard } from '../common/throttling/user-throttler.guard';
import {
  COGNITO_CONFIGURATION,
  COGNITO_IDENTITY_PROVIDER_CLIENT,
  COGNITO_POOL_LIST,
  COGNITO_USER_ADMINISTRATOR,
  COGNITO_VERIFIED_EMAIL_READER,
} from './auth.constants';
import { AwsCognitoVerifiedEmailReader } from './cognito-verified-email';
import { AwsCognitoUserAdministrator } from './cognito-user-administrator';
import { AuthService } from './auth.service';
import { CognitoAuthGuard } from './cognito-auth.guard';
import {
  loadCognitoConfiguration,
  loadCognitoPools,
} from './cognito.config';
import { cognitoTokenVerifierProvider } from './cognito-token-verifier';
import { HealthController } from './health.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserReference, UserIdentity]),
    // Limits are resolved per request: production settings are applied from
    // the secret envelope after modules are loaded, so they are read late.
    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: THROTTLE_WINDOW_MS,
          limit: () => requestsPerMinute(process.env),
        },
      ],
    }),
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: COGNITO_CONFIGURATION,
      useFactory: () => loadCognitoConfiguration(process.env),
    },
    {
      provide: COGNITO_POOL_LIST,
      useFactory: () => loadCognitoPools(process.env),
    },
    cognitoTokenVerifierProvider,
    {
      provide: COGNITO_VERIFIED_EMAIL_READER,
      useClass: AwsCognitoVerifiedEmailReader,
    },
    {
      provide: COGNITO_IDENTITY_PROVIDER_CLIENT,
      inject: [COGNITO_CONFIGURATION],
      useFactory: (configuration: { awsRegion: string }) =>
        new CognitoIdentityProviderClient({ region: configuration.awsRegion }),
    },
    {
      provide: COGNITO_USER_ADMINISTRATOR,
      useClass: AwsCognitoUserAdministrator,
    },
    AuthService,
    // Global guards run in provider order: authentication first, so the
    // per-user throttler sees the verified user.
    {
      provide: APP_GUARD,
      useClass: CognitoAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: UserThrottlerGuard,
    },
  ],
  exports: [AuthService, COGNITO_USER_ADMINISTRATOR],
})
export class AuthModule {}
