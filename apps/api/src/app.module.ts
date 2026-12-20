import { MetricsModule } from './common/metrics';
import { AdminModule } from './modules/admin/admin.module';
import { CharterModule } from './modules/charter/charter.module';
import { FlightsModule } from './modules/flights/flights.module';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { CsrfController, CsrfGuard } from './common/csrf';
import { RedisThrottleStorage } from './common/throttling';
import { validateEnvironment } from './config/environment';
import { DatabaseModule } from './infrastructure/database/database.module';
import { RedisModule } from './infrastructure/redis/redis.module';
import { RedisService } from './infrastructure/redis/redis.service';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(__dirname, '../../../.env'),
      validate: validateEnvironment,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
        genReqId: (_req, res) => {
          const id = randomUUID();
          res.setHeader('X-Request-Id', id);
          return id;
        },
        serializers: {
          req: (req) => ({
            id: req.id,
            method: req.method,
            path: req.raw?.route?.path ?? 'unmatched',
          }),
          res: (res) => ({ statusCode: res.statusCode }),
        },
        redact: [
          'password',
          'passwordHash',
          'refreshToken',
          'accessToken',
          '*.password',
          '*.passwordHash',
        ],
      },
    }),
    MetricsModule,
    DatabaseModule,
    RedisModule,
    ThrottlerModule.forRootAsync({
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [{ ttl: 60000, limit: 120 }],
        storage: new RedisThrottleStorage(redis),
      }),
    }),
    AdminModule,
    CharterModule,
    FlightsModule,
    HealthModule,
    AuthModule,
    UsersModule,
  ],
  controllers: [CsrfController],
  providers: [
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
