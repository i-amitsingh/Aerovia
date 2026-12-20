import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, rawBody: true });
  configureApp(app);
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
  const server: import('node:http').Server = app.getHttpServer();
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 65000;
  await app.listen(
    config.getOrThrow<number>('PORT'),
    config.get<string>('BIND_ADDRESS') ??
      (config.get('NODE_ENV') === 'production' ? '0.0.0.0' : '127.0.0.1'),
  );
}
void bootstrap();
