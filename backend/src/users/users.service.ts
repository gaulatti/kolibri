import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { COGNITO_USER_ADMINISTRATOR } from '../auth/auth.constants';
import type { CognitoUserAdministrator } from '../auth/cognito-user-administrator';
import { DesignSystem, UserReference } from '../persistence/entities';
import { DesignSystemSecretsService } from '../secrets/design-system-secrets.service';
import { GenerationStorage } from '../storage/generation-storage';
import {
  DELETE_ACCOUNT_CONFIRMATION,
  type DeleteAccountDto,
} from './dto/delete-account.dto';

// Account deletion is destructive, so it requires a sign-in made within this window.
export const FRESH_SIGN_IN_SECONDS = 300;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserReference)
    private readonly users: Repository<UserReference>,
    @InjectRepository(DesignSystem)
    private readonly designSystems: Repository<DesignSystem>,
    private readonly secrets: DesignSystemSecretsService,
    private readonly storage: GenerationStorage,
    @Inject(COGNITO_USER_ADMINISTRATOR)
    private readonly cognito: CognitoUserAdministrator,
  ) {}

  // Order matters for retry: stored objects and secrets are erased while the
  // rows that index them still exist, and the identity is deleted last. Every
  // step is idempotent, so a failed request can be repeated safely.
  async deleteAccount(
    user: AuthenticatedUser,
    input: DeleteAccountDto,
  ): Promise<void> {
    if (input.confirmation !== DELETE_ACCOUNT_CONFIRMATION) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        errors: [
          {
            field: 'confirmation',
            messages: [
              `confirmation must be exactly "${DELETE_ACCOUNT_CONFIRMATION}"`,
            ],
          },
        ],
      });
    }
    if (!isRecentSignIn(user.authTime)) {
      throw new ForbiddenException(
        'A recent sign-in is required to delete the account',
      );
    }
    const owned = await this.designSystems.find({
      where: { ownerId: user.userReferenceId },
      relations: { generationRuns: true },
    });
    const runIds = owned.flatMap((designSystem) =>
      designSystem.generationRuns.map((run) => run.id),
    );
    await Promise.all(runIds.map((runId) => this.storage.purgeRun(runId)));
    await Promise.all(
      owned.map((designSystem) =>
        this.secrets.deleteDesignSystemConfiguration(designSystem.id),
      ),
    );
    // Design systems cascade to generation runs and their events; the user row cascades to design systems.
    await this.designSystems.delete({ ownerId: user.userReferenceId });
    await this.users.delete({ id: user.userReferenceId });
    await this.cognito.deleteUserBySub(user.cognitoSub);
  }
}

function isRecentSignIn(authTime: number | undefined): boolean {
  if (authTime === undefined) return false;
  return Date.now() / 1000 - authTime <= FRESH_SIGN_IN_SECONDS;
}
