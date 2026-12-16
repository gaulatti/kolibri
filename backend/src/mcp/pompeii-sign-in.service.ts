import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { UserReference } from '../persistence/entities';
import { MAX_SUBJECT_LENGTH, POMPEII_AUTHORIZER } from './mcp.constants';
import {
  type PompeiiAuthorization,
  type PompeiiAuthorizer,
} from './pompeii-authorizer';
import {
  McpMetrics,
  type McpMetrics as McpMetricsRef,
  type AuthDecision,
} from './mcp-metrics';

export type SignInResult =
  | { decision: 'allow'; user: AuthenticatedUser; scopes: readonly string[] }
  | { decision: 'deny' }
  | { decision: 'undecidable' };

/** Pompeii subjects are namespaced so they never collide with Cognito subs. */
const SUBJECT_PREFIX = 'pompeii:';

@Injectable()
export class PompeiiSignInService {
  constructor(
    @Inject(POMPEII_AUTHORIZER)
    private readonly authorizer: PompeiiAuthorizer,
    @InjectRepository(UserReference)
    private readonly users: Repository<UserReference>,
    // Type-only alias, not the value import: see McpAuthenticator for why.
    @Inject(McpMetrics)
    private readonly metrics: McpMetricsRef,
  ) {}

  async signIn(token: string): Promise<SignInResult> {
    const authorization = await this.authorize(token);
    if (authorization.decision !== 'allow') {
      return this.finish(authorization.decision);
    }
    const subject = authorization.subject.trim();
    if (!subject || subject.length > MAX_SUBJECT_LENGTH) {
      return this.finish('deny');
    }
    let user: AuthenticatedUser;
    try {
      user = await this.resolveUser(subject);
    } catch {
      return this.finish('undecidable');
    }
    this.metrics.recordAuthDecision('allow');
    return { decision: 'allow', user, scopes: authorization.scopes };
  }

  private async authorize(token: string): Promise<PompeiiAuthorization> {
    try {
      return await this.authorizer.authorize(token);
    } catch {
      return { decision: 'undecidable' };
    }
  }

  private finish(decision: Exclude<AuthDecision, 'allow'>): SignInResult {
    this.metrics.recordAuthDecision(decision);
    return { decision } as SignInResult;
  }

  private async resolveUser(subject: string): Promise<AuthenticatedUser> {
    const cognitoSub = `${SUBJECT_PREFIX}${subject}`;
    let user = await this.users.findOne({ where: { cognitoSub } });
    if (!user) {
      await this.users.upsert(
        { cognitoSub },
        { conflictPaths: ['cognitoSub'], skipUpdateIfNoValuesChanged: true },
      );
      user = await this.users.findOne({ where: { cognitoSub } });
    }
    if (!user) throw new Error('User reference could not be resolved');
    return { userReferenceId: user.id, cognitoSub: user.cognitoSub };
  }
}
