import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { HealthController, Readiness } from './health.controller';

describe('HealthController', () => {
  const query = jest.fn();
  const ping = jest.fn();
  const controller = new HealthController(
    new Readiness(
      { $queryRaw: query } as unknown as PrismaService,
      { client: { ping } } as unknown as RedisService,
    ),
  );

  beforeEach(() => {
    query.mockReset().mockResolvedValue([]);
    ping.mockReset().mockResolvedValue('PONG');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps liveness independent of PostgreSQL and Redis', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
    expect(query).not.toHaveBeenCalled();
    expect(ping).not.toHaveBeenCalled();
  });

  it('accepts an empty migrated database and healthy Redis', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      checks: { postgres: 'up', redis: 'up' },
    });
  });

  it('returns 503 without exposing database errors', async () => {
    query.mockRejectedValue(new Error('sensitive connection details'));
    await expect(controller.ready()).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'error',
        message: 'A required dependency is unavailable',
        checks: { postgres: 'down', redis: 'up' },
      },
    });
  });

  it('does not mistake an unexpected Redis reply for success', async () => {
    ping.mockResolvedValue('ERR');
    await expect(controller.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('bounds the total time when both probes hang', async () => {
    jest.useFakeTimers();
    query.mockReturnValue(new Promise(() => {}));
    ping.mockReturnValue(new Promise(() => {}));
    const result = expect(controller.ready()).rejects.toMatchObject({
      status: 503,
      response: { checks: { postgres: 'down', redis: 'down' } },
    });
    await jest.advanceTimersByTimeAsync(2_000);
    await result;
    expect(jest.getTimerCount()).toBe(0);
  });
});
