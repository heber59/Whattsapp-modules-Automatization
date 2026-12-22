import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { validateEnvironment } from '../src/shared/config/config';
import { DatabaseService } from '../src/shared/database/database.service';
import { principalContext } from '../src/shared/database/principal-context';

const enabled=process.env.AUTHORING_TEST_DISPOSABLE==='yes';
test('restricted authoring performs authenticated workflows and denies cross-tenant access', {skip:!enabled, timeout:60000}, async () => {
  const runtime=process.env.AUTHORING_TEST_RUNTIME_URL!;
  const migrator=process.env.AUTHORING_TEST_MIGRATOR_URL!;
  const dockerCI=process.env.CI==='true' && process.env.AUTHORING_TEST_DOCKER_CI==='yes'
    && runtime==='postgresql://wa_runtime:dev_runtime_change_me@postgres:5432/wa'
    && migrator==='postgresql://wa_migrator:dev_migrate_change_me@postgres:5432/wa';
  for(const url of [runtime,migrator]) assert(dockerCI || ['localhost','127.0.0.1'].includes(new URL(url).hostname),'Disposable loopback or exact CI fixture database required');
  assert.equal(new URL(runtime).username,'wa_runtime');
  assert.equal(new URL(migrator).username,'wa_migrator');
  const ids={alice:randomUUID(),bob:randomUUID()};
  const user=(name:keyof typeof ids)=>({id:ids[name],email:name+'@example.invalid',aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{},user_metadata:{}});
  const provider=createServer(async (req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url?.startsWith('/auth/v1/signup')) {
      let body='';for await(const part of req)body+=String(part);
      const email=JSON.parse(body).email;
      const name=email==='alice@example.invalid'?'alice':email==='bob@example.invalid'?'bob':null;
      if(name)return res.end(JSON.stringify(user(name)));
    }
    if(req.url?.startsWith('/auth/v1/token')) {
      let body='';for await(const part of req)body+=String(part);
      const {email,password}=JSON.parse(body);
      const name=email==='alice@example.invalid'?'alice':email==='bob@example.invalid'?'bob':null;
      if(name&&password==='fixture password!')return res.end(JSON.stringify({access_token:name,refresh_token:'refresh-'+name,expires_in:3600,token_type:'bearer',user:user(name)}));
    }
    if(req.url?.startsWith('/auth/v1/user')) {
      const token=req.headers.authorization?.replace('Bearer ','');
      if(token==='alice'||token==='bob')return res.end(JSON.stringify(user(token)));
    }
    res.writeHead(401).end(JSON.stringify({message:'Unauthorized'}));
  });
  const owner=new Pool({connectionString:migrator,max:1});
  const pool=new Pool({connectionString:runtime,max:1});
  let app:INestApplication|undefined;
  try {
    assert.equal((await owner.query('SELECT count(*)::int AS total FROM app.users')).rows[0].total,0,'Use an empty disposable database');
    assert.equal((await owner.query('SELECT count(*)::int AS total FROM app.businesses')).rows[0].total,0,'Use an empty disposable database');
    await new Promise<void>(resolve=>provider.listen(0,'127.0.0.1',resolve));
    const settings=validateEnvironment({NODE_ENV:'test',DB_ACCESS_MODE:'authoring',DATABASE_URL:runtime,
      REDIS_URL:process.env.REDIS_URL,WEB_ORIGIN:'http://localhost:33150',RATE_LIMIT_PREFIX:'wa:test:'+randomUUID(),
      RATE_LIMIT_IP_LIMIT:1000,RATE_LIMIT_USER_LIMIT:1000,
      SUPABASE_URL:'http://127.0.0.1:'+(provider.address() as AddressInfo).port,SUPABASE_PUBLISHABLE_KEY:'fixture-key',
      WEB_AUTH_SECRET:'fixture-web-auth-secret-32-characters'});
    const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(ConfigService).useValue(new ConfigService(settings)).compile();
    app=module.createNestApplication();
    await app.listen(0,'127.0.0.1');
    const origin='http://127.0.0.1:'+(app.getHttpServer().address() as AddressInfo).port;
    const req=(path:string,token?:string,body?:unknown,method?:string)=>fetch(origin+path,{method:method??(body===undefined?'GET':'POST'),
      headers:{'Content-Type':'application/json','X-Web-Auth-Key':settings.WEB_AUTH_SECRET!,...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const json=async(path:string,expected:number,token?:string,body?:unknown,method?:string)=>{
      const response=await req(path,token,body,method);const data=await response.json();
      assert.equal(response.status,expected,JSON.stringify(data));return data;
    };
    const health=await json('/health',200);assert.equal(health.scope,'local-authoring-only');
    for(const name of ['alice','bob'] as const){
      const data={email:name+'@example.invalid',password:'fixture password!'};
      await json('/auth/web/signup',200,undefined,data);
      assert.equal((await json('/auth/web/login',200,undefined,data)).access_token,name);
    }
    await json('/commercial/leads',201,undefined,{email:'lead@example.invalid',consent:true});
    await json('/commercial/purchase-requests',201,'alice',{email:'alice@example.invalid',consent:true,plan:'full-access'});
    const a=await json('/businesses',201,'alice',{name:'A'});
    const b=await json('/businesses',201,'bob',{name:'B'});
    assert.notEqual(a.id,b.id);
    const [listA,listB]=await Promise.all([json('/businesses',200,'alice'),json('/businesses',200,'bob')]);
    assert.deepEqual(listA.map((x:{id:string})=>x.id),[a.id]);
    assert.deepEqual(listB.map((x:{id:string})=>x.id),[b.id]);
    const route='/businesses/'+a.id;
    await json(route,404,'bob');
    const proposal=await json(route+'/otti/propose',200,'alice',{prompt:'crea un flujo para mi tienda de ropa que pregunte la talla, el color y la cantidad',language:'es'});
    assert.equal(proposal.kind,'proposal');assert.equal(proposal.source,'rules');
    assert.deepEqual((await json(route+'/flows',200,'alice')).flows,[]);
    const draft=(await json(route+'/flows',201,'alice',{name:proposal.definition.name,steps:proposal.definition.steps})).flow;
    await json(route+'/flows/'+draft.id,404,'bob');
    const saved=(await json(route+'/flows/'+draft.id,200,'alice',{name:'Updated',steps:proposal.definition.steps,expectedRevision:draft.revision},'PATCH')).flow;
    await json(route+'/flows/'+draft.id+'/publish',201,'alice',{expectedRevision:saved.revision});
    assert.equal((await json(route+'/flows/'+draft.id+'/versions/1',200,'alice')).version.version,1);
    await json(route+'/operations',503,'alice');
    await json(route+'/whatsapp',503,'alice',{});
    await json(route+'/billing/checkout',503,'alice',{});
    assert.equal((await json(route+'/whatsapp',200,'alice')).configuration.ready,false);
    assert.equal((await json(route+'/billing',200,'alice')).checkoutAvailable,false);
    await owner.query("INSERT INTO app.memberships(business_id,user_id,role) SELECT $1,id,'operator' FROM app.users WHERE auth_user_id=$2",[a.id,ids.bob]);
    await json(route+'/flows',200,'bob');
    await json(route+'/flows',403,'bob',{name:'denied',steps:[]});
    await json(route+'/otti/propose',403,'bob',{prompt:'create a flow',language:'en'});

    // Direct restricted DB role: absent context reads no tenants, cannot grant
    // memberships or inspect provider tables/migration history.
    assert.equal((await pool.query('SELECT id FROM app.businesses')).rowCount,0);
    assert.equal((await pool.query('SELECT id FROM app.users')).rowCount,0);
    assert.equal((await pool.query('SELECT id FROM app.flows')).rowCount,0);
    await assert.rejects(pool.query('SELECT * FROM app.schema_migrations'),/permission denied/);
    await assert.rejects(pool.query('SELECT * FROM app.whatsapp_channels'),/permission denied/);
    await assert.rejects(pool.query('SELECT * FROM app.commercial_requests'),/permission denied/);
    await assert.rejects(pool.query("INSERT INTO app.memberships(business_id,user_id,role) VALUES($1,$2,'owner')",[a.id,randomUUID()]),/permission denied/);
    await assert.rejects(pool.query("SELECT * FROM app.authoring_create_business('no identity')"),/Invalid authoring business request/);
    const scoped=async<T>(subject:string,fn:(client:import('pg').PoolClient)=>Promise<T>)=>{
      const client=await pool.connect();
      try{await client.query('BEGIN');await client.query("SELECT set_config('app.auth_subject',$1,true)",[subject]);return await fn(client)}
      finally{await client.query('ROLLBACK');client.release()}
    };
    await scoped(ids.alice,async client=>{
      assert.equal((await client.query('SELECT id FROM app.businesses WHERE id=$1',[b.id])).rowCount,0);
      assert.equal((await client.query('UPDATE app.users SET email=$1 WHERE auth_user_id=$2',['x@example.invalid',ids.bob])).rowCount,0);
      await assert.rejects(client.query("INSERT INTO app.flows(business_id,name,steps) VALUES($1,'Denied','[]')",[b.id]),/row-level security/);
    });
    await scoped(ids.bob,async client=>{
      assert.equal((await client.query("UPDATE app.flows SET name='Denied' WHERE id=$1",[draft.id])).rowCount,0);
      await assert.rejects(client.query("INSERT INTO app.flows(business_id,name,steps) VALUES($1,'Denied','[]')",[a.id]),/row-level security/);
    });
    assert.equal((await pool.query('SELECT id FROM app.flows')).rowCount,0);
    // Exercise service transaction rollback and scope independence on reused clients.
    const db=app.get(DatabaseService);
    await assert.rejects(principalContext.run(ids.alice,()=>db.transaction(async client=>{
      assert.equal((await client.query('SELECT id FROM app.businesses WHERE id=$1',[a.id])).rowCount,1);
      throw new Error('Fixture rollback');
    })),/Fixture rollback/);
    assert.equal((await db.query('SELECT id FROM app.businesses')).rowCount,0);
    await Promise.all([principalContext.run(ids.alice,async()=>assert.equal((await db.query('SELECT id FROM app.businesses WHERE id=$1',[b.id])).rowCount,0)),principalContext.run(ids.bob,async()=>assert.equal((await db.query('SELECT id FROM app.businesses WHERE id=$1',[b.id])).rowCount,1))]);
    assert.equal((await db.query('SELECT id FROM app.businesses')).rowCount,0);
    // Deliberately remove one policy only in this disposable database.
    await owner.query('DROP POLICY authoring_flow_read ON app.flows');
    await assert.rejects(db.ping(),/policies are not ready/);
    await json('/health',503);
  } finally {
    await app?.close(); await pool.end(); await owner.end(); provider.closeAllConnections(); await new Promise<void>(resolve=>provider.close(()=>resolve()));
  }
});
