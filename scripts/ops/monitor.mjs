import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(new URL('../../apps/api/package.json', import.meta.url));
export const BACKLOG_SQL = `SELECT
  (SELECT count(*)::int FROM app.whatsapp_inbox WHERE state='pending'
    AND received_at < now() - interval '2 minutes') AS inbound_stalled,
  (SELECT count(*)::int FROM app.whatsapp_outbox WHERE state='pending'
    AND available_at < now() - interval '2 minutes') AS outbound_stalled,
  (SELECT count(*)::int FROM app.whatsapp_outbox WHERE state IN ('manual_review','failed') OR
    (state='sending' AND updated_at < now() - interval '2 minutes')) AS outbound_attention,
  (SELECT count(*)::int FROM app.operation_notifications WHERE delivery_state IN ('pending','retry')
    AND available_at < now() - interval '2 minutes') AS notifications_stalled,
  (SELECT count(*)::int FROM app.operation_notifications WHERE delivery_state IN ('manual_review','failed') OR
    (delivery_state='sending' AND updated_at < now() - interval '2 minutes')) AS notifications_attention`;

export function evaluate({ health, heartbeat, backlog, now = Date.now() }) {
  const timestamp = Number(heartbeat);
  const heartbeatOk = typeof heartbeat === 'string' && /^\d{10,16}$/.test(heartbeat) &&
    timestamp <= now + 5000 && now - timestamp <= 45000;
  const counters = ['inbound_stalled','outbound_stalled','outbound_attention','notifications_stalled','notifications_attention'];
  const backlogOk = backlog && counters.every(counter => Number.isInteger(backlog[counter]) && backlog[counter] === 0);
  return {
    status: health === true && heartbeatOk && backlogOk ? 'ok' : 'attention',
    api: health === true ? 'ok' : 'unavailable',
    worker: heartbeatOk ? 'ok' : 'unavailable',
    backlog: backlog ?? 'unavailable',
  };
}

async function monitor(env = process.env) {
  // URLs and passwords never become process arguments or log output.
  const url = new URL(env.OPS_HEALTH_URL ?? 'http://127.0.0.1:3001/health');
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) {
    throw new Error('Use HTTPS or local HTTP health URL without credentials');
  }
  if (!env.DATABASE_URL || !env.REDIS_URL) throw new Error('Set DATABASE_URL and REDIS_URL privately');
  const { Pool } = require('pg');
  const Redis = require('ioredis');
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1, connectionTimeoutMillis: 3000,
    query_timeout: 3000, options: '-c default_transaction_read_only=on' });
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null,
    connectTimeout: 3000, commandTimeout: 3000 });
  redis.on('error', () => {});
  try {
    const [api, worker, db] = await Promise.allSettled([
      (async () => {
        const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
        return response.ok && (await response.json()).status === 'ok';
      })(),
      (async () => { await redis.connect(); return redis.get('wa:ops:system-worker'); })(),
      (async () => (await pool.query(BACKLOG_SQL)).rows[0])(),
    ]);
    const result = evaluate({
      health: api.status === 'fulfilled' && api.value,
      heartbeat: worker.status === 'fulfilled' ? worker.value : null,
      backlog: db.status === 'fulfilled' ? db.value : null,
    });
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), ...result }));
    return result.status === 'ok' ? 0 : 1;
  } finally { redis.disconnect(); await pool.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  monitor().then(code => { process.exitCode = code; }).catch(() => {
    console.error('Monitor could not run. Check private configuration and connectivity.');
    process.exitCode = 2;
  });
}
