import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import {
  CanActivate,
  SetMetadata,
  type RawBodyRequest,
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

const signed = Symbol('razorpay');
export const RazorpaySignature = () => SetMetadata(signed, true);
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
    const req = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    if (Reflect.getMetadata(signed, context.getHandler())) {
      const secret = this.config.get<string>('RAZORPAY_WEBHOOK_SECRET');
      const signature = req.get('x-razorpay-signature');
      if (
        !secret ||
        !req.rawBody ||
        !valid(signature) ||
        !timingSafeEqual(
          Buffer.from(signature, 'hex'),
          createHmac('sha256', secret).update(req.rawBody).digest(),
        )
      )
        throw new ForbiddenException('Invalid provider signature.');
      return true;
    }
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
