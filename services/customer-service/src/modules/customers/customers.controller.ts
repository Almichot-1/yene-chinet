import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { z } from 'zod';
import {
  addressPatchSchema,
  addressSchema,
  contactSchema,
  photoSetSchema,
  photoUploadSchema,
  preferredDriverSchema,
  updateMeSchema,
} from './customers.dto';
import { CustomersService } from './customers.service';

/** /api/v1/customers/* (design 5.4) + old profile features from PATCH /users/me. */
@Controller('customers/me')
@Roles('CUSTOMER')
export class CustomersController {
  constructor(private readonly svc: CustomersService) {}

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.me(user.id));
  }

  @Patch()
  async update(@CurrentUser() user: AuthUser, @Body(zod(updateMeSchema)) body: z.infer<typeof updateMeSchema>) {
    return ok(await this.svc.updateMe(user.id, body), 'Profile updated');
  }

  // ---- saved addresses ----
  @Get('addresses')
  async addresses(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.listAddresses(user.id));
  }

  @Post('addresses')
  async addAddress(@CurrentUser() user: AuthUser, @Body(zod(addressSchema)) body: z.infer<typeof addressSchema>) {
    return ok(await this.svc.addAddress(user.id, body), 'Address saved');
  }

  @Patch('addresses/:id')
  async updateAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(zod(addressPatchSchema)) body: z.infer<typeof addressPatchSchema>,
  ) {
    return ok(await this.svc.updateAddress(user.id, id, body), 'Address updated');
  }

  @Delete('addresses/:id')
  async removeAddress(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.svc.removeAddress(user.id, id);
    return ok(null, 'Address removed');
  }

  // ---- profile photo (storage-kit, replaces the ImgBB upload + profileImageUrl) ----
  @Post('photo/upload-url')
  async photoUpload(@CurrentUser() user: AuthUser, @Body(zod(photoUploadSchema)) body: z.infer<typeof photoUploadSchema>) {
    return ok(await this.svc.photoUploadUrl(user.id, body.contentType, body.sizeBytes));
  }

  @Get('photo')
  async photo(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.getPhoto(user.id));
  }

  @Put('photo')
  async setPhotoPut(@CurrentUser() user: AuthUser, @Body(zod(photoSetSchema)) body: z.infer<typeof photoSetSchema>) {
    return ok(await this.svc.setPhoto(user.id, body.fileKey), 'Photo updated');
  }

  @Patch('photo')
  async setPhoto(@CurrentUser() user: AuthUser, @Body(zod(photoSetSchema)) body: z.infer<typeof photoSetSchema>) {
    return ok(await this.svc.setPhoto(user.id, body.fileKey), 'Photo updated');
  }

  @Delete('photo')
  async removePhoto(@CurrentUser() user: AuthUser) {
    await this.svc.removePhoto(user.id);
    return ok(null, 'Photo removed');
  }

  // ---- contacts ----
  @Get('contacts')
  async contacts(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.listContacts(user.id));
  }

  @Post('contacts')
  async addContact(@CurrentUser() user: AuthUser, @Body(zod(contactSchema)) body: z.infer<typeof contactSchema>) {
    return ok(await this.svc.addContact(user.id, body), 'Contact saved');
  }

  @Delete('contacts/:id')
  async removeContact(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.svc.removeContact(user.id, id);
    return ok(null, 'Contact removed');
  }

  // ---- preferred drivers (old PreferredDriver) ----
  @Get('preferred-drivers')
  async preferred(@CurrentUser() user: AuthUser) {
    return ok({ driverIds: await this.svc.preferredDrivers(user.id) });
  }

  @Post('preferred-drivers')
  @HttpCode(200)
  async addPreferred(@CurrentUser() user: AuthUser, @Body(zod(preferredDriverSchema)) body: z.infer<typeof preferredDriverSchema>) {
    return ok({ driverIds: await this.svc.setPreferredDriver(user.id, body.driverId, true) });
  }

  @Delete('preferred-drivers/:driverId')
  async removePreferred(@CurrentUser() user: AuthUser, @Param('driverId', new ParseUUIDPipe()) driverId: string) {
    return ok({ driverIds: await this.svc.setPreferredDriver(user.id, driverId, false) });
  }
}
