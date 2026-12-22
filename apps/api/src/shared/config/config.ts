import { z } from 'zod';
import { isIP } from 'node:net';

function isProxyAddress(value: string): boolean {
  const [address, prefix, ...extra] = value.split('/');
  const family = isIP(address ?? '');
  if (!family || extra.length) return false;
  if (prefix === undefined) return true;
  return /^\d+$/.test(prefix) && Number(prefix) > 0 && Number(prefix) <= (family === 4 ? 32 : 128);
}

function hasProtocol(value: string, protocols: string[]): boolean {
  try { return protocols.includes(new URL(value).protocol); } catch { return false; }
}

const urlWithProtocols = (protocols: string[]) => z.string().refine(
  (value) => hasProtocol(value, protocols), 'Invalid URL or connection protocol',
);
const optionalText = z.preprocess((value) => value === '' ? undefined : value, z.string().min(1).optional());

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HTTP_HOST: z.string().refine((value) => isIP(value) !== 0, 'HTTP_HOST must be an IP address').default('127.0.0.1'),
  TRUSTED_PROXIES: z.string().default('').transform((value) => value === '' ? [] : value.split(',').map((entry) => entry.trim()))
    .refine((addresses) => addresses.every(isProxyAddress), 'TRUSTED_PROXIES must contain explicit IP addresses or nonzero CIDR ranges'),
  WEB_ORIGIN: urlWithProtocols(['http:', 'https:']).refine(
    (value) => {
      try { return new URL(value).origin === value; } catch { return false; }
    }, 'WEB_ORIGIN must be an HTTP origin without a path',
  ),
  DATABASE_URL: urlWithProtocols(['postgres:', 'postgresql:']),
  REDIS_URL: urlWithProtocols(['redis:', 'rediss:']),
  SUPABASE_URL: optionalText,
  SUPABASE_ALLOW_DOCKER_HOST: z.enum(['true','false']).default('false'),
  CONTAINER_PRODUCTION: z.enum(['true','false']).default('false'),
  DB_ACCESS_MODE: z.enum(['host','authoring']).default('host'),
  SUPABASE_PUBLISHABLE_KEY: optionalText,
  WEB_AUTH_SECRET: z.preprocess((value) => value === '' ? undefined : value, z.string().min(32).max(512).optional()),
  OTTI_MODE: z.enum(['rules','local','remote']).default('rules'),
  OTTI_BASE_URL: optionalText,
  OTTI_MODEL: optionalText,
  OTTI_API_KEY: optionalText,
  OTTI_ALLOW_REMOTE_PROVIDER: z.enum(['true','false']).default('false'),
  META_ACCESS_TOKEN: optionalText,
  META_TENANT_ENCRYPTION_KEY: z.preprocess((value) => value === '' ? undefined : value, z.string().regex(/^[0-9a-f]{64}$/i).optional()),
  META_APP_SECRET: optionalText,
  META_APP_ID: z.preprocess((value) => value === '' ? undefined : value, z.string().regex(/^[0-9]{5,30}$/).optional()),
  META_VERIFY_TOKEN: optionalText,
  META_PHONE_NUMBER_ID: z.preprocess((value) => value === '' ? undefined : value, z.string().regex(/^[0-9]{5,30}$/).optional()),
  META_BUSINESS_ID: z.preprocess((value) => value === '' ? undefined : value, z.uuid().optional()),
  META_GRAPH_VERSION: z.preprocess((value) => value === '' ? undefined : value, z.string().regex(/^v[0-9]{1,3}\.[0-9]+$/).optional()),
  META_GRAPH_ORIGIN: z.string().default('https://graph.facebook.com'),
  BILLING_PROVIDER: z.enum(['disabled','mercadopago']).default('disabled'),
  BILLING_MP_ACCESS_TOKEN: optionalText,
  BILLING_MP_WEBHOOK_SECRET: optionalText,
  BILLING_ENFORCE: z.enum(['true','false']).default('false'),
  RATE_LIMIT_IP_LIMIT: z.coerce.number().int().min(1).max(100000).default(120),
  RATE_LIMIT_LOGIN_ACCOUNT_LIMIT: z.coerce.number().int().min(1).max(1000).default(5),
  RATE_LIMIT_USER_LIMIT: z.coerce.number().int().min(1).max(100000).default(60),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  RATE_LIMIT_PREFIX: z.string().regex(/^[a-zA-Z0-9:-]{1,64}$/).default('wa:rate'),
}).superRefine((config, context) => {
  if (config.OTTI_MODE!=='rules') {
    try {
      if (!config.OTTI_BASE_URL || !config.OTTI_MODEL) throw new Error();
      const url = new URL(config.OTTI_BASE_URL);
      const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
      if(url.username||url.password||url.search||url.hash||!/^\/v1\/?$/.test(url.pathname))throw new Error();
      if(config.OTTI_MODE==='local'&&(!local||!['http:','https:'].includes(url.protocol)))throw new Error();
      if(config.OTTI_MODE==='remote'&&(local||url.protocol!=='https:'||config.OTTI_ALLOW_REMOTE_PROVIDER!=='true'||!config.OTTI_API_KEY))throw new Error();
    } catch { context.addIssue({code:'custom',path:['OTTI_MODE'],message:'Invalid Otti model configuration'}); }
  }
  try {
    const origin = new URL(config.META_GRAPH_ORIGIN);
    const test = config.NODE_ENV === 'test' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) && origin.protocol === 'http:';
    if ((!test && origin.origin !== 'https://graph.facebook.com') || origin.origin !== config.META_GRAPH_ORIGIN) throw new Error();
  } catch { context.addIssue({ code: 'custom', path: ['META_GRAPH_ORIGIN'], message: 'Only official Meta origin or local test simulator is allowed' }); }
  if (config.BILLING_PROVIDER === 'mercadopago' && (!config.BILLING_MP_ACCESS_TOKEN || !config.BILLING_MP_WEBHOOK_SECRET || !config.WEB_ORIGIN.startsWith('https://'))) {
    context.addIssue({ code: 'custom', path: ['BILLING_PROVIDER'], message: 'Configure complete billing credentials and an HTTPS web origin' });
  }
  if (config.BILLING_ENFORCE === 'true' && config.BILLING_PROVIDER !== 'mercadopago') {
    context.addIssue({ code: 'custom', path: ['BILLING_ENFORCE'], message: 'Enable verified billing first' });
  }
  if (Boolean(config.SUPABASE_URL) !== Boolean(config.SUPABASE_PUBLISHABLE_KEY)) {
    context.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'Configure both Supabase variables' });
  }
  // The restricted container role currently supports local authoring only.
  if (config.DB_ACCESS_MODE === 'authoring') {
    const localAuth = !config.SUPABASE_URL || /^http:\/\/(127\.0\.0\.1|localhost|host\.docker\.internal)(:\d+)?\/?$/.test(config.SUPABASE_URL);
    const forbidden = [config.META_ACCESS_TOKEN, config.META_APP_SECRET, config.META_VERIFY_TOKEN, config.META_PHONE_NUMBER_ID,
      config.META_BUSINESS_ID, config.META_GRAPH_VERSION, config.META_APP_ID, config.META_TENANT_ENCRYPTION_KEY,
      config.BILLING_MP_ACCESS_TOKEN, config.BILLING_MP_WEBHOOK_SECRET, config.OTTI_API_KEY, config.OTTI_MODEL, config.OTTI_BASE_URL];
    if (!['development','test'].includes(config.NODE_ENV) || config.CONTAINER_PRODUCTION !== 'false'
      || config.BILLING_PROVIDER !== 'disabled' || config.BILLING_ENFORCE !== 'false' || config.OTTI_MODE !== 'rules'
      || config.OTTI_ALLOW_REMOTE_PROVIDER !== 'false' || forbidden.some(Boolean) || !localAuth) {
      context.addIssue({code:'custom',path:['DB_ACCESS_MODE'],message:'Authoring requires local auth, rules-only Otti and no external providers'});
    }
    try {
      const database = new URL(config.DATABASE_URL), redis = new URL(config.REDIS_URL), origin = new URL(config.WEB_ORIGIN);
      const loopback=['localhost','127.0.0.1','[::1]'];
      if (database.username !== 'wa_runtime' || ![...loopback,'postgres'].includes(database.hostname)
        || ![...loopback,'redis'].includes(redis.hostname) || !loopback.includes(origin.hostname)) throw Error();
    } catch { context.addIssue({code:'custom',path:['DATABASE_URL'],message:'Authoring requires local database, queue and browser origin with restricted runtime role'}); }
  }
  if (config.CONTAINER_PRODUCTION === 'true') {
    context.addIssue({code:'custom',path:['CONTAINER_PRODUCTION'],message:'Production is blocked pending scoped provider and worker database policies'});
  }
  if (config.DB_ACCESS_MODE !== 'authoring' && /^postgres(?:ql)?:\/\/wa_runtime(?::|@)/.test(config.DATABASE_URL)) {
    context.addIssue({code:'custom',path:['DB_ACCESS_MODE'],message:'Restricted runtime requires the authoring policy bundle'});
  }
  if (config.SUPABASE_URL) {
    try {
      const url = new URL(config.SUPABASE_URL);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || (config.NODE_ENV === 'development' && config.SUPABASE_ALLOW_DOCKER_HOST === 'true' && url.hostname === 'host.docker.internal');
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && config.NODE_ENV !== 'production')) throw new Error();
      if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error();
    } catch {
      context.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'Invalid Supabase origin' });
    }
  }
});

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(input: Record<string, unknown>): Environment {
  const result = environmentSchema.safeParse(input);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error('Invalid configuration: ' + keys.join(', '));
  }
  return result.data;
}
