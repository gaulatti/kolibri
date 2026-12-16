import {
  DELETE_ACCOUNT_CONFIRMATION,
  DeleteAccountDto,
} from './dto/delete-account.dto';
import { UsersController } from './users.controller';
import type { UsersService } from './users.service';
import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';

describe('UsersController', () => {
  it('delegates DELETE /me to the service with the authenticated user', async () => {
    const deleteAccount = jest.fn().mockResolvedValue(undefined);
    const controller = new UsersController({
      deleteAccount,
    } as unknown as UsersService);
    const user = { userReferenceId: 'u', cognitoSub: 's', authTime: 1 };
    const body = { confirmation: DELETE_ACCOUNT_CONFIRMATION };

    await expect(controller.delete(user, body)).resolves.toBeUndefined();
    expect(deleteAccount).toHaveBeenCalledWith(user, body);
  });
});

describe('DeleteAccountDto', () => {
  function errorsFor(body: Record<string, unknown>): string[] {
    const dto = plainToInstance(DeleteAccountDto, body);
    return validateSync(dto).flatMap((error) =>
      Object.keys(error.constraints ?? {}),
    );
  }

  it('accepts only the exact confirmation phrase', () => {
    expect(errorsFor({ confirmation: DELETE_ACCOUNT_CONFIRMATION })).toEqual(
      [],
    );
    expect(errorsFor({ confirmation: 'yes' })).toEqual(['equals']);
    expect(errorsFor({})).toEqual(['equals']);
  });
});
