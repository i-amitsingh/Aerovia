import { Metrics } from '../../common/metrics';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import type { RedisService } from '../../infrastructure/redis/redis.service';
import { PaymentsController } from './payments';

jest.mock('./documents', () => ({}));
describe('Payment worker coordination', () => {
  it('admits one worker and skips database work while the shared lease is held', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const db = {
      booking: { updateMany, findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const client = {
      set: jest.fn().mockResolvedValueOnce('OK').mockResolvedValue(null),
      get: jest.fn(),
      eval: jest.fn(),
    };
    const redis = { client } as unknown as RedisService;
    const metrics = new Metrics();
    const workers = [
      new PaymentsController(db, redis, metrics),
      new PaymentsController(db, redis, metrics),
    ];
    await Promise.all(workers.map((worker) => worker.poll()));
    expect(client.set).toHaveBeenCalledTimes(2);
    expect(client.set).toHaveBeenCalledWith(
      'aerovia:poll:lease',
      expect.any(String),
      'EX',
      55,
      'NX',
    );
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(metrics.pollFailures).toBe(0);
  });
});
