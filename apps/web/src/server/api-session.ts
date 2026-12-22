import 'server-only';
import { NextRequest, NextResponse } from 'next/server';

const accessCookie = 'wa-access';
const refreshCookie = 'wa-refresh';
const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' };
type Session = { access_token: string; refresh_token: string; expires_in: number };
type BusinessPath = '/identity/me' | '/businesses' | `/businesses/${string}` | '/commercial/purchase-requests';
type AuthenticatedMethod = 'GET' | 'POST' | 'PATCH';
class InvalidRequest extends Error {}

function configuration() {
  const origin = process.env.WEB_ORIGIN ?? (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');
  const internal = process.env.API_INTERNAL_URL ?? (process.env.NODE_ENV === 'production' ? '' : 'http://127.0.0.1:3001');
  const api = new URL(internal);
  const web = new URL(origin);
  if (!['http:', 'https:'].includes(api.protocol) || api.origin !== internal
    || !['http:', 'https:'].includes(web.protocol) || web.origin !== origin) throw new Error('Invalid server configuration');
  const secret = process.env.WEB_AUTH_SECRET;
  if (!secret) throw new Error('Missing web authentication configuration');
  return { api: api.origin, origin, secret };
}

export function reply(body: unknown, status = 200): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Pragma', 'no-cache');
  return response;
}

function clear(response: NextResponse): NextResponse {
  for (const name of [accessCookie, refreshCookie]) response.cookies.set(name, '', { ...cookieOptions, maxAge: 0 });
  return response;
}

function store(response: NextResponse, value: Session): NextResponse {
  response.cookies.set(accessCookie, value.access_token, { ...cookieOptions, maxAge: value.expires_in });
  response.cookies.set(refreshCookie, value.refresh_token, { ...cookieOptions, maxAge: 30 * 24 * 60 * 60 });
  return response;
}

function session(value: unknown): Session {
  const result = value as Partial<Session> | null;
  if (!result || typeof result.access_token !== 'string' || !result.access_token || result.access_token.length > 3800
    || typeof result.refresh_token !== 'string' || !result.refresh_token || result.refresh_token.length > 3800
    || typeof result.expires_in !== 'number' || !Number.isInteger(result.expires_in) || result.expires_in <= 0) throw new Error('Invalid upstream session');
  return result as Session;
}

function checkOrigin(request: NextRequest, mutate: boolean): NextResponse | undefined {
  const origin = request.headers.get('origin');
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin !== null && origin !== configuration().origin)
    || (mutate && (origin === null || request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'))) {
    return reply({ message: 'Request origin is not allowed' }, 403);
  }
}

async function json(request: NextRequest, limit = 16384): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new InvalidRequest();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > limit) { await reader.cancel(); throw new InvalidRequest(); }
    chunks.push(chunk.value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new InvalidRequest(); }
}

