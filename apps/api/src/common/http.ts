import {
  ArgumentsHost,
  CallHandler,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { map } from 'rxjs';

export class ResponseInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map((data: unknown) => ({ success: true, data })));
  }
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const requestId = req.id;
    const known = error instanceof HttpException;
    const statusCode = known ? error.getStatus() : 500;
    if (!known) {
      // Do not log credentials, SQL parameters or raw upstream bodies.
      this.logger.error(
        { requestId, errorType: error instanceof Error ? error.name : 'UnknownError' },
        'Request failed',
      );
    }
    const body = known ? error.getResponse() : 'Internal server error';
    const details: Record<string, unknown> =
      typeof body === 'string' ? { message: body } : { ...body };
    const message = Array.isArray(details.message) ? details.message.join(' ') : details.message;
    res.status(statusCode).json({
      success: false,
      statusCode,
      errorCode: details.errorCode ?? HttpStatus[statusCode] ?? 'REQUEST_FAILED',
      message: message ?? 'Request failed',
      requestId,
      timestamp: new Date().toISOString(),
      ...(details.checks ? { checks: details.checks } : {}),
    });
  }
}
