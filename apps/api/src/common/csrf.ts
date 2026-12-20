import { randomBytes } from 'node:crypto';
import {
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

const cookie = (secure: boolean) => (secure ? '__Host-csrf' : 'csrf');
const valid = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f]{64}$/.test(value);

@ApiTags('Authentication')
@Controller('auth')
export class CsrfController {
  constructor(private readonly config: ConfigService) {}

  @Get('csrf')
  @ApiOperation({ summary: 'Get a token for the X-CSRF-Token header on writes' })
  issue(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const secure = this.config.get('NODE_ENV') === 'production';
    const name = cookie(secure);
    const existing: unknown = req.cookies?.[name];
    const token = valid(existing) ? existing : randomBytes(32).toString('hex');
    res.cookie(name, token, { httpOnly: true, sameSite: 'lax', path: '/', secure });
    return { token };
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    const secure = this.config.get('NODE_ENV') === 'production';
    const origin = req.get('origin');
    const allowed = [this.config.getOrThrow<string>('WEB_ORIGIN')];
    if (!secure) {
      for (const host of ['localhost', '127.0.0.1']) {
        allowed.push('http://' + host + ':3000', 'http://' + host + ':' + this.config.get('PORT'));
      }
    }
    const token: unknown = req.cookies?.[cookie(secure)];
    if (
      (origin && !allowed.includes(origin)) ||
      !valid(token) ||
      token !== req.get('x-csrf-token')
    ) {
      throw new ForbiddenException({
        errorCode: 'INVALID_CSRF',
        message: 'Invalid request origin or CSRF token.',
      });
    }
    return true;
  }
}
