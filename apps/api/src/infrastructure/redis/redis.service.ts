import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      connectTimeout: 1_500,
      commandTimeout: 1_500,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    });

    const logger = new Logger(RedisService.name);
    let unavailable = false;
    this.client.on('error', () => {
      if (!unavailable) logger.warn('Redis unavailable, reconnecting');
      unavailable = true;
    });
    this.client.on('ready', () => {
      if (unavailable) logger.log('Redis reconnected');
      unavailable = false;
    });
  }

  onModuleDestroy() {
    this.client.disconnect();
  }
}
