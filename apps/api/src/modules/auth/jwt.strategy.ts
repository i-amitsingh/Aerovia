import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard, PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Strategy } from 'passport-jwt';
import { AuthService } from './auth.service';
import { ACCESS_COOKIE, ISSUER, TokenClaims, validClaims } from './auth.types';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly auth: AuthService,
  ) {
    super({
      jwtFromRequest: (req: Request) => req.cookies?.[ACCESS_COOKIE] ?? null,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: 'access',
    });
  }

  async validate(claims: TokenClaims) {
    if (!validClaims(claims)) throw new UnauthorizedException('Please sign in again.');
    const user = await this.auth.activeUser(claims);
    if (!user) throw new UnauthorizedException('Please sign in again.');
    return user;
  }
}
