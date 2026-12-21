import { Body, Controller, Get, Header, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { LoginDto, RegisterDto, ProfileDto } from './auth.dto';
import { AuthService } from './auth.service';
import {
  ACCESS_COOKIE,
  ACCESS_SECONDS,
  AuthSession,
  PublicUser,
  REFRESH_COOKIE,
  REFRESH_SECONDS,
} from './auth.types';
import { JwtAuthGuard } from './jwt.strategy';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  private readonly cookieOptions: CookieOptions;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService,
  ) {
    this.cookieOptions = {
      httpOnly: true,
      secure: config.get('NODE_ENV') === 'production',
      sameSite: 'lax',
    };
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Register a customer and start a session' })
  async register(@Body() body: RegisterDto, @Res({ passthrough: true }) res: Response) {
    return this.startSession(res, await this.auth.register(body));
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.startSession(res, await this.auth.login(body));
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotate the refresh cookie and renew the session' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.startSession(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]));
  }

  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: 'Revoke the current session and clear its cookies' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE], req.cookies?.[ACCESS_COOKIE]);
    res.clearCookie(ACCESS_COOKIE, { ...this.cookieOptions, path: '/api/v1' });
    res.clearCookie(REFRESH_COOKIE, { ...this.cookieOptions, path: '/api/v1/auth' });
    return { loggedOut: true };
  }

  @Get('session')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Check the current browser session, including anonymous visitors' })
  session(@Req() req: Request) {
    return this.auth.session(req.cookies?.[ACCESS_COOKIE], req.cookies?.[REFRESH_COOKIE]);
  }

  @Post('profile')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @ApiOperation({ summary: 'Update your own first and last name' })
  updateProfile(@Req() req: Request & { user: PublicUser }, @Body() input: ProfileDto) {
    return this.auth.updateProfile(req.user.id, input);
  }

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth(ACCESS_COOKIE)
  @ApiOperation({ summary: 'Get the current account' })
  me(@Req() req: Request & { user: PublicUser }) {
    return { user: req.user };
  }

  private startSession(res: Response, session: AuthSession) {
    res.cookie(ACCESS_COOKIE, session.accessToken, {
      ...this.cookieOptions,
      path: '/api/v1',
      maxAge: ACCESS_SECONDS * 1000,
    });
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.cookieOptions,
      path: '/api/v1/auth',
      maxAge: REFRESH_SECONDS * 1000,
    });
    return { user: session.user };
  }
}
