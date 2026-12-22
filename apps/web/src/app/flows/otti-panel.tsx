'use client';
import { useEffect, useRef, useState } from 'react';
import { parseFlowDefinition, publicationError, type FlowDefinition } from '@wa/contracts';

type Proposal = {kind:'clarification';message:string;questions:string[]} | {kind:'proposal';message:string;warnings:string[];definition:FlowDefinition};
type Result=Proposal&{source:'rules'|'llm';references:{id:string;source:string}[];fallbackReason?:string};
export function OttiPanel({businessId,enabled,t,onApply}:{businessId:string;enabled:boolean;t:(en:string,es:string)=>string;onApply:(definition:FlowDefinition)=>boolean}){
  const [prompt,setPrompt]=useState(''),[answer,setAnswer]=useState(''),[result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const canSubmit=enabled&&!busy&&prompt.trim().length>=3;
  async function propose(){
    if(!canSubmit)return;
    const controller=new AbortController();request.current?.abort();request.current=controller;
    setBusy(true);setError('');
    try{
      const response=await fetch('/api/businesses/'+businessId+'/otti/propose',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,answer:answer||undefined,language:t('en','es')}),cache:'no-store',signal:controller.signal});
      if(!response.ok)throw new Error(response.status===403?t('Only owners and admins may generate drafts.','Solo propietarios y administradores pueden generar borradores.'):t('Could not generate a proposal. Your draft is unchanged.','No pudimos generar una propuesta. Tu borrador sigue intacto.'));
      const data=await response.json() as Result;
      if(data.kind==='proposal'){
        data.definition=parseFlowDefinition(data.definition);
        if(publicationError(data.definition.steps))throw new Error(t('The generated graph is invalid.','El gráfico generado no es válido.'));
      }else if(data.kind!=='clarification')throw new Error(t('Invalid response.','Respuesta inválida.'));
      if(!controller.signal.aborted)setResult(data);
    }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:t('Proposal failed.','No se pudo generar.'));}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  return <section className="flow-manager otti-panel" aria-label="Otti">
    <h2>Otti · {t('Create a flow with help','Crea un flujo con ayuda')}</h2>
    <p>{t('Describe your business and what the customer should do. Otti retrieves platform rules, asks questions and prepares a proposal. Nothing is saved or published automatically.','Describe tu negocio y lo que debe hacer el cliente. Otti consulta las reglas de la plataforma, aclara dudas y prepara una propuesta. Nada se guarda ni se publica automáticamente.')}</p>
    <p className="form-feedback">{t('Do not enter customer data or credentials. A configured external model may receive the text you submit.','No ingreses datos personales de clientes ni credenciales. Si se habilitó un modelo externo, este puede recibir el texto que envías.')}</p>
    <label htmlFor="otti-prompt">{t('What flow do you need?','¿Qué flujo necesitas?')}</label>
    <textarea id="otti-prompt" rows={3} value={prompt} maxLength={3000} disabled={!enabled||busy} placeholder={t('Create a clothing store flow asking size, color and quantity.','Crea un flujo para mi tienda de ropa que pregunte talla, color y cantidad.')} onChange={e=>{setPrompt(e.target.value);setResult(null);setAnswer('');}}/>
    <button type="button" disabled={!canSubmit} onClick={()=>void propose()}>{busy?t('Preparing proposal…','Preparando propuesta…'):t('Ask Otti','Preguntar a Otti')}</button>
    {!enabled&&<p>{t('Select a business and use an owner or administrator account.','Selecciona un negocio con permisos de propietario o administrador.')}</p>}
    {error&&<p role="alert">{error}</p>}
    {result&&<div className="otti-result" aria-live="polite">
      <p><strong>{result.source==='rules'?t('Rule-based proposal (no model request)','Propuesta basada en reglas (sin solicitud a modelo)'):t('Model-assisted proposal','Propuesta asistida por modelo')}</strong></p>
      {result.fallbackReason&&<p>{t('The configured model was unavailable or invalid; Otti used its built-in rules instead.','El modelo configurado no respondió correctamente; Otti utilizó sus reglas integradas.')}</p>}
      <p>{result.message}</p>
      {result.kind==='clarification'?<>
        <ul>{result.questions.map((q,i)=><li key={i}>{q}</li>)}</ul>
        <label htmlFor="otti-answer">{t('Your answer','Tu respuesta')}</label><textarea id="otti-answer" rows={3} value={answer} maxLength={2000} disabled={!enabled||busy} onChange={e=>setAnswer(e.target.value)}/>
        <button type="button" disabled={!canSubmit||!answer.trim()} onClick={()=>void propose()}>{t('Continue with answer','Continuar con la respuesta')}</button>
      </>:<>
        <h3>{result.definition.name} · {result.definition.steps.length} {t('steps','pasos')}</h3>
        <ol>{result.definition.steps.map(step=><li key={step.id}><strong>{step.kind}</strong>: {step.text||step.id}{step.choices.length>0&&<small> → {step.choices.map(c=>c.label+' ('+c.to+')').join(', ')}</small>}</li>)}</ol>
        <ul>{result.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>
        <button type="button" disabled={!enabled||busy} onClick={()=>{if(onApply(result.definition))setResult(null);}}>{t('Open as a new draft for review','Abrir como borrador nuevo para revisar')}</button>
      </>}
      <details><summary>{t('Platform rules used','Reglas de plataforma consultadas')}</summary><ul>{result.references.map(r=><li key={r.id}>{r.source}</li>)}</ul></details>
    </div>}
  </section>;
}
