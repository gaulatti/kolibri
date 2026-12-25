import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import {
  KolibriMetrics,
  type KolibriMetrics as KolibriMetricsRef,
} from '../metrics/kolibri-metrics';
import { UserIdentity, UserReference } from '../persistence/entities';
import type { AuthenticatedUser } from './authenticated-user';
import {
  COGNITO_TOKEN_VERIFIER,
  COGNITO_VERIFIED_EMAIL_READER,
} from './auth.constants';
import {
  isSignInAllowed,
  signInAllowListFromEnvironment,
} from './sign-in-allow-list';
import type {
  CognitoTokenVerifier,
  VerifiedCognitoIdentity,
} from './cognito-token-verifier';
import type { CognitoVerifiedEmailReader } from './cognito-verified-email';

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class AuthService {
  constructor(
    @Inject(COGNITO_TOKEN_VERIFIER)
    private readonly tokenVerifier: CognitoTokenVerifier,
    @InjectRepository(UserReference)
    private readonly users: Repository<UserReference>,
    @InjectRepository(UserIdentity)
    private readonly identities: Repository<UserIdentity>,
    @Inject(COGNITO_VERIFIED_EMAIL_READER)
    private readonly reader: CognitoVerifiedEmailReader,
    @Inject(KolibriMetrics) private readonly metrics: KolibriMetricsRef,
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

    const user = await this.resolveUser(
      cognitoSub,
      identity.email,
      accessToken,
    );
    this.metrics.recordAcceptedToken(identity.pool);
    return {
      userReferenceId: user.id,
      cognitoSub: user.cognitoSub,
      authTime: identity.auth_time,
    };
  }

  /**
   * Resolves the user reference for a verified subject. An existing row or
   * identity is always preferred. A new subject is linked to a row only when
   * Cognito reports the email as verified and exactly one row holds it;
   * otherwise a row is created. Distinct people are never merged.
   */
  private async resolveUser(
    cognitoSub: string,
    tokenEmail: string | undefined,
    accessToken: string,
  ): Promise<UserReference> {
    // Checked before any lookup or insert, so a refused identity never gets an account.
    const allowList = signInAllowListFromEnvironment(process.env);
    if (!isSignInAllowed(allowList, tokenEmail)) {
      throw new ForbiddenException('Authenticated identity is not permitted');
    }

    const row = await this.users.findOne({ where: { cognitoSub } });
    if (row) return this.recordVerifiedEmail(row, accessToken);

    const identity = await this.identities.findOne({
      where: { cognitoSub },
      relations: { userReference: true },
    });
    if (identity) {
      return this.recordVerifiedEmail(identity.userReference, accessToken);
    }

    const verifiedEmail = await this.reader.read(accessToken);
    if (verifiedEmail) {
      const match = await this.users.findOne({
        where: { email: verifiedEmail },
      });
      if (match) {
        await this.identities.insert({ userReferenceId: match.id, cognitoSub });
        return match;
      }
    }
    return this.createUser(cognitoSub, verifiedEmail);
  }

  /**
   * Stores the verified email on a row that has none. Read only while the
   * stored email is null, and written only under that same null guard. When
   * another row already holds the address, nothing is stored and the row is
   * returned unchanged.
   */
  private async recordVerifiedEmail(
    user: UserReference,
    accessToken: string,
  ): Promise<UserReference> {
    if (user.email) return user;
    const email = await this.reader.read(accessToken);
    if (!email) return user;
    try {
      await this.users.update({ id: user.id, email: IsNull() }, { email });
    } catch (error) {
      if (isUniqueViolation(error)) return user;
      throw error;
    }
    return { ...user, email };
  }

  private async createUser(
    cognitoSub: string,
    email: string | undefined,
  ): Promise<UserReference> {
    if (email) {
      try {
        await this.upsertUser({ cognitoSub, email });
      } catch (error) {
        // The address belongs to another row: this subject gets its own row
        // without it, so nothing is merged.
        if (!isUniqueViolation(error)) throw error;
        await this.upsertUser({ cognitoSub });
      }
    } else {
      await this.upsertUser({ cognitoSub });
    }
    const user = await this.users.findOne({ where: { cognitoSub } });
    if (!user) throw new Error('User reference could not be resolved');
    return user;
  }

  private async upsertUser(values: {
    cognitoSub: string;
    email?: string;
  }): Promise<void> {
    await this.users.upsert(values, {
      conflictPaths: ['cognitoSub'],
      skipUpdateIfNoValuesChanged: true,
    });
  }
}

function isUniqueViolation(error: unknown): boolean {
  const failure = error as
    | {
        code?: unknown;
        driverError?: { code?: unknown };
      }
    | undefined;
  return (
    failure?.code === UNIQUE_VIOLATION ||
    failure?.driverError?.code === UNIQUE_VIOLATION
  );
}
