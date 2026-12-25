import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import type { Role } from '@yc/contracts';

/**
 * Access token: JWT RS256, 15 minutes. Claims: sub, role, orgId, jti (design Section 9.1).
 * Identity signs with the private key; the gateway and services verify with the public key.
 */
export interface AccessTokenClaims {
  sub: string;
  role: Role;
  orgId?: string | null;
  jti: string;
  typ: 'access';
  iat?: number;
  exp?: number;
  iss?: string;
}

export interface AuthUser {
  id: string;
  role: Role;
  orgId: string | null;
  jti: string;
}

export interface SignAccessTokenInput {
  userId: string;
  role: Role;
  orgId?: string | null;
  privateKey: string;
  issuer: string;
  ttlSeconds?: number;
}

export function signAccessToken(input: SignAccessTokenInput): { token: string; jti: string; expiresAt: Date } {
  const ttl = input.ttlSeconds ?? 15 * 60;
  const jti = randomUUID();
  const token = jwt.sign(
    { role: input.role, orgId: input.orgId ?? null, typ: 'access' },
    input.privateKey,
    { algorithm: 'RS256', subject: input.userId, jwtid: jti, expiresIn: ttl, issuer: input.issuer },
  );
  return { token, jti, expiresAt: new Date(Date.now() + ttl * 1000) };
}

export function verifyAccessToken(token: string, publicKey: string, issuer?: string): AuthUser {
  const claims = jwt.verify(token, publicKey, {
    algorithms: ['RS256'],
    ...(issuer ? { issuer } : {}),
  }) as AccessTokenClaims;
  if (claims.typ !== 'access' || !claims.sub || !claims.role) {
    throw new Error('Invalid access token claims');
  }
  return { id: claims.sub, role: claims.role, orgId: claims.orgId ?? null, jti: claims.jti };
}

/**
 * Service token: short-lived HS256 JWT, audience = target service, issuer = caller
 * (design Section 9.1 "internal service token"). Used only on /internal/* routes.
 */
export interface ServiceTokenClaims {
  iss: string;
  aud: string;
  typ: 'service';
}

export function signServiceToken(caller: string, audience: string, secret: string, ttlSeconds = 60): string {
  return jwt.sign({ typ: 'service' }, secret, {
    algorithm: 'HS256',
    issuer: caller,
    audience,
    expiresIn: ttlSeconds,
  });
}

export function verifyServiceToken(token: string, audience: string, secret: string): { caller: string } {
  const claims = jwt.verify(token, secret, { algorithms: ['HS256'], audience }) as unknown as ServiceTokenClaims;
  if (claims.typ !== 'service' || !claims.iss) throw new Error('Invalid service token');
  return { caller: claims.iss };
}

export const extractBearer = (header?: string | string[]): string | null => {
  if (!header || Array.isArray(header)) return null;
  const [scheme, token] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token;
};
