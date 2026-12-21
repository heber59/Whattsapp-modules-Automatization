'use client';
import { usePortal } from '../portal';
import { useState } from 'react';
import { parseFlowDefinition, type FlowNodeConfig, type FlowStepKind } from '@wa/contracts';
export function defaultConfig(kind:FlowStepKind, t:(en:string, es:string)=>string):FlowNodeConfig|undefined {
 switch(kind){
 case 'Input':return {variable:'customer_name',inputType:'text',required:true};
 case 'Set':return {variable:'value',value:''};
 case 'Calculate':return {variable:'total',expression:{op:'add',args:[{var:'subtotal'},{var:'shipping'}]}};
 case 'Condition':return {condition:{left:{var:'location'},operator:'eq',right:'local'}};
 case 'Document':return {url:'https://example.com/catalog.pdf',filename:'catalog.pdf'};
 case 'Image':return {url:'https://example.com/product.jpg'};
 case 'Catalog':return {variable:'product',products:[{id:'shirt',name:t('Shirt', 'Camisa'),price:50000}]};
 case 'Cart':return {cartOperation:'add',quantity:1};
 case 'Order':return {confirmation:'automatic',fields:{name:{var:'customer_name'},total:{var:'total'}}};
 case 'Notify':case 'Handoff':return {notificationChannel:'inbox',recipient:'owner',message:t('Customer {{customer_name}} needs attention.', '{{customer_name}} necesita atención.')};
 default:return undefined;
 }
}
const descriptions:Partial<Record<FlowStepKind,string>>={Input:'Save a customer answer to a variable. Choose the data and validation your business needs.',Set:'Assign a literal value or variable expression.',Calculate:'Use add, subtract, multiply, or divide with numeric values and variables. No executable code.',Condition:'The first connection is true; the second is false.',Document:'Send a publicly reachable HTTPS PDF/document.',Image:'Send a publicly reachable HTTPS image.',Catalog:'Define available products and prices. The business controls availability.',Cart:'Add or remove a selected product, or clear the cart.',Order:'Choose automatic confirmation or human approval and select the data to persist.',Notify:'Notify the business owner or responsible advisor in the workspace or on WhatsApp.',Handoff:'Pause the bot and notify the responsible operator. The connection is the continuation after controlled resumption.'};
const descriptionsEs: Partial<Record<FlowStepKind, string>> = {
  Input: 'Guarda la respuesta del cliente en una variable. Elige el tipo de dato y cómo validarlo.',
  Set: 'Asigna un valor fijo o una expresión con variables.',
  Calculate: 'Suma, resta, multiplica o divide números y variables sin ejecutar código.',
  Condition: 'La primera conexión se usa si se cumple la condición y la segunda si no se cumple.',
  Document: 'Envía un PDF o documento con una dirección HTTPS pública.',
  Image: 'Envía una imagen con una dirección HTTPS pública.',
  Catalog: 'Define los productos y sus precios. Tu negocio controla la disponibilidad.',
  Cart: 'Agrega o elimina un producto seleccionado, o vacía el carrito.',
  Order: 'Elige entre confirmación automática y aprobación manual. Selecciona los datos que quieres guardar.',
  Notify: 'Avisa al propietario o asesor en el espacio del negocio o por WhatsApp.',
  Handoff: 'Pausa el bot y avisa al asesor. La conexión indica dónde continuar al reanudar la conversación.',
};
const optionLabels: Record<string, string> = {
  text: 'Texto', number: 'Número', email: 'Correo electrónico', phone: 'Teléfono',
  add: 'Agregar', remove: 'Eliminar', clear: 'Vaciar',
};
export function NodeConfigEditor({kind,config,onChange,onValidity}:{kind:FlowStepKind;config?:FlowNodeConfig;onChange:(c:FlowNodeConfig)=>void;onValidity:(valid:boolean)=>void}){
 const { t } = usePortal();
 const [raw,setRaw]=useState(()=>JSON.stringify(config??defaultConfig(kind, t)??{},null,2));
 const [error,setError]=useState('');
 const update=(change:Partial<FlowNodeConfig>)=>{const next={...config,...change};onChange(next);setRaw(JSON.stringify(next,null,2));setError('');onValidity(true);};
 if(!descriptions[kind])return null;
 return <section className="node-config"><p>{t(descriptions[kind], descriptionsEs[kind] ?? descriptions[kind])}</p>
 {['Input','Set','Calculate','Catalog'].includes(kind)&&<label>Variable<input value={config?.variable??''} maxLength={80} onChange={e=>update({variable:e.target.value})}/></label>}
 {kind==='Input'&&<><label>{t('Answer type', 'Tipo de respuesta')}<select value={config?.inputType??'text'} onChange={e=>update({inputType:e.target.value as FlowNodeConfig['inputType']})}>{['text','number','email','phone'].map(v=><option key={v} value={v}>{t(v, optionLabels[v] ?? v)}</option>)}</select></label><label><input type="checkbox" checked={config?.required??false} onChange={e=>update({required:e.target.checked})}/>{t('Required answer', 'Respuesta obligatoria')}</label>{(['min','max'] as const).map(field=><label key={field}>{field==='min'?t('Minimum length/value','Longitud o valor mínimo'):t('Maximum length/value','Longitud o valor máximo')}<input type="number" value={config?.[field]??''} onChange={e=>update({[field]:e.target.value===''?undefined:Number(e.target.value)})}/></label>)}</>}
 {['Document','Image'].includes(kind)&&<><label>{t('Media URL', 'URL del archivo')}<input type="url" value={config?.url??''} onChange={e=>update({url:e.target.value})}/></label>{kind==='Document'&&<label>{t('Filename', 'Nombre del archivo')}<input value={config?.filename??''} onChange={e=>update({filename:e.target.value})}/></label>}</>}
 {kind==='Order'&&<label>{t('Confirmation', 'Confirmación')}<select value={config?.confirmation??'automatic'} onChange={e=>update({confirmation:e.target.value as 'automatic'|'human'})}><option value="automatic">{t('Automatic', 'Automática')}</option><option value="human">{t('Human approval', 'Aprobación manual')}</option></select></label>}
 {['Notify','Handoff'].includes(kind)&&<>
 <label>{t('Send notification to', 'Enviar aviso a')}<select value={config?.notificationChannel??'inbox'} onChange={e=>update({notificationChannel:e.target.value as 'inbox'|'whatsapp',recipient:e.target.value==='inbox'?'owner':'',...(e.target.value==='whatsapp'?{templateLanguage:config?.templateLanguage??'en_US'}:{})})}><option value="inbox">{t('Business workspace', 'Espacio del negocio')}</option><option value="whatsapp">{t('Owner or advisor WhatsApp', 'WhatsApp del propietario o asesor')}</option></select></label>
 {config?.notificationChannel==='whatsapp'?<>
 <label>{t('Owner or advisor phone', 'Teléfono del propietario o asesor')}<input type="tel" autoComplete="off" placeholder="+573001234567" pattern="\+[1-9][0-9]{6,14}" value={config?.recipient??''} onChange={e=>update({recipient:e.target.value})}/></label>
 <p>{t('Use a phone number that agreed to receive these alerts. Configure an approved WhatsApp message template with one body field for the notification below.', 'Usa el número de una persona que haya aceptado recibir estos avisos. Configura una plantilla aprobada de WhatsApp con un campo en el cuerpo para el aviso de abajo.')}</p>
 <label>{t('Approved template name', 'Nombre de la plantilla aprobada')}<input placeholder="advisor_notification" value={config?.templateName??''} maxLength={512} onChange={e=>update({templateName:e.target.value})}/></label>
 <label>{t('Template language', 'Idioma de la plantilla')}<input placeholder="en_US" value={config?.templateLanguage??''} maxLength={16} onChange={e=>update({templateLanguage:e.target.value})}/></label>
 </>:<label>{t('Workspace recipient', 'Destinatario en el espacio del negocio')}<input value={config?.recipient??'owner'} onChange={e=>update({recipient:e.target.value})}/></label>}
 <label>{t('Notification text', 'Texto del aviso')}<textarea value={config?.message??''} maxLength={config?.notificationChannel==='whatsapp'?1024:4000} onChange={e=>update({message:e.target.value})}/></label>
 </>}
 {kind==='Cart'&&<label>{t('Operation', 'Operación')}<select value={config?.cartOperation??'add'} onChange={e=>update({cartOperation:e.target.value as 'add'|'remove'|'clear'})}>{['add','remove','clear'].map(v=><option key={v} value={v}>{t(v, optionLabels[v] ?? v)}</option>)}</select></label>}
 <label>{t('Configuration JSON', 'Configuración JSON')}<textarea rows={12} spellCheck={false} value={raw} onChange={e=>{const value=e.target.value;setRaw(value);try{const parsed:unknown=JSON.parse(value);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Use a JSON object.');const definition=parseFlowDefinition({schemaVersion:1,name:'Node',steps:[{id:'config',kind,text:'',x:0,y:0,choices:[],config:parsed}]});onChange(definition.steps[0]!.config!);setError('');onValidity(true);}catch{setError('Invalid JSON or node configuration. Fix it before saving or changing steps.');onValidity(false);}}}/></label>
 <small>Variables: {'{{customer_name}}'}. {t('Expressions', 'Expresiones')}: {'{"var":"shipping"}'} {t('or', 'o')} {'{"op":"add","args":[1000,{"var":"shipping"}]}'}.</small>{error&&<p role="alert">{t(error, 'El JSON o la configuración del paso no son válidos. Corrígelos antes de guardar o cambiar de paso.')}</p>}
 </section>
}