async function upstream(path: string, method: AuthenticatedMethod, body?: unknown, token?: string): Promise<Response> {
  const config = configuration();
  return fetch(config.api + path, {
    method, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(path.endsWith('/otti/propose') ? 25000 : 10000),
    headers: {
      'Content-Type': 'application/json',
      ...(path.startsWith('/auth/web/') ? { 'X-Web-Auth-Key': config.secret } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function failure(response: Response): NextResponse {
  const status = [400, 401, 403, 404, 409, 429].includes(response.status) ? response.status : 503;
  const messages: Record<number, string> = {
    400: 'Invalid request', 401: 'Invalid or expired session', 403: 'Access denied',
    404: 'Requested resource not found', 409: 'Request conflicts with current data', 429: 'Too many requests; try again later',
  };
  const result = reply({ message: messages[status] ?? 'Service is temporarily unavailable' }, status);
  const retry = response.headers.get('retry-after');
  if (retry && /^\d+$/.test(retry)) result.headers.set('Retry-After', retry);
  return result;
}

async function renew(request: NextRequest): Promise<Session | Response> {
  const refresh = request.cookies.get(refreshCookie)?.value;
  if (!refresh) return new Response(null, { status: 401 });
  const response = await upstream('/auth/web/refresh', 'POST', { refresh_token: refresh });
  return response.ok ? session(await response.json()) : response;
}

export async function login(request: NextRequest): Promise<NextResponse> {
  try {
    const rejected = checkOrigin(request, true);
    if (rejected) return rejected;
    const response = await upstream('/auth/web/login', 'POST', await json(request));
    if (!response.ok) return clear(failure(response));
    return store(reply({ authenticated: true }), session(await response.json()));
  } catch (error) {
    return reply({ message: error instanceof InvalidRequest ? 'Invalid JSON request' : 'Service is temporarily unavailable' }, error instanceof InvalidRequest ? 400 : 503);
  }
}

export async function recover(request: NextRequest, action: 'request' | 'complete'): Promise<NextResponse> {
  try {
    const rejected = checkOrigin(request, true);
    if (rejected) return rejected;
    const response = await upstream('/auth/web/recover/' + action, 'POST', await json(request));
    if (!response.ok) return failure(response);
    // Upstream recovery responses are deliberately not forwarded: recovery never exposes a session.
    return action === 'complete'
      ? clear(reply({ status: 'password_updated', authenticated: false }))
      : reply({ status: 'recovery_requested' });
  } catch (error) {
    return reply({ message: error instanceof InvalidRequest ? 'Invalid JSON request' : 'Service is temporarily unavailable' }, error instanceof InvalidRequest ? 400 : 503);
  }
}

export async function logout(request: NextRequest): Promise<NextResponse> {
  try {
    const rejected = checkOrigin(request, true);
    if (rejected) return rejected;
  } catch {
    return reply({ message: 'Service is temporarily unavailable' }, 503);
  }
  const signedOut = (status = 200) => clear(reply({
    authenticated: false,
    ...(status === 200 ? {} : { message: 'Signed out locally; remote session revocation could not be confirmed' }),
  }, status));
  const revocationFailure = (response: Response) => {
    const failed = failure(response);
    const result = signedOut(failed.status);
    const retry = failed.headers.get('retry-after');
    if (retry) result.headers.set('Retry-After', retry);
    return result;
  };
  try {
    let token = request.cookies.get(accessCookie)?.value;
    if (!token && request.cookies.has(refreshCookie)) {
      const refreshed = await renew(request);
      if (refreshed instanceof Response) return refreshed.status === 401 ? signedOut() : revocationFailure(refreshed);
      token = refreshed.access_token;
    }
    if (token) {
      let response = await upstream('/auth/web/logout', 'POST', { access_token: token });
      if (response.status === 401 && request.cookies.has(refreshCookie)) {
        const refreshed = await renew(request);
        if (refreshed instanceof Response) return refreshed.status === 401 ? signedOut() : revocationFailure(refreshed);
        response = await upstream('/auth/web/logout', 'POST', { access_token: refreshed.access_token });
      }
      if (!response.ok && response.status !== 401) return revocationFailure(response);
    }
    return signedOut();
  } catch {
    return signedOut(503);
  }
}

export async function businesses(request: NextRequest, path: BusinessPath, method: 'GET' | 'POST'): Promise<NextResponse> {
  return authenticatedRequest(request, path, method);
}

export async function whatsapp(request: NextRequest, businessId: string, method: 'GET' | 'POST'): Promise<NextResponse> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId)) {
    return reply({ message: 'Invalid business identifier' }, 400);
  }
  return authenticatedRequest(request, `/businesses/${businessId}/whatsapp`, method, true);
}

export async function flows(request: NextRequest, path: string, method: AuthenticatedMethod): Promise<NextResponse> {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
  const collection = new RegExp(`^/businesses/${uuid}/flows$`, 'i');
  const item = new RegExp(`^/businesses/${uuid}/flows/${uuid}$`, 'i');
  const publish = new RegExp(`^/businesses/${uuid}/flows/${uuid}/publish$`, 'i');
  const version = new RegExp(`^/businesses/${uuid}/flows/${uuid}/versions/[1-9][0-9]{0,8}$`, 'i');
  if (!((collection.test(path) && (method === 'GET' || method === 'POST'))
    || (item.test(path) && (method === 'GET' || method === 'PATCH'))
    || (publish.test(path) && method === 'POST') || (version.test(path) && method === 'GET'))) {
    return reply({ message: 'Invalid flow request' }, 400);
  }
  return authenticatedRequest(request, path, method, true);
}

export async function otti(request:NextRequest,businessId:string):Promise<NextResponse> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId)) return reply({message:'Invalid business'},400);
  return authenticatedRequest(request,'/businesses/'+businessId+'/otti/propose','POST',true);
}

