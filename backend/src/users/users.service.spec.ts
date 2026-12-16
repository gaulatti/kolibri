import { ForbiddenException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import type { DesignSystem, UserReference } from '../persistence/entities';
import type { DesignSystemSecretsService } from '../secrets/design-system-secrets.service';
import type { GenerationStorage } from '../storage/generation-storage';
import { DELETE_ACCOUNT_CONFIRMATION } from './dto/delete-account.dto';
import { FRESH_SIGN_IN_SECONDS, UsersService } from './users.service';
import { BadRequestException } from '@nestjs/common';

const NOW_MS = Date.parse('2026-12-15T12:00:00.000Z');
const NOW_SECONDS = NOW_MS / 1000;
const userReferenceId = '0b6f2f0e-7d3a-4d8e-9a57-2f1d1c3a9b10';
const cognitoSub = '4f8c2a1e-6b7d-4c3a-8e9f-1a2b3c4d5e6f';

function user(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userReferenceId,
    cognitoSub,
    authTime: NOW_SECONDS,
    ...overrides,
  };
}

const input = { confirmation: DELETE_ACCOUNT_CONFIRMATION };

describe('UsersService.deleteAccount', () => {
  let calls: string[];
  let designSystems: { find: jest.Mock; delete: jest.Mock };
  let users: { delete: jest.Mock };
  let secrets: { deleteDesignSystemConfiguration: jest.Mock };
  let storage: { purgeRun: jest.Mock };
  let cognito: { deleteUserBySub: jest.Mock };
  let service: UsersService;

  beforeEach(() => {
    calls = [];
    jest.spyOn(Date, 'now').mockReturnValue(NOW_MS);
    designSystems = {
      find: jest.fn(() => Promise.resolve([])),
      delete: jest.fn(() => {
        calls.push('designSystems.delete');
        return Promise.resolve();
      }),
    };
    users = {
      delete: jest.fn(() => {
        calls.push('users.delete');
        return Promise.resolve();
      }),
    };
    secrets = {
      deleteDesignSystemConfiguration: jest.fn((id: string) => {
        calls.push(`secrets:${id}`);
        return Promise.resolve();
      }),
    };
    storage = {
      purgeRun: jest.fn((runId: string) => {
        calls.push(`purge:${runId}`);
        return Promise.resolve();
      }),
    };
    cognito = {
      deleteUserBySub: jest.fn((sub: string) => {
        calls.push(`cognito:${sub}`);
        return Promise.resolve();
      }),
    };
    service = new UsersService(
      users as unknown as Repository<UserReference>,
      designSystems as unknown as Repository<DesignSystem>,
      secrets as unknown as DesignSystemSecretsService,
      storage as unknown as GenerationStorage,
      cognito,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('erases runs, secrets and rows, then deletes the Cognito user last', async () => {
    designSystems.find.mockResolvedValue([
      {
        id: 'ds-1',
        generationRuns: [{ id: 'run-1' }, { id: 'run-2' }],
      },
      { id: 'ds-2', generationRuns: [] },
    ]);

    await service.deleteAccount(user(), input);

    expect(designSystems.find).toHaveBeenCalledWith({
      where: { ownerId: userReferenceId },
      relations: { generationRuns: true },
    });
    expect(storage.purgeRun).toHaveBeenCalledWith('run-1');
    expect(storage.purgeRun).toHaveBeenCalledWith('run-2');
    expect(storage.purgeRun).toHaveBeenCalledTimes(2);
    expect(designSystems.delete).toHaveBeenCalledWith({
      ownerId: userReferenceId,
    });
    expect(users.delete).toHaveBeenCalledWith({ id: userReferenceId });
    expect(cognito.deleteUserBySub).toHaveBeenCalledWith(cognitoSub);
    expect(calls.at(-1)).toBe(`cognito:${cognitoSub}`);
    expect(calls.indexOf('users.delete')).toBeLessThan(
      calls.indexOf(`cognito:${cognitoSub}`),
    );
    expect(calls).toEqual(
      expect.arrayContaining([
        'purge:run-1',
        'purge:run-2',
        'secrets:ds-1',
        'secrets:ds-2',
      ]),
    );
    expect(calls.indexOf('purge:run-1')).toBeLessThan(
      calls.indexOf('designSystems.delete'),
    );
  });

  it('still removes the identity when the user owns nothing', async () => {
    await service.deleteAccount(user(), input);

    expect(storage.purgeRun).not.toHaveBeenCalled();
    expect(secrets.deleteDesignSystemConfiguration).not.toHaveBeenCalled();
    expect(users.delete).toHaveBeenCalledWith({ id: userReferenceId });
    expect(cognito.deleteUserBySub).toHaveBeenCalledWith(cognitoSub);
  });

  it('refuses deletion unless the exact confirmation phrase is supplied', async () => {
    await expect(
      service.deleteAccount(user(), { confirmation: 'yes' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(designSystems.find).not.toHaveBeenCalled();
    expect(users.delete).not.toHaveBeenCalled();
    expect(cognito.deleteUserBySub).not.toHaveBeenCalled();
  });

  it('refuses deletion when the token carries no auth_time', async () => {
    await expect(
      service.deleteAccount(user({ authTime: undefined }), input),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(designSystems.find).not.toHaveBeenCalled();
    expect(cognito.deleteUserBySub).not.toHaveBeenCalled();
  });

  it('refuses deletion when the sign-in is older than the freshness window', async () => {
    await expect(
      service.deleteAccount(
        user({ authTime: NOW_SECONDS - FRESH_SIGN_IN_SECONDS - 1 }),
        input,
      ),
    ).rejects.toThrow('A recent sign-in is required to delete the account');
    expect(storage.purgeRun).not.toHaveBeenCalled();
    expect(users.delete).not.toHaveBeenCalled();
  });

  it('accepts a sign-in exactly at the freshness boundary', async () => {
    await expect(
      service.deleteAccount(
        user({ authTime: NOW_SECONDS - FRESH_SIGN_IN_SECONDS }),
        input,
      ),
    ).resolves.toBeUndefined();
    expect(cognito.deleteUserBySub).toHaveBeenCalledWith(cognitoSub);
  });

  it('propagates a storage failure before any row or identity is removed', async () => {
    designSystems.find.mockResolvedValue([
      { id: 'ds-1', generationRuns: [{ id: 'run-1' }] },
    ]);
    storage.purgeRun.mockRejectedValue(new Error('S3 unavailable'));

    await expect(service.deleteAccount(user(), input)).rejects.toThrow(
      'S3 unavailable',
    );
    expect(designSystems.delete).not.toHaveBeenCalled();
    expect(users.delete).not.toHaveBeenCalled();
    expect(cognito.deleteUserBySub).not.toHaveBeenCalled();
  });
});
