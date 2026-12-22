import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

test('merchant cookies survive reload, renew, isolate businesses and clear on logout', { timeout: 30000 }, async (t) => {
  const key = randomUUID();
  const plans = [
    { id: 'basic', name: 'Basic', price: 59000, currency: 'COP', interval: 'month' },
    { id: 'pro', name: 'Pro', price: 89000, currency: 'COP', interval: 'month' },
  ];
  let checkoutPlan;
  const businesses = new Map();
  const flows = new Map();
  const profiles = new Map();
  const current = new Map();
  const sessions = new Map();
  let renewals = 0;
  let logouts = 0;
  let recoveryRequests = 0;
  let recoveryCompletions = 0;
  const recoveryToken = randomUUID();
  let recoveryConsumed = false;
  function issue(email) {
    const access_token = randomUUID();
    const refresh_token = randomUUID();
    sessions.set(refresh_token, email);
    current.set(access_token, email);
    return { access_token, refresh_token, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer' };
  }

  const api = createServer(async (req, res) => {
    const send = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === '/commercial/plans') return send(200, { plans, checkoutAvailable: false });
    if (req.url === '/commercial/leads') return send(201, { status: 'received' });
    if (req.url.startsWith('/auth/web/')) {
      if (req.headers['x-web-auth-key'] !== key) return send(403, {});
      if (req.url === '/auth/web/signup') return send(200, { status: 'signup_requested', access_token: 'must-not-leak', refresh_token: 'must-not-leak' });
      if (req.url === '/auth/web/recover/request') {
        recoveryRequests++;
        if (body.email === 'limited@example.invalid') {
          res.setHeader('Retry-After', '7');
          return send(429, { message: 'private provider details' });
        }
        if (body.email === 'outage@example.invalid') return send(503, { message: 'private provider details' });
        return send(200, { status: 'recovery_requested' });
      }
      if (req.url === '/auth/web/recover/complete') {
        recoveryCompletions++;
        if (body.token_hash !== recoveryToken || recoveryConsumed) return send(401, { message: 'private token details' });
        if (body.password !== 'new fixture password') return send(400, {});
        recoveryConsumed = true;
        return send(200, { status: 'password_updated', access_token: 'must-not-leak', refresh_token: 'must-not-leak' });
      }
      if (req.url.endsWith('/login')) return send(200, issue(body.email));
      if (req.url.endsWith('/refresh')) {
        const email = sessions.get(body.refresh_token);
        if (!email) return send(401, {});
        renewals++;
        sessions.delete(body.refresh_token);
        return send(200, issue(email));
      }
      if (req.url.endsWith('/logout')) {
        if (!current.has(body.access_token)) return send(401, {});
        logouts++;
        return send(200, { status: 'signed_out' });
      }
    }
    const email = current.get(req.headers.authorization?.slice(7));
    if (!email) return send(401, {});
    if (req.url === '/commercial/purchase-requests') return send(201, { status: 'pending_contact' });
    if (req.url === '/identity/me') {
      if (!profiles.has(email)) profiles.set(email, randomUUID());
      return send(200, { id: profiles.get(email) });
    }
    const owned = businesses.get(email) ?? [];
    if (req.url === '/businesses' && req.method === 'POST') {
      const business = { id: randomUUID(), name: body.name, role: 'owner' };
      businesses.set(email, [...owned, business]);
      return send(201, business);
    }
    if (req.url === '/businesses') return send(200, owned);
    const ottiRoute = /^\/businesses\/([^/]+)\/otti\/propose$/.exec(req.url);
    if(ottiRoute){
      if(!owned.some(business=>business.id===ottiRoute[1]))return send(404,{});
      return send(200,{kind:'clarification',source:'rules',message:'Review before saving',questions:['What options?'],references:[],requiresReview:true});
    }
    const billingRoute = /^\/businesses\/([^/]+)\/billing(?:\/(checkout|cancel|refresh))?$/.exec(req.url);
    if (billingRoute) {
      if (!owned.some(business => business.id === billingRoute[1])) return send(404, {});
      if (billingRoute[2] === 'checkout') checkoutPlan = body.plan;
      return send(200, { plans, plan:plans[0],checkoutAvailable:false,canManage:true,subscription:null });
    }
    const operationsRoute = new RegExp('^/businesses/([^/]+)/operations(?:/(actions|conversations)(?:/([0-9]+))?)?$').exec(req.url);
    if (operationsRoute) {
      if (!owned.some(business => business.id === operationsRoute[1])) return send(404, {});
      if (operationsRoute[2] === 'actions') return send(200, {status:'ok', action:body});
      if (operationsRoute[2] === 'conversations') return send(200, {messages:[{id:'inbound',direction:'inbound',text:'Hello',state:'processed'}]});
      return send(200,{orders:[],conversations:[],notifications:[],deliveries:[]});
    }
    const channelRoute = /^\/businesses\/([^/]+)\/whatsapp$/.exec(req.url);
    if (channelRoute) {
      if (!owned.some(business => business.id === channelRoute[1])) return send(404, {});
      return send(req.method === 'POST' ? 201 : 200, {
        channel: req.method === 'POST' ? { phoneNumberId: '123456', flowId: body.flowId, version: body.version, status: 'configured' } : null,
        configuration: { ready: true, missing: [] }, webhookPath: '/webhooks/whatsapp',
      });
    }
    const flowRoute = /^\/businesses\/([^/]+)\/flows(?:\/([^/]+))?(?:\/(publish|versions)\/?([0-9]+)?)?$/.exec(req.url);
    if (flowRoute) {
      const [, businessId, flowId, action, versionNumber] = flowRoute;
      if (!owned.some(business => business.id === businessId)) return send(404, {});
      const records = flows.get(businessId) ?? [];
      if (!flowId) {
        if (req.method === 'GET') return send(200, { flows: records });
        const flow = { id: randomUUID(), businessId, name: body.name, steps: [], revision: 1 };
        flows.set(businessId, [...records, flow]);
        return send(201, { flow });
      }
      const flow = records.find(record => record.id === flowId);
      if (!flow) return send(404, {});
      if (action === 'versions') return send(200, { version: { number: Number(versionNumber), steps: [] } });
      if (req.method === 'GET') return send(200, { flow });
      if (body.expectedRevision !== flow.revision) return send(409, {});
      if (action === 'publish') return send(201, { version: { number: 1, steps: flow.steps } });
      Object.assign(flow, { name: body.name, steps: body.steps, revision: flow.revision + 1 });
      return send(200, { flow });
    }
    const business = owned.find((row) => req.url === '/businesses/' + row.id);
    return send(business ? 200 : 404, business ?? {});
  });
  const apiPort = await listen(api);
  t.after(() => { api.closeAllConnections(); return new Promise((done) => api.close(done)); });
  const reservation = createServer();
  const port = await listen(reservation);
  await new Promise((done) => reservation.close(done));
  const origin = 'http://127.0.0.1:' + port;
  const web = spawn(process.execPath, ['.next/standalone/apps/web/server.js'], {
    env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(port),
      API_INTERNAL_URL: 'http://127.0.0.1:' + apiPort, WEB_AUTH_SECRET: key, WEB_ORIGIN: origin },
    stdio: 'inherit',
  });
  t.after(async () => {
    if (web.exitCode === null && web.signalCode === null) {
      const exit = once(web, 'exit');
      web.kill();
      await exit;
    }
  });
  for (let i = 0; ; i++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* Server is starting. */ }
    assert(i < 50, 'web did not become ready');
    await delay(100);
  }

  const home = await (await fetch(origin)).text();
  assert.match(home, /Que ningún pedido se pierda/);
  assert.match(home, /"@type":"WebApplication"/);
  const canonical = home.match(/rel="canonical" href="([^"]+)"/)?.[1];
  assert.ok(canonical);
  assert.equal(new URL(canonical).href, origin + '/');
  assert.ok((await (await fetch(origin + '/robots.txt')).text()).includes(origin + '/sitemap.xml'));
  assert.ok((await (await fetch(origin + '/sitemap.xml')).text()).includes('<loc>' + origin + '/</loc>'));
  assert.match(await (await fetch(origin + '/operations')).text(), /noindex/);
  assert.match(home, /Ottervia/);
  assert.match(home, /aria-label="Ottervia"/);
  assert(!home.includes("Whattsapp Automatization"));

  function browser() {
    const jar = new Map();
    return async (path, body, source = origin, method = body === undefined ? 'GET' : 'POST') => {
      const response = await fetch(origin + '/api/' + path, {
        method,
        headers: { Origin: source, 'Content-Type': 'application/json', Cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0];
        const at = pair.indexOf('=');
        const name = pair.slice(0, at);
        if (pair.slice(at + 1) && !/Max-Age=0/i.test(cookie)) {
          assert.match(cookie, /HttpOnly/i);
          assert.match(cookie, /Secure/i);
          jar.set(name, pair.slice(at + 1));
        } else jar.delete(name);
      }
      return response;
    };
  }
  const alice = browser(), bob = browser();
  const visitor = browser();
  assert.equal((await visitor('session/signup', {}, 'https://unrelated.invalid')).status, 403);
  const signup = await visitor('session/signup', { email: 'new@example.invalid', password: 'fixture password' });
  assert.equal(signup.status, 200);
  assert.deepEqual(await signup.json(), { status: 'signup_requested' });
  assert.equal(signup.headers.getSetCookie().length, 0);
  assert.equal((await visitor('commercial/leads', {}, 'https://unrelated.invalid')).status, 403);
  const lead = await visitor('commercial/leads', { email: 'visitor@example.invalid', consent: true });
  assert.equal(lead.status, 201);
  assert.equal(lead.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await lead.json(), { status: 'received' });
  const catalog = await visitor('commercial/plans');
  assert.equal(catalog.status, 200);
  assert.deepEqual((await catalog.json()).plans, plans);
  assert.equal((await visitor('commercial/purchase-requests', { plan: 'basic', email: 'visitor@example.invalid', consent: true })).status, 401);
  assert.equal((await alice('session')).status, 401);
  for (const [client, email] of [[alice, 'alice@example.invalid'], [bob, 'bob@example.invalid']]) {
    const login = await client('session/login', { email, password: 'fixture password' });
    assert(login.ok, 'login status ' + login.status);
    assert.doesNotMatch(await login.text(), /access_token|refresh_token/);
    const identity = await client('session');
    assert.equal(identity.status, 200);
    assert.equal((await identity.json()).id, profiles.get(email));
    assert.equal(identity.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await (await client('businesses')).json(), []);
  }
  assert.equal((await alice('businesses', { name: 'Unexpected' }, 'https://unrelated.invalid')).status, 403);
  const purchase = await alice('commercial/purchase-requests', { plan: 'pro', email: 'alice@example.invalid', consent: true });
  assert.equal(purchase.status, 201);
  assert.deepEqual(await purchase.json(), { status: 'pending_contact' });
  const created = await alice('businesses', { name: 'Pilot shop' });
  assert(created.ok);
  const { id } = await created.json();
  const flowPath = 'businesses/' + id + '/flows';
  const ottiPath = 'businesses/' + id + '/otti/propose';
  const ottiPrompt = {prompt:'Create a clothing flow',language:'en'};
  assert.equal((await visitor(ottiPath,ottiPrompt)).status,401);
  assert.equal((await bob(ottiPath,ottiPrompt)).status,404);
  assert.equal((await alice(ottiPath,ottiPrompt,'https://unrelated.invalid')).status,403);
  const otti=await alice(ottiPath,ottiPrompt);
  assert.equal(otti.status,200);
  assert.equal((await otti.json()).requiresReview,true);
  const billingPath='businesses/'+id+'/billing';
  assert.equal((await visitor(billingPath)).status,401);
  assert.equal((await bob(billingPath)).status,404);
  assert.equal((await alice(billingPath)).status,200);
  assert.equal((await alice(billingPath+'/checkout',{},'https://unrelated.invalid')).status,403);
  assert.equal((await bob(billingPath+'/checkout',{plan:'pro'})).status,404);
  assert.equal(checkoutPlan, undefined);
  assert.ok((await alice(billingPath+'/checkout',{plan:'pro'})).ok);
  assert.equal(checkoutPlan, 'pro');
  assert.equal((await alice(billingPath+'/unexpected',{})).status,400);
  const operationsPath='businesses/'+id+'/operations';
  assert.equal((await visitor(operationsPath)).status,401);
  assert.equal((await bob(operationsPath)).status,404);
  const operations=await alice(operationsPath);
  assert.equal(operations.status,200);
  assert.equal(operations.headers.get('cache-control'),'no-store');
  assert.deepEqual(await operations.json(),{orders:[],conversations:[],notifications:[],deliveries:[]});
  assert.equal((await alice(operationsPath+'/actions',{type:'pause',sender:'573001234567'},'https://unrelated.invalid')).status,403);
  const action=await alice(operationsPath+'/actions',{type:'pause',sender:'573001234567'});
  assert.equal(action.status,200);
  assert.equal((await action.json()).action.type,'pause');
  assert.equal((await alice(operationsPath+'/conversations/573001234567')).status,200);
  assert.equal((await bob(operationsPath+'/actions',{type:'resume',sender:'573001234567'})).status,404);
  assert.equal((await alice(operationsPath+'/conversations/invalid')).status,400);
  const channelPath = 'businesses/' + id + '/whatsapp';
  assert.equal((await visitor(channelPath)).status, 401);
  assert.equal((await bob(channelPath)).status, 404);
  assert.equal((await alice(channelPath, {}, 'https://unrelated.invalid')).status, 403);
  const channelStatus = await alice(channelPath);
  assert.equal(channelStatus.status, 200);
  assert.equal(channelStatus.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await channelStatus.json()).configuration, { ready: true, missing: [] });
  assert.equal((await visitor(flowPath)).status, 401);
  assert.equal((await bob(flowPath)).status, 404);
  assert.equal((await alice(flowPath, { name: 'Menu' }, 'https://unrelated.invalid')).status, 403);
  const createFlow = await alice(flowPath, { name: 'Menu' });
  assert.equal(createFlow.status, 201);
  const { flow } = await createFlow.json();
  const channelSaved = await alice(channelPath, { flowId: flow.id, version: 1 });
  assert.equal(channelSaved.status, 201);
  assert.doesNotMatch(await channelSaved.text(), /access_token|app_secret|verify_token/);
  const itemPath = flowPath + '/' + flow.id;
  assert.equal((await alice(itemPath, {}, 'https://unrelated.invalid', 'PATCH')).status, 403);
  assert.equal((await alice(itemPath, { name: 'x'.repeat(70000) }, origin, 'PATCH')).status, 400);
  const saved = await alice(itemPath, { name: 'Saved menu', steps: [], expectedRevision: 1 }, origin, 'PATCH');
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).flow.revision, 2);
  assert.equal((await alice(itemPath, { name: 'Stale', steps: [], expectedRevision: 1 }, origin, 'PATCH')).status, 409);
  const persisted = await alice(itemPath);
  assert.equal(persisted.headers.get('cache-control'), 'no-store');
  assert.equal((await persisted.json()).flow.name, 'Saved menu');
  assert.equal((await alice(itemPath + '/publish', { expectedRevision: 2 })).status, 201);
  assert.equal((await alice(itemPath + '/versions/1')).status, 200);
  assert.equal((await bob(itemPath)).status, 404);
  assert.equal((await alice(flowPath + '/invalid-id')).status, 400);
  current.clear();
  assert.equal((await (await alice('businesses/' + id)).json()).name, 'Pilot shop');
  assert.equal(renewals, 1);
  assert.equal((await bob('businesses/' + id)).status, 404);
  assert.deepEqual(await (await bob('businesses')).json(), []);
  current.clear();
  assert((await alice('session/logout', {})).ok);
  assert.equal(renewals, 3);
  assert.equal(logouts, 1);
  assert.equal((await alice('businesses')).status, 401);

  const recovering = browser();
  assert((await recovering('session/login', { email: 'recovering@example.invalid', password: 'fixture password' })).ok);
  for (const action of ['request', 'complete']) {
    const rejected = await recovering('session/recovery/' + action, {}, 'https://unrelated.invalid');
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.getSetCookie().length, 0);
  }
  assert.equal(recoveryRequests, 0);
  assert.equal(recoveryCompletions, 0);
  const known = await recovering('session/recovery/request', { email: 'recovering@example.invalid' });
  const unknown = await recovering('session/recovery/request', { email: 'unknown@example.invalid' });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.equal(known.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await known.json(), await unknown.json());
  const limited = await recovering('session/recovery/request', { email: 'limited@example.invalid' });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '7');
  assert.doesNotMatch(await limited.text(), /private provider details/);
  const unavailable = await recovering('session/recovery/request', { email: 'outage@example.invalid' });
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(await unavailable.text(), /private provider details/);
  const invalid = await recovering('session/recovery/complete', { token_hash: 'invalid', password: 'new fixture password' });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.headers.getSetCookie().length, 0);
  assert.equal((await recovering('businesses')).status, 200);
  const completed = await recovering('session/recovery/complete', { token_hash: recoveryToken, password: 'new fixture password' });
  assert.equal(completed.status, 200);
  assert.equal(completed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await completed.json(), { status: 'password_updated', authenticated: false });
  assert.equal(completed.headers.getSetCookie().length, 2);
  assert(completed.headers.getSetCookie().every((cookie) => /Max-Age=0/i.test(cookie)));
  assert.equal((await recovering('businesses')).status, 401);
  const replay = await recovering('session/recovery/complete', { token_hash: recoveryToken, password: 'new fixture password' });
  assert.equal(replay.status, 401);
});
