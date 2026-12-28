import type { CheckSample } from '../shared/diagnostics';
import type { Service } from '../shared/launch';
import type { RuntimeView } from '../shared/types';
import { listening } from './launch';

export class HealthMonitor {
  private checks = new Map<
    string,
    { samples: CheckSample[]; failures: number; lastGood?: number; reason?: string; since?: number }
  >();
  stats(id: string) {
    if (!this.checks.has(id)) this.checks.set(id, { samples: [], failures: 0 });
    return this.checks.get(id)!;
  }

  forget(id: string) {
    this.checks.delete(id);
  }
  async measure(r: RuntimeView, service?: Service) {
    if (!service?.port || service.check === 'off' || !r.pid) {
      r.health = undefined;
      return true;
    }
    const pid = r.pid;
    const start = Date.now();
    const ok = await listening(service.port, service.check === 'http' ? service.path : undefined);
    if (r.pid !== pid) return false;
    const stats = this.stats(r.id);
    const time = Date.now();
    stats.samples.push({ time, ms: time - start, ok });
    if (stats.samples.length > 60) stats.samples.shift();
    if (ok) stats.lastGood = time;
    else stats.failures++;
    r.health = ok ? 'healthy' : 'unhealthy';
    return ok;
  }
}
