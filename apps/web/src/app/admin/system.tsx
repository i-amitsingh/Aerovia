import { useQuery } from '@tanstack/react-query';
import { api } from '@/components/commercial';

type Summary = {
  checks: { postgres: string; redis: string };
  instance: string;
  uptime: number;
  rss: number;
  total: number;
  active: number;
  meanMs: number;
  throttled: number;
  pollFailures: number;
  server: number;
  client: number;
  aborted: number;
};
export function System() {
  const stats = useQuery({
    queryKey: ['system'],
    queryFn: () => api<Summary>('admin/system'),
    refetchInterval: 15000,
  });
  const health = stats;
  const s = stats.data;
  return (
    <section>
      <div className="flex justify-between flex-wrap gap-2 mb-4 items-center">
        <h2>System health</h2>
        <small>Refreshes every 15 seconds</small>
      </div>
      <article aria-live="polite">
        {health.isError ? (
          <p role="alert">Readiness check failed. Check API connectivity, PostgreSQL and Redis.</p>
        ) : health.data ? (
          <div
            className={
              'flex flex-wrap gap-6 font-bold ' +
              (Object.values(health.data.checks).includes('down')
                ? 'text-red-700'
                : 'text-emerald-800')
            }
          >
            <span>API connected</span>
            <span>PostgreSQL · {health.data.checks.postgres}</span>
            <span>Redis · {health.data.checks.redis}</span>
          </div>
        ) : (
          'Checking services…'
        )}
      </article>
      {stats.error ? (
        <p role="alert">Unable to load protected metrics. Check your connection and sign-in.</p>
      ) : (
        s && (
          <>
            <h2 className="pt-5">API instance · {s.instance}</h2>
            <small>
              Since this process started · {Math.floor(s.uptime / 60)} min uptime · Last sampled{' '}
              {new Date(stats.dataUpdatedAt).toLocaleTimeString('en-IN')}
            </small>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
              {Object.entries({
                'Requests completed or closed': s.total,
                'In flight': s.active,
                'Mean response time': s.meanMs + ' ms',
                'Server errors': s.server,
                'Client errors': s.client,
                'Rate limited': s.throttled,
                'Interrupted requests': s.aborted,
                'Payment poll failures': s.pollFailures,
                'Resident memory': Math.round(s.rss / 1048576) + ' MB',
              }).map(([label, v]) => (
                <article key={label}>
                  <small>{label}</small>
                  <strong className="block text-2xl mt-2">{v}</strong>
                </article>
              ))}
            </div>
            <p>
              Counts exclude health checks and metrics scrapes. Different replicas can serve
              consecutive samples.
            </p>
          </>
        )
      )}
    </section>
  );
}
