import { NotificationSenderService } from '../src/modules/whatsapp/notification-sender.service';
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/shared/database/database.service';
import { migrate } from '../src/shared/database/migrate';
import { validateEnvironment } from '../src/shared/config/config';
import { WhatsAppWorkerModule } from '../src/modules/whatsapp/whatsapp-worker.module';
import { WhatsAppWorkerService } from '../src/modules/whatsapp/whatsapp-worker.service';
import { WhatsAppRuntimeService } from '../src/modules/whatsapp/whatsapp-runtime.service';
import { WhatsAppSenderService } from '../src/modules/whatsapp/whatsapp-sender.service';

test('Signed WhatsApp messages execute pinned menus, deduplicate, preserve order and recover durable sends', { timeout: 40000 }, async (t) => {
  const base = validateEnvironment(process.env);
  assert(['127.0.0.1','localhost'].includes(new URL(base.DATABASE_URL).hostname), 'Only local test PostgreSQL is allowed');
  const alice = randomUUID(), bob = randomUUID();
  const sends: { to: string; text: { body: string } }[] = [];
  const providerIds: string[] = [];
  let mode: 'ok' | 'rate' | 'disconnect' = 'ok';
  const provider = createServer(async (request,response) => {
    response.setHeader('Content-Type','application/json');
    if (request.url === '/auth/v1/user') {
      const id = request.headers.authorization === 'Bearer alice' ? alice : bob;
      response.end(JSON.stringify({ id,email: 'fixture@example.invalid',aud: 'authenticated',role: 'authenticated',created_at: '2026-01-01T00:00:00Z',app_metadata: {},user_metadata: {} }));
      return;
    }
    assert.equal(request.url,'/v23.0/123456789/messages');
    assert.equal(request.headers.authorization,'Bearer fixture-meta-token');
    let raw = ''; for await (const chunk of request) raw += String(chunk);
    sends.push(JSON.parse(raw));
    if (mode === 'rate') { response.writeHead(429).end('{}'); return; }
    if (mode === 'disconnect') { request.socket.destroy(); return; }
    const id = 'wamid.fixture.' + randomUUID(); providerIds.push(id);
    response.end(JSON.stringify({ messaging_product: 'whatsapp',messages: [{ id }] }));
  });
  await new Promise<void>((resolve) => provider.listen(0,'127.0.0.1',resolve));
  t.after(() => { provider.closeAllConnections(); provider.close(); });
  const origin = 'http://127.0.0.1:' + (provider.address() as AddressInfo).port;
  const settings = new ConfigService({ ...base,NODE_ENV: 'test', SUPABASE_URL: origin, SUPABASE_PUBLISHABLE_KEY: 'fixture-key',
    RATE_LIMIT_PREFIX: 'wa:test:' + randomUUID(), RATE_LIMIT_IP_LIMIT: 1000,RATE_LIMIT_USER_LIMIT: 1000,
    META_ACCESS_TOKEN: 'fixture-meta-token',META_APP_SECRET: 'fixture-secret',META_VERIFY_TOKEN: 'fixture-verify',
    META_PHONE_NUMBER_ID: '123456789',META_BUSINESS_ID: randomUUID(),META_GRAPH_VERSION: 'v23.0',META_GRAPH_ORIGIN: origin });
  await migrate(base.DATABASE_URL);
  const module = await Test.createTestingModule({ imports: [AppModule,WhatsAppWorkerModule] }).overrideProvider(ConfigService).useValue(settings).compile();
  const app = module.createNestApplication({ rawBody: true,logger: false });
  let business: string | undefined;
  let other: string | undefined;
  try {
    await app.listen(0,'127.0.0.1');
    const worker = app.get(WhatsAppWorkerService);
    await worker.onModuleDestroy();
    const database = app.get(DatabaseService);
    const api = 'http://127.0.0.1:' + (app.getHttpServer().address() as AddressInfo).port;
    const request = (path: string,body?: unknown,token = 'alice',method?: string) => fetch(api+path,{ method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { Authorization: 'Bearer '+token,'Content-Type': 'application/json' },body: body === undefined ? undefined : JSON.stringify(body) });
    business = (await (await request('/businesses',{ name: 'WhatsApp test' })).json() as { id: string }).id;
    settings.set('META_BUSINESS_ID',business);
    other = (await (await request('/businesses',{ name: 'Other pilot' },'bob')).json() as { id: string }).id;
    const steps = [
      { id: 's',kind: 'Start',text: 'Welcome',x: 0,y: 0,choices: [{ label: 'Next',to: 'm' }] },
      { id: 'm',kind: 'Menu',text: 'Choose',x: 0,y: 0,choices: [{ label: 'Hours',to: 'a' },{ label: 'Finish',to: 'e' }] },
      { id: 'a',kind: 'Message',text: 'Open at nine',x: 0,y: 0,choices: [{ label: 'Next',to: 'm' }] },
      { id: 'e',kind: 'End',text: 'Bye',x: 0,y: 0,choices: [] },
    ];
    const flow = (await (await request('/businesses/'+business+'/flows',{ name: 'Pilot',steps })).json() as { flow: { id: string } }).flow.id;
    const flowPath = '/businesses/'+business+'/flows/'+flow;
    assert.equal((await request(flowPath+'/publish',{ expectedRevision: 1 })).status,201);
    const channelPath = '/businesses/'+business+'/whatsapp';
    assert.equal((await request(channelPath,{ flowId: flow,version: 1,phoneNumberId: 'attacker' })).status,400);
    assert.equal((await request('/businesses/'+other+'/whatsapp',{ flowId: flow,version: 1 },'bob')).status,403);
    assert.equal((await request(channelPath,{ flowId: flow,version: 1 })).status,201);
    const hidden = await (await request('/businesses/'+other+'/whatsapp',undefined,'bob')).json() as { channel: unknown; configuration: { pilotAllowed: boolean } };
    assert.equal(hidden.channel,null); assert.equal(hidden.configuration.pilotAllowed,false);
    assert.equal((await fetch(api+'/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=fixture-verify&hub.challenge=123')).status,200);
    assert.equal(await (await fetch(api+'/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=fixture-verify&hub.challenge=123')).text(),'123');
    assert.equal((await fetch(api+'/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123')).status,403);
    const now = Math.floor(Date.now()/1000);
    const sender = '573001234567';
    const message = (id: string,text: string,from = sender,timestamp = now) => ({ id,from,timestamp: String(timestamp),type: 'text',text: { body: text } });
    const webhook = (messages: unknown[],phone = '123456789',statuses?: unknown[],valid = true) => {
      const raw = JSON.stringify({ object: 'whatsapp_business_account',entry: [{ changes: [{ field: 'messages',value: { metadata: { phone_number_id: phone },messages,statuses } }] }] });
      return fetch(api+'/webhooks/whatsapp',{ method: 'POST',headers: { 'Content-Type': 'application/json','x-hub-signature-256': 'sha256='+createHmac('sha256',valid ? 'fixture-secret' : 'wrong').update(raw).digest('hex') },body: raw });
    };
    assert.equal((await webhook([message('invalid','Hello')],'123456789',undefined,false)).status,403);
    assert.equal((await webhook([message('unknown','Hello')],'987654321')).status,200);
    // Deliberately reverse lexical wamid order inside one provider batch.
    const batch = [message('z-first','Hello'),message('a-second','1')];
    assert.equal((await webhook(batch)).status,200);
    assert.equal((await webhook(batch)).status,200);
    assert.equal((await database.query("SELECT count(*)::int AS count FROM app.whatsapp_inbox WHERE id IN ('z-first','a-second')")).rows[0]!.count,2);
    await worker.runOnce(); await worker.runOnce();
    assert.equal(sends.length,2);
    assert.match(sends[0]!.text.body,/Welcome/); assert.match(sends[1]!.text.body,/Open at nine/);
    assert.equal((await webhook([message('bad-option','bad')])).status,200);
    await worker.runOnce(); assert.match(sends.at(-1)!.text.body,/Please reply/);
    // New publication changes new conversations but leaves existing menu pinned.
    steps[2]!.text = 'Changed hours';
    await request(flowPath,{ name: 'Pilot2',steps,expectedRevision: 1 },'alice','PATCH');
    await request(flowPath+'/publish',{ expectedRevision: 2 });
    await request(channelPath,{ flowId: flow,version: 2 });
    await webhook([message('pinned','Hours')]); await worker.runOnce(); assert.match(sends.at(-1)!.text.body,/Open at nine/);
    await database.query("UPDATE app.whatsapp_conversations SET last_inbound_at=now()-interval '25 hours' WHERE sender=$1",[sender]);
    await webhook([message('fresh','Hello')]); await worker.runOnce();
    assert.equal((await database.query('SELECT version FROM app.whatsapp_conversations WHERE sender=$1',[sender])).rows[0]!.version,2);
    await webhook([message('new-hours','1')]); await worker.runOnce(); assert.match(sends.at(-1)!.text.body,/Changed hours/);
    const lastId = providerIds.at(-1)!;
    await webhook([],'123456789',[{ id: lastId,status: 'read',timestamp: String(now) },{ id: lastId,status: 'new-future-status',timestamp: String(now) }]);
    assert.equal((await database.query('SELECT delivery_status FROM app.whatsapp_outbox WHERE provider_message_id=$1',[lastId])).rows[0]!.delivery_status,'read');
    // Unsupported and stale input produce no response.
    const beforeIgnored = sends.length;
    await webhook([{ ...message('unsupported','Hello'),type: 'image' },message('stale','Hello',sender,now-90000)]);
    await worker.runOnce(); await worker.runOnce(); assert.equal(sends.length,beforeIgnored);
    // A rejected429 is safe to retry; no acceptance was reported.
    mode = 'rate'; await webhook([message('rate','Hello','573001234568')]); await worker.runOnce();
    const pending = await database.query("SELECT state,attempts FROM app.whatsapp_outbox WHERE inbox_id='rate'");
    assert.equal(pending.rows[0]!.state,'pending'); assert.equal(pending.rows[0]!.attempts,1);
    mode = 'ok'; await database.query("UPDATE app.whatsapp_outbox SET available_at=now() WHERE inbox_id='rate'");
    // A new worker object recovers persisted work without an in-memory queue.
    const restarted = new WhatsAppWorkerService(settings,app.get(WhatsAppRuntimeService),app.get(WhatsAppSenderService),app.get(NotificationSenderService));
    await restarted.runOnce();
    assert.equal((await database.query("SELECT state FROM app.whatsapp_outbox WHERE inbox_id='rate'")).rows[0]!.state,'sent');
    // Ambiguous network outcome pauses, rather than blindly resending.
    mode = 'disconnect'; await webhook([message('ambiguous','Hello','573001234569')]); await restarted.runOnce();
    const afterAmbiguous = sends.length;
    await restarted.runOnce(); assert.equal(sends.length,afterAmbiguous);
    assert.equal((await database.query("SELECT state FROM app.whatsapp_outbox WHERE inbox_id='ambiguous'")).rows[0]!.state,'manual_review');
    assert.equal((await database.query("SELECT state FROM app.whatsapp_conversations WHERE sender='573001234569'")).rows[0]!.state,'paused');
    // Crash after claim uses manual review on recovery, with no repeated send.
    mode = 'ok'; await webhook([message('crashed','Hello','573001234570')]);
    await app.get(WhatsAppRuntimeService).processOne();
    await database.query("UPDATE app.whatsapp_outbox SET state='sending',updated_at=now()-interval '3 minutes' WHERE inbox_id='crashed'");
    await restarted.runOnce(); assert.equal(sends.length,afterAmbiguous);
    assert.equal((await database.query("SELECT state FROM app.whatsapp_outbox WHERE inbox_id='crashed'")).rows[0]!.state,'manual_review');
    // Pending replies are not sent outside the customer-service window.
    await webhook([message('expired','Hello','573001234571')]); await app.get(WhatsAppRuntimeService).processOne();
    await database.query("UPDATE app.whatsapp_outbox SET expires_at=now()-interval '1 second' WHERE inbox_id='expired'");
    await restarted.runOnce(); assert.equal(sends.length,afterAmbiguous);
    assert.equal((await database.query("SELECT state FROM app.whatsapp_outbox WHERE inbox_id='expired'")).rows[0]!.state,'expired');
  } finally {
    const database = app.get(DatabaseService);
    if (business || other) await database.query('DELETE FROM app.businesses WHERE id=ANY($1::uuid[])',[[business,other].filter(Boolean)]);
    await database.query('DELETE FROM app.users WHERE auth_user_id=ANY($1::uuid[])',[[alice,bob]]);
    if (providerIds.length) await database.query('DELETE FROM app.whatsapp_status_events WHERE message_id=ANY($1::text[])',[providerIds]);
    await app.close(); provider.closeAllConnections(); await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});

test('Two business owners register, rotate credentials and receive signed WhatsApp callbacks only for their own WABA and phone', { timeout: 40000 }, async t => {
  const base=validateEnvironment(process.env);
  assert(['127.0.0.1','localhost'].includes(new URL(base.DATABASE_URL).hostname),'Only local fixture databases');
  const alice=randomUUID(),bob=randomUUID();
  const phoneA=String(Date.now())+'01',phoneB=String(Date.now())+'02';
  const wabaA=phoneA+'1',wabaB=phoneB+'2';
  const key='a'.repeat(64), shared='fixture-tenant-app-secret';
  const sends: {phone:string;auth:string|undefined;text:string}[]=[];
  const provider=createServer(async(request,response)=>{
    response.setHeader('Content-Type','application/json');
    const url=new URL(request.url ?? '/','http://127.0.0.1');
    const auth=request.headers.authorization;
    if(url.pathname==='/auth/v1/user'){
      response.end(JSON.stringify({ id:auth==='Bearer alice'?alice:bob,email:'tenant@example.invalid',aud:'authenticated',role:'authenticated',created_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{} })); return;
    }
    if(url.pathname==='/v23.0/debug_token'){
      const token=url.searchParams.get('input_token');
      response.end(JSON.stringify({data:{app_id:'333333',is_valid:['token-a','token-a-new','token-b'].includes(token??''),scopes:['whatsapp_business_management','whatsapp_business_messaging']}}));return;
    }
    if(url.pathname.endsWith('/phone_numbers')){
      const id=url.pathname.split('/')[2];
      const matched=(id===wabaA && ['Bearer token-a','Bearer token-a-new'].includes(auth??'')) ? phoneA : (id===wabaB && auth==='Bearer token-b') ? phoneB : null;
      response.end(JSON.stringify({data:matched?[{id:matched}]:[]}));return;
    }
    if(url.pathname.endsWith('/messages')){
      let raw='';for await(const chunk of request) raw+=String(chunk);
      sends.push({phone:url.pathname.split('/')[2]!,auth,text:JSON.parse(raw).text.body});
      response.end(JSON.stringify({messages:[{id:'tenant-fixture.'+randomUUID()}]}));return;
    }
    response.writeHead(404).end('{}');
  });
  await new Promise<void>(resolve=>provider.listen(0,'127.0.0.1',resolve));
  t.after(()=>{provider.closeAllConnections();provider.close();});
  const origin='http://127.0.0.1:'+(provider.address() as AddressInfo).port;
  const settings=new ConfigService({...base,NODE_ENV:'test',SUPABASE_URL:origin,SUPABASE_PUBLISHABLE_KEY:'fixture-key',RATE_LIMIT_PREFIX:'wa:test:'+randomUUID(),RATE_LIMIT_IP_LIMIT:1000,RATE_LIMIT_USER_LIMIT:1000,
    META_APP_ID:'333333',META_APP_SECRET:shared,META_VERIFY_TOKEN:'fixture-verify',META_TENANT_ENCRYPTION_KEY:key,META_GRAPH_VERSION:'v23.0',META_GRAPH_ORIGIN:origin,META_ACCESS_TOKEN:undefined,META_PHONE_NUMBER_ID:undefined,META_BUSINESS_ID:undefined});
  await migrate(base.DATABASE_URL);
  const module=await Test.createTestingModule({imports:[AppModule,WhatsAppWorkerModule]}).overrideProvider(ConfigService).useValue(settings).compile();
  const app=module.createNestApplication({rawBody:true,logger:false});
  const businesses:string[]=[];
  try {
    await app.listen(0,'127.0.0.1');
    const worker=app.get(WhatsAppWorkerService); await worker.onModuleDestroy();
    const db=app.get(DatabaseService),api='http://127.0.0.1:'+(app.getHttpServer().address() as AddressInfo).port;
    const request=(path:string,token:string,body?:unknown)=>fetch(api+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const setup=async(token:string,name:string)=>{
      const business=(await (await request('/businesses',token,{name})).json() as {id:string}).id;
      businesses.push(business);
      const steps=[{id:'start',kind:'Start',text:'Welcome '+name,x:0,y:0,choices:[{label:'Next',to:'end'}]},{id:'end',kind:'End',text:'End '+name,x:0,y:0,choices:[]}];
      const flow=(await (await request('/businesses/'+business+'/flows',token,{name:'Tenant '+name,steps})).json() as {flow:{id:string}}).flow.id;
      assert.equal((await request('/businesses/'+business+'/flows/'+flow+'/publish',token,{expectedRevision:1})).status,201);
      return {business,flow};
    };
    const a=await setup('alice','Alice'),b=await setup('bob','Bob');
    const inputA={flowId:a.flow,version:1,phoneNumberId:phoneA,wabaId:wabaA,accessToken:'token-a'};
    const inputB={flowId:b.flow,version:1,phoneNumberId:phoneB,wabaId:wabaB,accessToken:'token-b'};
    const pathA='/businesses/'+a.business+'/whatsapp',pathB='/businesses/'+b.business+'/whatsapp';
    assert.equal((await request(pathA,'bob')).status,404);
    const resA=await request(pathA,'alice',inputA);assert.equal(resA.status,201);assert(!(await resA.text()).includes('token-a'));
    assert.equal((await request(pathB,'bob',{...inputA,flowId:b.flow})).status,409);
    assert.equal((await request(pathB,'bob',inputB)).status,201);
    assert.equal((await request(pathA,'alice',{...inputA,accessToken:'token-a-new'})).status,201);
    const stored=(await db.query<{encrypted_access_token:string}>('SELECT encrypted_access_token FROM app.whatsapp_channels WHERE business_id=$1',[a.business])).rows[0]!;
    assert(!stored.encrypted_access_token.includes('token-a-new'));
    const sender='573000000001',now=String(Math.floor(Date.now()/1000));
    const messageId=()=> 'tenant-inbound.'+randomUUID();
    const entry=(phone:string,waba:string,id:string)=>({id:waba,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{id,from:sender,timestamp:now,type:'text',text:{body:'Hi'}}]}}]});
    const idA=messageId(),idB=messageId(),wrong=messageId();
    const body={object:'whatsapp_business_account',entry:[entry(phoneA,wabaA,idA),entry(phoneB,wabaB,idB),entry(phoneA,wabaB,wrong)]};
    const raw=JSON.stringify(body);
    const call=()=>fetch(api+'/webhooks/whatsapp',{method:'POST',headers:{'Content-Type':'application/json','x-hub-signature-256':'sha256='+createHmac('sha256',shared).update(raw).digest('hex')},body:raw});
    assert.equal((await call()).status,200);assert.equal((await call()).status,200);
    assert.equal(Number((await db.query('SELECT count(*) AS n FROM app.whatsapp_inbox WHERE id=ANY($1)',[[idA,idB,wrong]])).rows[0]!.n),2);
    await worker.runOnce();await worker.runOnce();
    assert.equal(sends.length,2);
    assert(sends.some(s=>s.phone===phoneA&&s.auth==='Bearer token-a-new'&&s.text.includes('Alice')));
    assert(sends.some(s=>s.phone===phoneB&&s.auth==='Bearer token-b'&&s.text.includes('Bob')));
    assert.equal((await request('/businesses/'+a.business+'/operations','bob')).status,404);
    // Optional commercial enforcement: only a current paid or approved trial
    // tenant receives/processes incoming messages. Legacy pilot remains separate.
    await db.query("INSERT INTO app.billing_subscriptions(business_id,plan,status,trial_until) VALUES($1,'basic','trialing',now()+interval '1 day')",[a.business]);
    settings.set('BILLING_ENFORCE','true');
    const entitledId=messageId(),blockedId=messageId();
    const nextRaw=JSON.stringify({object:'whatsapp_business_account',entry:[entry(phoneA,wabaA,entitledId),entry(phoneB,wabaB,blockedId)]});
    assert.equal((await fetch(api+'/webhooks/whatsapp',{method:'POST',headers:{'Content-Type':'application/json','x-hub-signature-256':'sha256='+createHmac('sha256',shared).update(nextRaw).digest('hex')},body:nextRaw})).status,200);
    assert.equal((await db.query('SELECT id FROM app.whatsapp_inbox WHERE id=ANY($1)',[[entitledId,blockedId]])).rows[0]?.id,entitledId);
    await worker.runOnce();
    assert.equal(sends.length,3);
    assert.equal(sends.at(-1)?.phone,phoneA);
  } finally {
    delete process.env.BILLING_ENFORCE;
    const database=app.get(DatabaseService);
    await database.query('DELETE FROM app.businesses WHERE id=ANY($1::uuid[])',[businesses]);
    await database.query('DELETE FROM app.users WHERE auth_user_id=ANY($1::uuid[])',[[alice,bob]]);
    await app.close();
    provider.closeAllConnections(); await new Promise<void>(resolve=>provider.close(()=>resolve()));
  }
});
