import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError, Role, Roles as RoleValues } from '@yc/contracts';
import { getRequestContext } from '@yc/observability';
import { AuthUser, extractBearer, verifyAccessToken, verifyServiceToken } from './tokens';

export const IS_PUBLIC = 'yc:public';
export const ROLES_META = 'yc:roles';
export const INTERNAL_META = 'yc:internal';
export const INTERNAL_OR_ROLES_META = 'yc:internal-or-roles';

/** Route needs no token (design marks these **Public**). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Route needs one of these roles. SUPER_ADMIN passes every ADMIN check. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_META, roles);

/** Route is for other services only: needs a valid service token (design: "Internal"). */
export const Internal = () => SetMetadata(INTERNAL_META, true);

/** Route accepts either a service token or a user token with one of these roles ("Internal / Admin"). */
export const InternalOr = (...roles: Role[]) => SetMetadata(INTERNAL_OR_ROLES_META, roles);

export interface AuthKitOptions {
  serviceName: string;
  publicKey: string | undefined;
  issuer?: string;
  internalSecret: string;
}

export const AUTH_KIT_OPTIONS = Symbol('AUTH_KIT_OPTIONS');

const ALWAYS_PUBLIC = [/^\/health\//, /^\/metrics$/];

/**
 * Global guard: deny by default (design Section 9.2 A01).
 * - @Public routes pass.
 * - /internal/* and @Internal routes need a service token with audience = this service.
 * - Everything else needs a valid RS256 access token; @Roles is checked when present.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_KIT_OPTIONS) private readonly opts: AuthKitOptions,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest();
    const path: string = (req.path ?? req.url ?? '').split('?')[0];
    if (ALWAYS_PUBLIC.some((re) => re.test(path))) return true;

    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    const isInternal = this.reflector.getAllAndOverride<boolean>(INTERNAL_META, targets) || path.startsWith('/internal/');
    const internalOrRoles = this.reflector.getAllAndOverride<Role[] | undefined>(INTERNAL_OR_ROLES_META, targets);
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_META, targets);

    const bearer = extractBearer(req.headers.authorization);

    if (internalOrRoles) {
      if (bearer && this.tryService(bearer, req)) return true;
      this.requireUser(bearer, req);
      this.checkRoles(req.user, internalOrRoles);
      return true;
    }

    if (isInternal) {
      if (!bearer || !this.tryService(bearer, req)) {
        throw ApiError.forbidden('Internal route: valid service token required', 'SERVICE_TOKEN_REQUIRED');
      }
      return true;
    }

    if (isPublic) {
      // Attach the user when a valid token is present, but never require it.
      if (bearer) {
        try {
          this.requireUser(bearer, req);
        } catch {
          /* optional auth */
        }
      }
      return true;
    }

    this.requireUser(bearer, req);
    if (roles && roles.length) this.checkRoles(req.user, roles);
    return true;
  }

  private tryService(token: string, req: any): boolean {
    try {
      const { caller } = verifyServiceToken(token, this.opts.serviceName, this.opts.internalSecret);
      req.serviceCaller = caller;
      return true;
    } catch {
      return false;
    }
  }

  private requireUser(token: string | null, req: any): void {
    if (!token) throw ApiError.unauthorized('Authorization header with Bearer token is required');
    if (!this.opts.publicKey) throw ApiError.unavailable('JWT public key is not configured', 'AUTH_NOT_CONFIGURED');
    let user: AuthUser;
    try {
      user = verifyAccessToken(token, this.opts.publicKey, this.opts.issuer);
    } catch (err: any) {
      throw ApiError.unauthorized(
        err?.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token',
        err?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      );
    }
    req.user = user;
    const ctx = getRequestContext();
    if (ctx) {
      ctx.userId = user.id;
      ctx.role = user.role;
    }
  }

  private checkRoles(user: AuthUser, roles: Role[]): void {
    const allowed =
      roles.includes(user.role) || (user.role === RoleValues.SUPER_ADMIN && roles.includes(RoleValues.ADMIN));
    if (!allowed) throw ApiError.forbidden();
  }
}

/** `@CurrentUser() user: AuthUser` */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest();
  return req.user;
});

export const isAdmin = (user?: { role?: string } | null): boolean =>
  !!user && (user.role === RoleValues.ADMIN || user.role === RoleValues.SUPER_ADMIN);

export const isSuperAdmin = (user?: { role?: string } | null): boolean => !!user && user.role === RoleValues.SUPER_ADMIN;
