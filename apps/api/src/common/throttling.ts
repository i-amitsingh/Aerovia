import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { RedisService } from '../infrastructure/redis/redis.service';

// All configured routes use a fixed window and unblock when the window expires.
// Increment and set expiry atomically so a failed request cannot leave a permanent block.
const increment = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then redis.call("PEXPIRE", KEYS[1], ARGV[1]) end
  return {count, redis.call("PTTL", KEYS[1])}
`;

@Injectable()
export class RedisThrottleStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisService) {}

  async increment(key: string, ttl: number, limit: number) {
    try {
      const [totalHits, remaining] = (await this.redis.client.eval(
        increment,
        1,
        'aerovia:rate:' + key,
        ttl,
      )) as [number, number];
      const timeToExpire = Math.ceil(remaining / 1000);
      const isBlocked = totalHits > limit;
      return {
        totalHits,
        timeToExpire,
        isBlocked,
        timeToBlockExpire: isBlocked ? timeToExpire : 0,
      };
    } catch {
      throw new ServiceUnavailableException('Please try again shortly.');
    }
  }
}
