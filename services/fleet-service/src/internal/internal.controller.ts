import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ApiError, ok } from '@yc/contracts';
import { PrismaService } from '../infra/prisma.service';

/** CONVENTIONS §7 fleet-service internal routes (service token only). */
@Controller('internal/orgs')
@Internal()
export class InternalController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('by-member/:userId')
  async byMember(@Param('userId', new ParseUUIDPipe()) userId: string) {
    const m = await this.prisma.orgMember.findFirst({ where: { userId }, include: { org: true }, orderBy: { createdAt: 'asc' } });
    return ok(m ? { ...m.org, memberRole: m.memberRole } : null);
  }

  @Get(':id/drivers')
  async drivers(@Param('id', new ParseUUIDPipe()) id: string) {
    const rows = await this.prisma.orgDriver.findMany({ where: { orgId: id, status: 'ACTIVE' }, select: { driverId: true } });
    return ok(rows.map((r) => r.driverId));
  }

  @Get(':id')
  async byId(@Param('id', new ParseUUIDPipe()) id: string) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw ApiError.notFound('Organization not found', 'ORG_NOT_FOUND');
    return ok(org);
  }
}
