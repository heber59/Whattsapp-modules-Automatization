import { strict as assert } from 'node:assert';
import { createHmac,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ForbiddenException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BillingService } from './billing.service';
import { BillingWebhookController } from './billing.controller';
import { plans,chargeResponse,eligiblePayment,paymentResponse,subscriptionResponse,validCheckoutUrl,validSignature } from './billing.rules';
import { MercadoPagoGateway } from './mercado-pago.gateway';
import type { BusinessesService } from '../../businesses/businesses.service';
import type { BillingRepository,Subscription } from './billing.repository';

const business=randomUUID(),reference=randomUUID(),owner={subject:randomUUID(),email:'owner@example.invalid'}, other={subject:randomUUID(),email:'other@example.invalid'};
const checkout='https://www.mercadopago.com.co/subscriptions/checkout?preapproval_id=sub1';
const providerSub=subscriptionResponse.parse({id:'sub1',external_reference:reference,version:1,status:'pending',init_point:checkout,
  auto_recurring:{frequency:1,frequency_type:'months',currency_id:'COP',transaction_amount:89000}});
const charge=chargeResponse.parse({id:1,preapproval_id:'sub1',external_reference:reference,currency_id:'COP',transaction_amount:'50000.00',
  debit_date:'2026-12-01T00:00:00Z',last_modified:'2026-12-01T00:00:00Z',payment:{id:2}});
const payment=paymentResponse.parse({id:2,status:'approved',currency_id:'COP',transaction_amount:50000,transaction_amount_refunded:0,date_last_updated:'2026-12-01T00:00:01Z',date_approved:'2026-12-01T00:00:00Z'});
const signing=(id:string,secret='test-only')=>'ts=1704908010,v1='+createHmac('sha256',secret).update('id:'+id.toLowerCase()+';request-id:request-1;ts:1704908010;').digest('hex');