export async function billing(request:NextRequest,businessId:string,action:'status'|'checkout'|'cancel'|'refresh',method:'GET'|'POST'):Promise<NextResponse> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId) ||
    (action==='status' ? method!=='GET' : method!=='POST')) return reply({message:'Invalid billing request'},400);
  const path = '/businesses/'+businessId+'/billing'+(action==='status'?'':'/'+action);
  return authenticatedRequest(request,path,method,true);
}

export async function operations(request: NextRequest, path: string, method: 'GET' | 'POST'): Promise<NextResponse> {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
  const base = '/businesses/' + uuid + '/operations';
  if (!(method === 'GET' && new RegExp('^' + base + '(?:/conversations/[0-9]{5,20})?$','i').test(path))
    && !(method === 'POST' && new RegExp('^' + base + '/actions$','i').test(path))) return reply({message:'Invalid operations request'},400);
  return authenticatedRequest(request,path,method,true);
}

async function authenticatedRequest(request: NextRequest, path: string, method: AuthenticatedMethod, flowPath = false): Promise<NextResponse> {
  let refreshed: Session | undefined;
  try {
    const rejected = checkOrigin(request, method !== 'GET');
    if (rejected) return rejected;
    if (!flowPath && path !== '/identity/me' && path !== '/businesses' && path !== '/commercial/purchase-requests' && !/^\/businesses\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(path)) return reply({ message: 'Invalid business identifier' }, 400);
    const body = method !== 'GET' ? await json(request, flowPath ? 65536 : 16384) : undefined;
    let token = request.cookies.get(accessCookie)?.value;
    if (!token) {
      const renewal = await renew(request);
      if (renewal instanceof Response) return renewal.status === 401 ? clear(failure(renewal)) : failure(renewal);
      refreshed = renewal;
      token = renewal.access_token;
    }
    let response = await upstream(path, method, body, token);
    if (response.status === 401 && !refreshed) {
      const renewal = await renew(request);
      if (renewal instanceof Response) return renewal.status === 401 ? clear(failure(renewal)) : failure(renewal);
      refreshed = renewal;
      response = await upstream(path, method, body, renewal.access_token);
    }
    const result = response.ok ? reply(await response.json(), response.status) : failure(response);
    if (response.status === 401) return clear(result);
    return refreshed ? store(result, refreshed) : result;
  } catch (error) {
    const response = reply({ message: error instanceof InvalidRequest ? 'Invalid JSON request' : 'Service is temporarily unavailable' }, error instanceof InvalidRequest ? 400 : 503);
    return refreshed ? store(response, refreshed) : response;
  }
}

export async function publicRequest(request: NextRequest, action: 'signup' | 'leads' | 'plans'): Promise<NextResponse> {
  try {
    const mutate = action !== 'plans';
    const rejected = checkOrigin(request, mutate);
    if (rejected) return rejected;
    const path = action === 'signup' ? '/auth/web/signup' : '/commercial/' + action;
    const response = await upstream(path, mutate ? 'POST' : 'GET', mutate ? await json(request) : undefined);
    if (!response.ok) return failure(response);
    if (action === 'signup') return reply({ status: 'signup_requested' });
    return reply(await response.json(), response.status);
  } catch (error) {
    return reply({ message: error instanceof InvalidRequest ? 'Invalid JSON request' : 'Service is temporarily unavailable' }, error instanceof InvalidRequest ? 400 : 503);
  }
}
