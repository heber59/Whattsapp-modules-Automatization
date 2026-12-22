'use client';
import { useEffect,useState } from 'react';
import { usePortal } from '../../app/portal';
type Plan = {id:string;name:string;price:number;currency:string;interval:string};
type Billing = {
  plan:Plan;
  plans:Plan[];
  checkoutAvailable:boolean;
  canManage:boolean;
  subscription:{status:string;paidUntil:string|null;trialUntil:string|null;entitled:boolean;checkoutUrl:string|null}|null;
};
export function BillingPanel({businessId}:{businessId:string}) {
  return <BusinessBilling key={businessId} businessId={businessId}/>;
}
function BusinessBilling({businessId}:{businessId:string}) {
  const {t}=usePortal();
  const [choice,setChoice]=useState('basic');
  const [state,setState]=useState<Billing|null>(null);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState(false);
  const [confirmCancel,setConfirmCancel]=useState(false);
  const base='/api/businesses/'+encodeURIComponent(businessId)+'/billing';
  useEffect(()=>{
    const controller=new AbortController();
    void fetch(base,{cache:'no-store',signal:controller.signal}).then(async response=>{
      if(!response.ok) throw new Error();
      const next=await response.json() as Billing;
      if(!controller.signal.aborted) {setState(next);setError(false);}
    }).catch(()=>{if(!controller.signal.aborted) setError(true);});
    return ()=>controller.abort();
  },[base]);
  async function action(name:'checkout'|'cancel'|'refresh') {
    setPending(true);setError(false);
    try {
      const body=JSON.stringify(name==='checkout'?{plan:choice}:{});
      const response=await fetch(base+'/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body,cache:'no-store'});
      if(!response.ok) throw new Error();
      setState(await response.json() as Billing);
      setConfirmCancel(false);
    } catch {setError(true);}
    finally {setPending(false);}
  }
  const s=state?.subscription;
  const choosing=!s||s.status==='trialing';
  const selected=choosing?state?.plans?.find(plan=>plan.id===choice):state?.plan;
  const label=(plan:Plan)=>{
    const price=plan.price.toLocaleString(t('en-US','es-CO'));
    const name=plan.id==='full-access'?t('Full access','Acceso completo'):plan.name;
    return name+' · '+plan.currency+' '+price+' / '+t('month','mes');
  };
  return <article className="account-card" aria-busy={pending}><h2>{t('Billing','Suscripción')}</h2>
    {error&&<p role="alert">{t('Billing could not be confirmed. Refresh before retrying or contact support.','No se pudo confirmar la suscripción. Actualiza antes de reintentar o contacta soporte.')}</p>}
    {!state&&!error&&<p role="status">{t('Checking billing…','Consultando la suscripción…')}</p>}
    {state&&<>
      {s&&<p>{label(state.plan)}</p>}
      {choosing&&(state.plans?.length?<label>{t('Monthly plan','Plan mensual')}
        <select className="channel-business-select" value={choice} disabled={pending} onChange={event=>setChoice(event.target.value)}>
          {state.plans.map(plan=><option key={plan.id} value={plan.id}>{label(plan)}</option>)}
        </select>
      </label>:<p role="alert">{t('Plans are unavailable. Reload to try again.','Los planes no están disponibles. Recarga para volver a intentar.')}</p>)}
      {selected?.id==='pro'&&<p>{t('Once configured, AI replies to your WhatsApp messages.','Una vez configurada, la IA responde tus mensajes de WhatsApp.')}</p>}
      <p>{t('Status: ','Estado: ')}{s ? t(s.status,({trialing:'prueba gratuita',creating:'en proceso',pending:'pago pendiente',authorized:'autorizada',paused:'pausada',cancelled:'cancelada',review:'en revisión'})[s.status]??s.status) : t('No subscription','Sin suscripción')}</p>
      <p>{s?.entitled?t('Access confirmed','Acceso confirmado'):t('Paid access not confirmed','Acceso de pago no confirmado')}</p>
      {s?.paidUntil&&<p>{t('Paid through: ','Pago confirmado hasta: ')}{new Date(s.paidUntil).toLocaleDateString()}</p>}
      {s?.trialUntil&&<p>{t('Trial until: ','Prueba hasta: ')}{new Date(s.trialUntil).toLocaleDateString()}</p>}
      {!state.checkoutAvailable&&<p>{t('Online payments are not enabled. No charge is made.','El pago en línea no está habilitado. No se realiza ningún cobro.')}</p>}
      {state.checkoutAvailable&&state.canManage&&<>
        {choosing&&<button disabled={pending||!selected} onClick={()=>void action('checkout')}>{t('Prepare monthly checkout','Preparar pago mensual')}</button>}
        {s?.status==='pending'&&s.checkoutUrl&&<a className="button-link" href={s.checkoutUrl} rel="noreferrer">{t('Continue to Mercado Pago','Continuar a Mercado Pago')} ↗</a>}
        {s&&s.status!=='trialing'&&s.status!=='creating'&&s.status!=='review'&&<button className="secondary-button" onClick={()=>void action('refresh')} disabled={pending}>{t('Refresh status','Actualizar estado')}</button>}
        {s&&['pending','authorized','paused'].includes(s.status)&&(!confirmCancel?<button className="secondary-button" onClick={()=>setConfirmCancel(true)} disabled={pending}>{t('Cancel subscription…','Cancelar suscripción…')}</button>:
          <p>{t('Cancel future recurring payments and deactivate access?','¿Cancelar los cobros recurrentes y desactivar el acceso?')} <button disabled={pending} onClick={()=>void action('cancel')}>{t('Confirm cancellation','Confirmar cancelación')}</button> <button className="secondary-button" disabled={pending} onClick={()=>setConfirmCancel(false)}>{t('Keep subscription','Conservar suscripción')}</button></p>)}
        <small>{t('Only the payment provider confirms the payment. Returning from checkout does not activate access.','Solo el proveedor confirma el pago. Regresar del pago no activa el acceso.')}</small>
      </>}
    </>}
  </article>;
}
