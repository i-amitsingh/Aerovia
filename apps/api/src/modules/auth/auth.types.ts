import type { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

export const userFields = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof userFields }>;

export interface TokenClaims {
  sub: string;
  sid: string;
}

export function validClaims(claims: TokenClaims) {
  return isUUID(claims?.sub) && isUUID(claims?.sid);
}

export interface AuthSession {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
export const ACCESS_SECONDS = 15 * 60;
export const REFRESH_SECONDS = 7 * 24 * 60 * 60;
export const ISSUER = 'aerovia-api';
