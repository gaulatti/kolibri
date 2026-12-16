import { Equals } from 'class-validator';

export const DELETE_ACCOUNT_CONFIRMATION = 'delete my account';

export class DeleteAccountDto {
  @Equals(DELETE_ACCOUNT_CONFIRMATION, {
    message: `confirmation must be exactly "${DELETE_ACCOUNT_CONFIRMATION}"`,
  })
  confirmation!: string;
}
