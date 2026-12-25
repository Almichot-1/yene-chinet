import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { z } from 'zod';
import {
  adminMaterialSchema,
  adminRateSchema,
  adminTripRuleSchema,
  adminTripRulesBatchSchema,
  adminUnitSchema,
  adminVehicleCategorySchema,
  adminVersionSchema,
  QuoteRequest,
  quoteRequestSchema,
} from './pricing.dto';
import { PricingAdminService } from './pricing-admin.service';

const uuid = new ParseUUIDPipe();

/**
 * /admin/pricing/* (design 5.7 + old admin pricing API). Changes edit the working draft;
 * customers see them only after a publish (published versions are immutable).
 */
@Controller('admin/pricing')
@Roles('ADMIN')
export class PricingAdminController {
  constructor(private readonly svc: PricingAdminService) {}

  @Get('catalog')
  async catalog() {
    return ok(await this.svc.getAdminCatalog());
  }

  // vehicles
  @Get('vehicles')
  async vehicles() {
    return ok(await this.svc.getVehicles());
  }
  @Post('vehicles')
  async createVehicle(@Body(zod(adminVehicleCategorySchema)) body: z.infer<typeof adminVehicleCategorySchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertVehicle(body, u.id), 'Vehicle category saved');
  }
  @Patch('vehicles/:id')
  async patchVehicle(@Param('id', uuid) id: string, @Body(zod(adminVehicleCategorySchema)) body: z.infer<typeof adminVehicleCategorySchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertVehicle({ ...body, id }, u.id), 'Vehicle category saved');
  }
  @Delete('vehicles/:id')
  async deleteVehicle(@Param('id', uuid) id: string, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.deleteVehicle(id, u.id), 'Vehicle category removed');
  }

  // units (old feature)
  @Get('units')
  async units() {
    return ok(await this.svc.getUnits());
  }
  @Post('units')
  async createUnit(@Body(zod(adminUnitSchema)) body: z.infer<typeof adminUnitSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertUnit(body, u.id), 'Unit saved');
  }
  @Patch('units/:id')
  async patchUnit(@Param('id', uuid) id: string, @Body(zod(adminUnitSchema)) body: z.infer<typeof adminUnitSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertUnit({ ...body, id }, u.id), 'Unit saved');
  }
  @Delete('units/:id')
  async deleteUnit(@Param('id', uuid) id: string, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.deleteUnit(id, u.id), 'Unit removed');
  }

  // materials
  @Get('materials')
  async materials() {
    return ok(await this.svc.getMaterials());
  }
  @Post('materials')
  async createMaterial(@Body(zod(adminMaterialSchema)) body: z.infer<typeof adminMaterialSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertMaterial(body, u.id), 'Material saved');
  }
  @Patch('materials/:id')
  async patchMaterial(@Param('id', uuid) id: string, @Body(zod(adminMaterialSchema)) body: z.infer<typeof adminMaterialSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertMaterial({ ...body, id }, u.id), 'Material saved');
  }
  @Delete('materials/:id')
  async deleteMaterial(@Param('id', uuid) id: string, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.deleteMaterial(id, u.id), 'Material removed');
  }

  // rate cards
  @Get('rates')
  async rates() {
    return ok(await this.svc.getRates());
  }
  @Post('rates/publish')
  @HttpCode(200)
  async publishRates(@Body(zod(adminVersionSchema)) body: z.infer<typeof adminVersionSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.publishCurrent(body.notes, u.id), 'Catalog version published');
  }
  @Post('rates')
  async createRate(@Body(zod(adminRateSchema)) body: z.infer<typeof adminRateSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertRate(body, u.id), 'Rate saved');
  }
  @Patch('rates/:id')
  async patchRate(@Param('id', uuid) id: string, @Body(zod(adminRateSchema)) body: z.infer<typeof adminRateSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertRate({ ...body, id }, u.id), 'Rate saved');
  }
  @Delete('rates/:id')
  async deleteRate(@Param('id', uuid) id: string, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.deleteRate(id, u.id), 'Rate removed');
  }

  // trip rules: VAT, platform fee, surcharges (old feature)
  @Get('trip-rules')
  async tripRules() {
    return ok(await this.svc.getTripRules());
  }
  @Post('trip-rules')
  async upsertTripRule(@Body(zod(adminTripRuleSchema)) body: z.infer<typeof adminTripRuleSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.upsertTripRule(body.key, body.value, u.id), 'Rule saved');
  }
  @Patch('trip-rules')
  async batchTripRules(@Body(zod(adminTripRulesBatchSchema)) body: z.infer<typeof adminTripRulesBatchSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.updateTripRulesBatch(body.rules, u.id), 'Rules saved');
  }

  // preview simulator (prices the working draft)
  @Post('preview')
  @HttpCode(200)
  async preview(@Body(zod(quoteRequestSchema)) body: QuoteRequest) {
    return ok(await this.svc.preview(body));
  }

  // versions
  @Get('versions')
  async versions() {
    return ok(await this.svc.getVersions());
  }
  @Post('versions')
  async createVersion(@Body(zod(adminVersionSchema)) body: z.infer<typeof adminVersionSchema>, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.createVersion(body.notes, u.id), 'Draft version created');
  }
  @Post('versions/:id/publish')
  @HttpCode(200)
  async publishVersion(@Param('id', uuid) id: string, @CurrentUser() u: AuthUser) {
    return ok(await this.svc.publishVersion(id, u.id), 'Catalog version published');
  }

  @Get('audit')
  async audit(@Query('limit') limit?: string) {
    return ok(await this.svc.getAudit(limit ? Number(limit) : 100));
  }

  @Get('market-performance')
  async market() {
    return ok(await this.svc.marketPerformance());
  }
}
