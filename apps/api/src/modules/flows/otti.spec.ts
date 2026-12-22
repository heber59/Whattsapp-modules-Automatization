import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { runFlow, publicationError } from '@wa/contracts';
import { fallbackDraft, validateProposal } from './otti-draft';
import { retrieveRules } from './otti-knowledge';
import { OttiModel, modelEndpoint } from './otti-model';
import { OttiService } from './otti.service';
import type { BusinessesService } from '../businesses/businesses.service';
const example='Crea un flujo para mi tienda de ropa que pregunte la talla, el color y la cantidad';
test('clothing scenario generates validated separate fields and a human-confirmed order in simulation',()=>{
  const result=fallbackDraft({prompt:example,language:'es'});
  assert.equal(result.kind,'proposal');
  if(result.kind!=='proposal')throw Error('expected draft');
  const steps=result.definition.steps; assert.equal(publicationError(steps),null);
  assert(steps.some(s=>s.kind==='Input'&&s.config?.variable==='size'));
  assert(steps.some(s=>s.kind==='Input'&&s.config?.variable==='color'));
  assert(steps.some(s=>s.kind==='Input'&&s.config?.variable==='quantity'&&s.config.inputType==='number'));
  let current=runFlow(steps,null,'');
  for(const input of ['1','Camiseta','M','Azul','2']){
    current=runFlow(steps,current.currentStep,input,current.variables);
  }
  assert.equal(current.state,'paused');
  const order=current.actions.find(a=>a.type==='order');
  assert(order?.type==='order');assert.equal(order.confirmation,'human');
  assert.deepEqual({...order.data},{requestDetails:'Camiseta',size:'M',color:'Azul',quantity:2});
  assert.equal(order.total,undefined);
  assert.equal(runFlow(steps,current.currentStep,'decision',{...current.variables,orderStatus:'confirmed'}).state,'completed');
});
test('clarifications, provided hours, and explicit catalog values; no invented totals',()=>{
  assert.equal(fallbackDraft({prompt:'Crea algo genial',language:'es'}).kind,'clarification');
  assert.equal(fallbackDraft({prompt:'Quiero mostrar los horarios',language:'es'}).kind,'clarification');
  assert.equal(fallbackDraft({prompt:'Quiero mostrar los horarios',answer:'Horario: lunes a sábado 9 a 18',language:'es'}).kind,'proposal');
  assert.equal(fallbackDraft({prompt:'Quiero vender ropa con catálogo y precios',language:'es'}).kind,'clarification');
  const draft=fallbackDraft({prompt:'Quiero vender ropa con catálogo y precios',answer:'Productos: camiseta=50000, pantalón=70000',language:'es'});
  assert(draft.kind==='proposal');assert.equal(draft.definition.steps.find(s=>s.kind==='Catalog')?.config?.products?.[0]?.price,50000);
  assert.equal(fallbackDraft({prompt:'Necesito cobrar pagos automáticos',language:'es'}).kind,'clarification');
});
test('RAG retrieves core and relevant rules with source provenance',()=>{
  const rules=retrieveRules('Quiero vender ropa con catálogo y pedido');
  assert(['graph','capabilities','review','orders','products'].every(id=>rules.some(r=>r.id===id)));
  assert(rules.every(r=>r.source.startsWith('docs/')));
});
test('validation rejects malformed graphs, unsupported configuration and invented product facts',()=>{
  assert.throws(()=>validateProposal({kind:'proposal',message:'test',warnings:[],definition:{schemaVersion:1,name:'Invalid',steps:[]}},''));
  const valid=fallbackDraft({prompt:example,language:'es'});assert(valid.kind==='proposal');
  const changed=structuredClone(valid);
  changed.definition.steps.find(s=>s.kind==='Order')!.config!.confirmation='automatic';
  assert.throws(()=>validateProposal(changed,example),/Automatic order/);
  const graph=structuredClone(valid);graph.definition.steps[0]!.choices[0]!.to='missing';
  assert.throws(()=>validateProposal(graph,example));
});
test('tenant role authorization occurs before model and default mode has no network',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('no network');});
  let role='operator';
  const biz={find:async()=>({role})} as unknown as BusinessesService;
  const service=new OttiService(biz,new OttiModel(new ConfigService({OTTI_MODE:'rules'})));
  await assert.rejects(()=>service.propose({subject:randomUUID(),email:null},randomUUID(),{prompt:example}),/Only business owners/);
  role='owner';
  const result=await service.propose({subject:randomUUID(),email:null},randomUUID(),{prompt:example});
  assert.equal(result.source,'rules');assert.equal(calls,0);assert(result.requiresReview);
  await assert.rejects(()=>service.propose({subject:randomUUID(),email:null},randomUUID(),{prompt:'x'}),/Provide a prompt/);
});
test('local and remote adapter URLs are configured by server, with opt-in and invalid-model fallback',async(t)=>{
  assert.equal(modelEndpoint('http://127.0.0.1:11434/v1','local',false),'http://127.0.0.1:11434/v1/chat/completions');
  assert.throws(()=>modelEndpoint('https://provider.example/v1','local',false));
  assert.throws(()=>modelEndpoint('https://provider.example/v1','remote',false));
  assert.throws(()=>modelEndpoint('https://user:secret@provider.example/v1','remote',true));
  assert.equal(modelEndpoint('https://provider.example/v1','remote',true),'https://provider.example/v1/chat/completions');
  let called='';
  t.mock.method(globalThis,'fetch',async(url:string)=>{called=String(url);return Response.json({choices:[{message:{content:JSON.stringify({kind:'proposal',message:'bad',warnings:[],definition:{schemaVersion:1,name:'bad',steps:[]}})}}]});});
  const service=new OttiService({find:async()=>({role:'owner'})} as unknown as BusinessesService,new OttiModel(new ConfigService({OTTI_MODE:'local',OTTI_BASE_URL:'http://127.0.0.1:11434/v1',OTTI_MODEL:'fixture'})));
  const result=await service.propose({subject:randomUUID(),email:null},randomUUID(),{prompt:example});
  assert.equal(called,'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(result.source,'rules');assert('fallbackReason' in result);assert.equal(result.fallbackReason,'model_unavailable_or_invalid');
});
