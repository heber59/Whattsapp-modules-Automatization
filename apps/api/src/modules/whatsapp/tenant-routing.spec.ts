import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID, randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { MetaGateway } from './meta.gateway';
import { WhatsAppService } from './whatsapp.service';
import { WhatsAppWebhookController } from './whatsapp-webhook.controller';
import { WhatsAppWorkerService } from './whatsapp-worker.service';
import { encryptAccessToken, decryptAccessToken } from './tenant-credentials';
import type { BusinessesService } from '../businesses/businesses.service';
import type { FlowsService } from '../flows/flows.service';
import type { WhatsAppRepository } from './whatsapp.repository';
import type { WhatsAppRuntimeService } from './whatsapp-runtime.service';
import type { WhatsAppSenderService } from './whatsapp-sender.service';
import type { NotificationSenderService } from './notification-sender.service';

const bizA=randomUUID(), bizB=randomUUID(), flowId=randomUUID(), key=randomBytes(32).toString('hex');
const phoneA='1234567',phoneB='2345678',wabaA='1234568',wabaB='2345679';
const configuration = (extra: Record<string,unknown>={}) => new ConfigService({META_APP_ID:'111111',META_APP_SECRET:'fixture-secret',META_VERIFY_TOKEN:'fixture-verify',META_GRAPH_VERSION:'v23.0',META_GRAPH_ORIGIN:'http://127.0.0.1:8888',META_TENANT_ENCRYPTION_KEY:key,...extra});
test('Meta verification rejects another app, wrong phone and missing scopes; outbound uses tenant credential', async t => {
  const calls: {url:string;authorization:string|null}[]=[];
  let appId='111111', scope=['whatsapp_business_management','whatsapp_business_messaging'], listed=phoneA;
  t.mock.method(globalThis,'fetch',async (input: RequestInfo | URL, init?: RequestInit) => {
    const url=String(input); calls.push({url,authorization:new Headers(init?.headers).get('authorization')});
    if (url.includes('/debug_token?')) return Response.json({data:{app_id:appId,is_valid:true,scopes:scope}});
    if (url.includes('/phone_numbers?')) return Response.json({data:[{id:listed}]});
    return Response.json({messages:[{id:'mock-only'}]});
  });
  const gateway=new MetaGateway(configuration());
  assert(await gateway.verifyPhone(wabaA,phoneA,'tenant-a'));
  assert.equal(calls[0]?.authorization,'Bearer 111111|fixture-secret');
  assert.equal(calls[1]?.authorization,'Bearer tenant-a');
  appId='222222'; assert.equal(await gateway.verifyPhone(wabaA,phoneA,'tenant-a'),false);
  appId='111111'; scope=['whatsapp_business_management']; assert.equal(await gateway.verifyPhone(wabaA,phoneA,'tenant-a'),false);
  scope.push('whatsapp_business_messaging'); listed=phoneB; assert.equal(await gateway.verifyPhone(wabaA,phoneA,'tenant-a'),false);
  assert.deepEqual(await gateway.send(phoneB,'573001234567','message',null,'tenant-b'),{state:'sent',id:'mock-only'});
  assert.equal(calls.at(-1)?.authorization,'Bearer tenant-b');
  assert.match(calls.at(-1)!.url,new RegExp('/'+phoneB+'/messages$'));
});

