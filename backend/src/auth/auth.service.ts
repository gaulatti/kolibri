import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { UserReference } from '../persistence/entities';
import type { AuthenticatedUser } from './authenticated-user';
import { COGNITO_TOKEN_VERIFIER } from './auth.constants';
import {
  isSignInAllowed,
  signInAllowListFromEnvironment,
} from './sign-in-allow-list';
import type {
  CognitoTokenVerifier,
  VerifiedCognitoIdentity,
} from './cognito-token-verifier';

@Injectable()
export class AuthService {
  constructor(
    @Inject(COGNITO_TOKEN_VERIFIER)
    private readonly tokenVerifier: CognitoTokenVerifier,
    @InjectRepository(UserReference)
    private readonly users: Repository<UserReference>,
  ) {}

  async authenticate(accessToken: string): Promise<AuthenticatedUser> {
    let identity: VerifiedCognitoIdentity;
    try {
      identity = await this.tokenVerifier.verify(accessToken);
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired authentication token',
      );
    }
    const cognitoSub = identity.sub?.trim();

    if (!cognitoSub) {
      throw new ForbiddenException('Authenticated identity is not permitted');
    }

    const user = await this.findOrCreateUser(cognitoSub, identity.email);
    return {
      userReferenceId: user.id,
      cognitoSub: user.cognitoSub,
      authTime: identity.auth_time,
    };
  }

  private async findOrCreateUser(
    cognitoSub: string,
    email: string | undefined,
  ): Promise<UserReference> {
    // Checked before any lookup or insert, so a refused identity never gets an account.
    const allowList = signInAllowListFromEnvironment(process.env);
    if (!isSignInAllowed(allowList, email)) {
      throw new ForbiddenException('Authenticated identity is not permitted');
    }
    const existing = await this.users.findOne({ where: { cognitoSub } });
    if (existing) return existing;

    await this.users.upsert(
      { cognitoSub },
      { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
    );
    const user = await this.users.findOne({ where: { cognitoSub } });
    if (!user) throw new Error('User reference could not be resolved');
    return user;
  }
}