test('signature validates the documented manifest, rejects altered id, forged signature and duplicated keys',()=>{
  assert(validSignature('test-only',signing('sub1'),'request-1','sub1'));
  assert(!validSignature('test-only',signing('sub1'),'request-1','sub2'));
  assert(!validSignature('other',signing('sub1'),'request-1','sub1'));
  assert(!validSignature('test-only',signing('sub1')+',ts=1704908010','request-1','sub1'));
});
test('checkout allows only Colombian payment provider, payment must be approved and unrefunded',()=>{
  assert.equal(validCheckoutUrl(checkout),checkout);
  assert.equal(validCheckoutUrl('https://www.mercadopago.com.co.evil.invalid/subscriptions/checkout'),null);
  assert.equal(validCheckoutUrl('https://www.mercadopago.com.co@evil.invalid/subscriptions/checkout'),null);
  assert(!eligiblePayment(charge,{...payment,transaction_amount:59000},new Date('2026-12-02')));
  assert(eligiblePayment(charge,payment,new Date('2026-12-02')));
  assert(!eligiblePayment(charge,{...payment,status:'pending'},new Date('2026-12-02')));
  assert(!eligiblePayment(charge,{...payment,transaction_amount_refunded:100},new Date('2026-12-02')));
  assert(!eligiblePayment(charge,{...payment,id:'other'},new Date('2026-12-02')));
  assert(!eligiblePayment(charge,payment,new Date('2026-11-30')));
  assert(!subscriptionResponse.safeParse({...providerSub,auto_recurring:{...providerSub.auto_recurring,transaction_amount:1}}).success);
});
test('disabled provider never attempts network',async()=>{
  const gateway=new MercadoPagoGateway(new ConfigService({BILLING_PROVIDER:'disabled'}));
  assert(!gateway.enabled());
  await assert.rejects(gateway.getSubscription('sub1'),ServiceUnavailableException);
});
test('owner only, duplicate checkout does not create another subscription; unconfirmed external call must be reviewed',async()=>{
  let sub:Subscription|null=null, creates=0;
  const businesses={find:async(user:typeof owner,id:string)=>{if(id!==business||user.subject===other.subject) throw new NotFoundException();return {role:user.subject===owner.subject?'owner':'operator'};}} as unknown as BusinessesService;
  const repository={status:async()=>sub,reserve:async()=>sub?null:(sub={id:reference,plan:'pro',business_id:business,provider_id:null,status:'creating',checkout_url:null,provider_version:'-1',paid_until:null,trial_until:null}),applySubscription:async(data:typeof providerSub)=>{sub={...sub!,provider_id:data.id,status:data.status,checkout_url:data.init_point??null};return true;},markReview:async()=>{sub={...sub!,status:'review'};}} as unknown as BillingRepository;
  const gateway={enabled:()=>true,create:async()=>{creates++;return providerSub;}} as unknown as MercadoPagoGateway;
  const service=new BillingService(businesses,repository,gateway);
  await assert.rejects(service.subscribe(other,business,{plan:'pro'}),NotFoundException);
  await assert.rejects(service.subscribe({...owner,subject:randomUUID()},business,{plan:'pro'}),ForbiddenException);
  await assert.rejects(service.subscribe(owner,business,{plan:'full-access'}),/valid subscription plan/);
  await assert.rejects(service.subscribe(owner,business,{plan:'basic',price:1}),/valid subscription plan/);
  await service.subscribe(owner,business,{plan:'pro'});
  const res=await service.subscribe(owner,business,{plan:'pro'});
  assert.equal(res.plan.price,89000);
  await assert.rejects(service.subscribe(owner,business,{plan:'basic'}),/already pending/);
  assert.equal(creates,1);
  assert.equal(res.subscription?.checkoutUrl,checkout);
  assert.equal(res.subscription?.entitled,false);
  sub=null;
  const broken=new BillingService(businesses,repository,{...gateway,create:async()=>{throw new Error();}} as unknown as MercadoPagoGateway);
  await assert.rejects(broken.subscribe(owner,business,{plan:'pro'}),ServiceUnavailableException);
  const after=await service.status(owner,business);
  assert.equal(after.subscription?.status,'review');
});
test('webhook checks request signature and resource binding before canonical lookup',async()=>{
  const seen:string[]=[];
  const service={subscriptionNotice:async(id:string)=>{seen.push(id);}} as unknown as BillingService;
  const webhook=new BillingWebhookController(service,new ConfigService({BILLING_PROVIDER:'mercadopago',BILLING_MP_WEBHOOK_SECRET:'test-only'}));
  await assert.rejects(webhook.receive(signing('sub1'),'request-1','sub1',{type:'subscription_preapproval',data:{id:'sub2'}}),UnauthorizedException);
  assert.equal(seen.length,0);
  await webhook.receive(signing('sub1'),'request-1','sub1',{type:'subscription_preapproval',data:{id:'sub1'}});
  assert.deepEqual(seen,['sub1']);
});

test('provider creation uses exact monthly Colombian plan without payment/card data, cancellation uses known ID',async(t)=>{
  const calls:{url:string;method?:string;body?:unknown}[]=[];
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    const body=init.body ? JSON.parse(String(init.body)) as unknown : undefined;
    calls.push({url,method:init.method,body});
    return new Response(JSON.stringify({...providerSub,status:init.method==='PUT'?'cancelled':'pending'}),{status:200});
  });
  const g=new MercadoPagoGateway(new ConfigService({BILLING_PROVIDER:'mercadopago',BILLING_MP_ACCESS_TOKEN:'fixture-token',
    BILLING_MP_WEBHOOK_SECRET:'fixture-secret',WEB_ORIGIN:'https://example.invalid'}));
  await g.create(reference,owner.email,business,plans[0]);
  await g.cancel('sub1');
  assert.equal(calls[0]?.url,'https://api.mercadopago.com/preapproval');
  assert.equal(calls[0]?.method,'POST');
  assert.deepEqual(calls[0]?.body,{reason:'Ottervia - Basic',external_reference:reference,payer_email:owner.email,
    auto_recurring:{frequency:1,frequency_type:'months',transaction_amount:59000,currency_id:'COP'},back_url:'https://example.invalid/businesses/'+business,status:'pending'});
  assert.deepEqual(calls[1],{url:'https://api.mercadopago.com/preapproval/sub1',method:'PUT',body:{status:'cancelled'}});
});
