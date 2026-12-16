import { Body, Controller, Delete, HttpCode } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { UsersService } from './users.service';

@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Delete()
  @HttpCode(204)
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: DeleteAccountDto,
  ): Promise<void> {
    return this.users.deleteAccount(user, input);
  }
}
