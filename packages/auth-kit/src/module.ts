import { DynamicModule, Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AUTH_KIT_OPTIONS, AuthGuard, AuthKitOptions } from './guards';

/**
 * Registers the global AuthGuard. Usage in AppModule:
 *   AuthKitModule.forRoot({ serviceName, publicKey, issuer, internalSecret })
 */
@Global()
@Module({})
export class AuthKitModule {
  static forRoot(opts: AuthKitOptions): DynamicModule {
    return {
      module: AuthKitModule,
      providers: [
        { provide: AUTH_KIT_OPTIONS, useValue: opts },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [AUTH_KIT_OPTIONS],
    };
  }
}
