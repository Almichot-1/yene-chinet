import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { AuthUser, CurrentUser, Public } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { z } from 'zod';
import {
  forgotPasswordSchema,
  googleCodeSchema,
  googleIdTokenSchema,
  googleVerifyPhoneSchema,
  loginSchema,
  logoutSchema,
  otpLoginSchema,
  otpSendSchema,
  otpVerifySchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
} from './auth.dto';
import { AuthService } from './auth.service';
import { GoogleService } from './google.service';
import { ClientInfo } from './session.service';

const clientInfo = (req: any): ClientInfo => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

/** /api/v1/auth/* (design 5.3). Rate limits on /auth/* are applied at the API Gateway. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleService,
  ) {}

  @Public()
  @Post('register')
  async register(@Body(zod(registerSchema)) body: z.infer<typeof registerSchema>) {
    const result = await this.auth.register(body);
    return ok(result, result.otpSent ? 'Registered. Verification code sent.' : 'Registered. Request a new code to verify.');
  }

  @Public()
  @Post('otp/send')
  @HttpCode(200)
  async sendOtp(@Body(zod(otpSendSchema)) body: z.infer<typeof otpSendSchema>) {
    await this.auth.resendOtp(body.phone, body.purpose);
    return ok(null, 'If the phone is registered, a code was sent.');
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  async verifyOtp(@Body(zod(otpVerifySchema)) body: z.infer<typeof otpVerifySchema>, @Req() req: any) {
    return ok(await this.auth.verifyRegistrationOtp(body.phone, body.code, clientInfo(req)), 'Phone verified');
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body(zod(loginSchema)) body: z.infer<typeof loginSchema>, @Req() req: any) {
    return ok(await this.auth.login(body, clientInfo(req)), 'Login successful');
  }

  @Public()
  @Post('login/otp')
  @HttpCode(200)
  async loginOtp(@Body(zod(otpLoginSchema)) body: z.infer<typeof otpLoginSchema>, @Req() req: any) {
    return ok(await this.auth.loginWithOtp(body.phone, body.code, clientInfo(req)), 'Login successful');
  }

  /** Refresh token in the body (design: Auth = "Refresh token"). */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body(zod(refreshSchema)) body: z.infer<typeof refreshSchema>, @Req() req: any) {
    return ok(await this.auth.refresh(body.refreshToken, clientInfo(req)), 'Tokens refreshed');
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Body(zod(logoutSchema)) body: z.infer<typeof logoutSchema>, @CurrentUser() user: AuthUser) {
    await this.auth.logout({ refreshToken: body?.refreshToken, accessJti: user.jti, accountId: user.id });
    return ok(null, 'Logged out');
  }

  // ---- old features kept (no slot in the design table; documented as a gap) ----

  @Public()
  @Post('forgot-password')
  @HttpCode(200)
  async forgot(@Body(zod(forgotPasswordSchema)) body: z.infer<typeof forgotPasswordSchema>) {
    await this.auth.forgotPassword(body);
    return ok(null, 'If account exists, password reset instructions were sent.');
  }

  @Public()
  @Post('reset-password')
  @HttpCode(200)
  async reset(@Body(zod(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>) {
    await this.auth.resetPassword(body);
    return ok(null, 'Password has been reset');
  }

  // ---- Google ----

  @Public()
  @Post('google')
  @HttpCode(200)
  async googleLogin(@Body(zod(googleIdTokenSchema)) body: z.infer<typeof googleIdTokenSchema>, @Req() req: any) {
    return ok(await this.google.withIdToken(body.idToken, body.role, clientInfo(req)));
  }

  @Public()
  @Get('google/url')
  googleUrl(@Query('state') state?: string) {
    return ok({ url: this.google.authUrl(state) });
  }

  @Public()
  @Get('google/callback')
  async googleCallbackGet(@Query(zod(googleCodeSchema)) q: z.infer<typeof googleCodeSchema>, @Req() req: any) {
    return ok(await this.google.withCode(q.code, q.role, clientInfo(req)));
  }

  @Public()
  @Post('google/callback')
  @HttpCode(200)
  async googleCallbackPost(@Body(zod(googleCodeSchema)) body: z.infer<typeof googleCodeSchema>, @Req() req: any) {
    return ok(await this.google.withCode(body.code, body.role, clientInfo(req)));
  }

  @Public()
  @Post('google/verify-phone')
  @HttpCode(200)
  async googleVerifyPhone(@Body(zod(googleVerifyPhoneSchema)) body: z.infer<typeof googleVerifyPhoneSchema>, @Req() req: any) {
    return ok(await this.google.verifyPhone(body, clientInfo(req)));
  }
}
