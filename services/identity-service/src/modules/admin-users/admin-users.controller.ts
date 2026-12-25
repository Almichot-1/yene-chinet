import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ALL_ROLES, ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { AdminUsersService } from './admin-users.service';

const suspendSchema = z.object({ reason: z.string().trim().min(1).max(500).optional() }).default({});
const rolesSchema = z.object({ role: z.enum(ALL_ROLES as [string, ...string[]]), reason: z.string().max(500).optional() });
const statusSchema = z.object({ status: z.string().min(1), reason: z.string().max(500).optional() });

/** Admin endpoints owned by Identity (design 5.3). The gateway routes these sub-paths here. */
@Controller('admin/users')
@Roles('ADMIN')
export class AdminUsersController {
  constructor(private readonly svc: AdminUsersService) {}

  @Post(':id/suspend')
  @HttpCode(200)
  async suspend(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(suspendSchema)) body: z.infer<typeof suspendSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.svc.suspend(id, user, body.reason), 'User suspended');
  }

  @Patch(':id/roles')
  async roles(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(rolesSchema)) body: z.infer<typeof rolesSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.svc.changeRole(id, body.role as any, user), 'Role changed');
  }

  /** Old feature: PATCH /admin/users/:id/status. */
  @Patch(':id/status')
  async status(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(statusSchema)) body: z.infer<typeof statusSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.svc.setStatus(id, body.status, user, body.reason), 'Status updated');
  }
}
