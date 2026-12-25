import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { AuthUser, CurrentUser, InternalOr } from '@yc/auth-kit';
import { ok } from '@yc/contracts';
import { AccountsService } from './accounts.service';

/** /api/v1/users/* (design 5.3). */
@Controller('users')
export class UsersController {
  constructor(private readonly accounts: AccountsService) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    return ok(this.accounts.toView(await this.accounts.getById(user.id)));
  }

  @Get(':id')
  @InternalOr('ADMIN')
  async byId(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(this.accounts.toView(await this.accounts.getById(id)));
  }
}
