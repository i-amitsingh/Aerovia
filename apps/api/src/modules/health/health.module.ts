import { Module } from '@nestjs/common';
import { HealthController, Readiness } from './health.controller';

@Module({
  providers: [Readiness],
  exports: [Readiness],
  controllers: [HealthController],
})
export class HealthModule {}
