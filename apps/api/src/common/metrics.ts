import { Global, Module, Injectable } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { hostname } from 'node:os';

// Fixed buckets and status families keep memory bounded, including on unmatched paths.
@Injectable()
export class Metrics {
  private readonly buckets = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30].map((le) => ({
    le,
    count: 0,
  }));
  private readonly responses = { success: 0, client: 0, server: 0, aborted: 0 };
  private seconds = 0;
  private active = 0;
  private throttled = 0;
  pollFailures = 0;
  observe = (_req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    this.active++;
    res.once('close', () => {
      this.active--;
      const elapsed = (performance.now() - start) / 1000;
      this.seconds += elapsed;
      for (const b of this.buckets) if (elapsed <= b.le) b.count++;
      const status = !res.writableFinished
        ? 'aborted'
        : res.statusCode >= 500
          ? 'server'
          : res.statusCode >= 400
            ? 'client'
            : 'success';
      this.responses[status]++;
      if (res.statusCode === 429) this.throttled++;
    });
    next();
  };
  summary() {
    const total = Object.values(this.responses).reduce((n, v) => n + v, 0);
    return {
      instance: hostname(),
      uptime: Math.floor(process.uptime()),
      rss: process.memoryUsage().rss,
      total,
      active: this.active,
      meanMs: total ? Math.round((this.seconds * 1000) / total) : 0,
      throttled: this.throttled,
      pollFailures: this.pollFailures,
      ...this.responses,
    };
  }
  render() {
    const s = this.summary();
    const name = 'aerovia_http_duration_seconds';
    return [
      '# TYPE aerovia_http_requests_total counter',
      ...Object.entries(this.responses).map(
        ([k, v]) => 'aerovia_http_requests_total{outcome="' + k + '"} ' + v,
      ),
      '# TYPE ' + name + ' histogram',
      ...this.buckets.map((b) => name + '_bucket{le="' + b.le + '"} ' + b.count),
      name + '_bucket{le="+Inf"} ' + s.total,
      name + '_sum ' + this.seconds,
      name + '_count ' + s.total,
      'aerovia_http_active ' + s.active,
      'aerovia_http_throttled_total ' + s.throttled,
      'aerovia_poll_failures_total ' + s.pollFailures,
      'aerovia_process_rss_bytes ' + s.rss,
      'aerovia_uptime_seconds ' + s.uptime,
      '',
    ].join('\n');
  }
}

@Global()
@Module({ providers: [Metrics], exports: [Metrics] })
export class MetricsModule {}
