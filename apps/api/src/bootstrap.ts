import { timingSafeEqual } from 'node:crypto';
import { Readiness } from './modules/health/health.controller';
import { Metrics } from './common/metrics';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { ApiExceptionFilter, ResponseInterceptor } from './common/http';

export function configureApp(app: INestApplication) {
  app.useLogger(app.get(Logger));
  const config = app.get(ConfigService);
  const proxy = config.get<string>('TRUSTED_PROXY_IP');
  if (proxy) app.getHttpAdapter().getInstance().set('trust proxy', proxy);
  app.setGlobalPrefix('api/v1');
  app.use(helmet(), cookieParser());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const readiness = app.get(Readiness);
  const metrics = app.get(Metrics);
  const token = config.get<string>('METRICS_TOKEN');
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/internal/metrics') {
      const auth = Buffer.from(req.get('authorization') ?? '');
      const expected = Buffer.from('Bearer ' + token);
      if (
        req.method !== 'GET' ||
        !token ||
        auth.length !== expected.length ||
        !timingSafeEqual(auth, expected)
      ) {
        res.sendStatus(404);
        return;
      }
      void readiness
        .check()
        .then((checks) => {
          const availability = Object.entries(checks)
            .map(
              ([key, status]) =>
                'aerovia_dependency_up{service="' + key + '"} ' + Number(status === 'up'),
            )
            .join('\n');
          res
            .set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
            .send(metrics.render() + availability + '\n');
        })
        .catch(() => res.sendStatus(503));
      return;
    }
    if (!req.path.startsWith('/api/v1/health')) metrics.observe(req, res, next);
    else next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      validationError: { target: false, value: false },
    }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter());
  if (config.get('NODE_ENV') !== 'production') {
    const options = new DocumentBuilder()
      .setTitle('AeroVia API')
      .setDescription(
        'Use GET /auth/csrf and enter data.token under Authorize → csrf before a POST. Sign-in sets HttpOnly cookies. Responses use { success, data } or { success, statusCode, errorCode, message, requestId, timestamp }.',
      )
      .setVersion('1.0')
      .addCookieAuth('access_token', { type: 'apiKey', in: 'cookie' }, 'access_token')
      .addApiKey({ type: 'apiKey', in: 'header', name: 'X-CSRF-Token' }, 'csrf')
      .build();
    const document = SwaggerModule.createDocument(app, options);
    for (const path of Object.values(document.paths)) {
      if (path.post) path.post.security = [{ csrf: [] }];
    }
    SwaggerModule.setup('api/docs', app, document);
  }
}