test('owner connection encrypts credentials, never returns token, rejects operator and reserved legacy phone', async () => {
  let role:'owner'|'operator'='owner', verified=false, ciphertext='';
  let saved=false;
  const businesses = {find:async()=>({role})} as unknown as BusinessesService;
  const flows = {version:async()=>({})} as unknown as FlowsService;
  const repository = {
    channel:async()=>saved ? {phoneNumberId:phoneA,businessId:bizA,flowId,version:1,wabaId:wabaA} : null,
    configureTenant:async (business:string,phone:string,waba:string,encrypted:string) => {
      assert.deepEqual([business,phone,waba],[bizA,phoneA,wabaA]); ciphertext=encrypted; saved=true;
    },
  } as unknown as WhatsAppRepository;
  const meta={verifyPhone:async()=>verified} as unknown as MetaGateway;
  const config=configuration({META_PHONE_NUMBER_ID:phoneB});
  const service=new WhatsAppService(businesses,flows,repository,config,meta);
  const user={subject:randomUUID(),email:null};
  const input={phoneNumberId:phoneA,wabaId:wabaA,accessToken:'fixture-secret-token',flowId,version:1};
  await assert.rejects(()=>service.configure(user,bizA,input),/Meta could not verify/);
  role='operator'; verified=true; await assert.rejects(()=>service.configure(user,bizA,input),/owners and admins/);
  role='owner'; await assert.rejects(()=>service.configure(user,bizA,{...input,phoneNumberId:phoneB}),/Phone unavailable/);
  const result=await service.configure(user,bizA,input);
  assert(!JSON.stringify(result).includes('fixture-secret-token'));
  assert(!JSON.stringify(result).includes(ciphertext));
  assert.equal(decryptAccessToken(key,{business:bizA,phone:phoneA,waba:wabaA},ciphertext),'fixture-secret-token');
});

test('signed webhook resolves exact phone and WABA, rejects invalid signature, ignores cross-tenant callback', async () => {
  const records: string[][]=[];
  const repository={
    tenantChannel:async(phone:string,waba:string) => phone===phoneA&&waba===wabaA?{businessId:bizA}:phone===phoneB&&waba===wabaB?{businessId:bizB}:null,
    ingest:async(phone:string,business:string)=>{records.push([phone,business]);},
  } as unknown as WhatsAppRepository;
  const controller=new WhatsAppWebhookController(repository,configuration());
  const entry=(phone:string,waba:string)=>({id:waba,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[{id:'fixture',from:'573001234567',timestamp:'1797781627',type:'text',text:{body:'test'}}]}}]});
  const body={object:'whatsapp_business_account',entry:[entry(phoneA,wabaA),entry(phoneB,wabaB),entry(phoneA,wabaB)]};
  const rawBody=Buffer.from(JSON.stringify(body)), sig='sha256='+createHmac('sha256','fixture-secret').update(rawBody).digest('hex');
  await assert.rejects(()=>controller.receive('sha256='+'0'.repeat(64),{rawBody},body),/Invalid webhook signature/);
  assert.equal(records.length,0);
  await controller.receive(sig,{rawBody},body);
  assert.deepEqual(records,[[phoneA,bizA],[phoneB,bizB]]);
});

test('worker routes independent tenant credentials without substitution when decryption fails', async () => {
  const channelA={phone:phoneA,business:bizA,waba:wabaA}, channelB={phone:phoneB,business:bizB,waba:wabaB};
  const observed: string[][]=[];
  type Context={phone:string;business:string;accessToken:string};
  const runtime={processOne:async (c:Context)=>{observed.push(['runtime',c.phone,c.business,c.accessToken]);}} as unknown as WhatsAppRuntimeService;
  const sender={sendOne:async (c:Context)=>{observed.push(['sender',c.phone,c.business,c.accessToken]);}} as unknown as WhatsAppSenderService;
  const notifications={sendOne:async (c:Context)=>{observed.push(['alerts',c.phone,c.business,c.accessToken]);}} as unknown as NotificationSenderService;
  const repository={tenantChannels:async()=>[{...channelA,encrypted:encryptAccessToken(key,channelA,'tenant-a')},{...channelB,encrypted:encryptAccessToken(key,channelB,'tenant-b')},{...channelB,phone:'99999',encrypted:encryptAccessToken(key,channelA,'tenant-a')}]} as unknown as WhatsAppRepository;
  const worker=new WhatsAppWorkerService(configuration(),runtime,sender,notifications,repository);
  await worker.runOnce();
  assert.equal(observed.length,6);
  assert(observed.every(([,phone,business,token])=> phone===phoneA? business===bizA&&token==='tenant-a':phone===phoneB&&business===bizB&&token==='tenant-b'));
});
