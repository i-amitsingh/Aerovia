import { Injectable, Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { RedisService } from '../../infrastructure/redis/redis.service';

async function probe(check: () => Promise<boolean>): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), 2_000);
    });
    return (await Promise.race([check(), timedOut])) ? 'up' : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class Readiness {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}
  async check() {
    const [postgres, redis] = await Promise.all([
      probe(async () => {
        await this.prisma.$queryRaw`SELECT suspended,verification FROM users LIMIT 1`;
        return true;
      }),
      probe(async () => (await this.redis.client.ping()) === 'PONG'),
    ]);
    return { postgres, redis };
  }
}
@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly readiness: Readiness) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check the API process independently of its dependencies' })
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check PostgreSQL schema access and Redis connectivity' })
  @ApiServiceUnavailableResponse({ description: 'A dependency is unavailable' })
  async ready() {
    const checks = await this.readiness.check();
    const { postgres, redis } = checks;
    if (postgres === 'down' || redis === 'down') {
      throw new ServiceUnavailableException({
        status: 'error',
        message: 'A required dependency is unavailable',
        checks,
      });
    }
    return { status: 'ok', checks };
  }
}
