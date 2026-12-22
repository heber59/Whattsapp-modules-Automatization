import { type FlowDefinition, type FlowStep, parseFlowDefinition, publicationError } from '@wa/contracts';
import { z } from 'zod';
import { createFlow } from './flows.rules';
export const ottiInput=z.object({prompt:z.string().trim().min(3).max(3000),answer:z.string().trim().max(2000).optional(),language:z.enum(['es','en']).default('es')}).strict();
export type OttiInput=z.infer<typeof ottiInput>;
export type OttiDraft = {kind:'clarification';message:string;questions:string[]} | {kind:'proposal';message:string;warnings:string[];definition:FlowDefinition};
const modelShape=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('clarification'),message:z.string().min(1).max(1000),questions:z.array(z.string().min(1).max(500)).min(1).max(4)}).strict(),
  z.object({kind:z.literal('proposal'),message:z.string().min(1).max(1000),warnings:z.array(z.string().max(500)).max(8),definition:z.unknown()}).strict(),
]);
export function validateProposal(value:unknown,prompt:string):OttiDraft {
  if(Buffer.byteLength(JSON.stringify(value)??'','utf8')>65536)throw new Error('Proposal too large');
  const parsed=modelShape.parse(value);
  if(parsed.kind==='clarification')return parsed;
  const definition=parseFlowDefinition(parsed.definition);
  const strict=createFlow.parse({name:definition.name,steps:definition.steps});
  const issue=publicationError(strict.steps);
  if(issue)throw new Error(issue);
  // Proposed external effects fail closed unless the user supplied exact values.
  for(const step of strict.steps){
    if(['Document','Image'].includes(step.kind)&&!prompt.includes(step.config?.url??'__missing__'))throw new Error('Unprovided media URL');
    if(step.config?.notificationChannel==='whatsapp')throw new Error('External template alerts must be configured manually');
    if(step.kind==='Catalog'&&step.config?.products?.some(p=>!prompt.toLowerCase().includes(p.name.toLowerCase())||!prompt.includes(String(p.price))))throw new Error('Unprovided catalog facts');
    if(step.kind==='Order'&&step.config?.confirmation!=='human'&&!/confirmaci[oó]n autom[aá]tica|automatic confirmation/i.test(prompt))throw new Error('Automatic order confirmation not requested');
  }
  return {...parsed,definition:{schemaVersion:1,...strict}};
}
export function fallbackDraft(input:OttiInput):OttiDraft {
  const raw=[input.prompt,input.answer??''].join('\n'), text=raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const tr=(es:string,en:string)=>input.language==='es'?es:en;
  const clarify=(...questions:string[]):OttiDraft=>({kind:'clarification',message:tr('Para crear un flujo útil necesito confirmar estos datos.','To create a useful flow I need to confirm these details.'),questions});
  const apparel=/\b(ropa|calzado|clothing)\b/.test(text);
  const captureSize=apparel||/\b(size|talla)\b/.test(text),captureColor=/\b(ropa|color|colour|clothing)\b/.test(text);
  const order=/\b(pedido[s]?|venta[s]?|vender|comprar|order[s]?|buy|sell|shop|ropa|calzado)\b/.test(text);
  const appointment=/\b(cita[s]?|reserva[s]?|appointment[s]?|booking)\b/.test(text);
  const human=/\b(asesor|asesoria|humano|soporte|atencion|advisor|human|support)\b/.test(text);
  const hours=/\b(horario[s]?|hours|opening)\b/.test(text);
  const exactHours=raw.match(/(?:horario|hours)\s*:\s*([^\n;]{3,100})/i)?.[1];
  const exactOptions=raw.match(/(?:opciones|options)\s*:\s*([^\n;]{3,300})/i)?.[1]?.split(',').map(v=>v.trim()).filter(Boolean);
  const exactMedia=raw.match(/https:\/\/[^\s,;]+/i)?.[0];
  const productText=raw.match(/(?:productos|products)\s*:\s*([^\n;]{3,1000})/i)?.[1];
  const products=productText?.split(',').map((item,i)=>{
    const match=item.trim().match(/^([^=]{1,100})=(\d{1,10})$/);
    return match?{id:'p'+i,name:match[1]!.trim(),price:Number(match[2])}:null;
  });
  const catalog=products&&products.length<=20&&products.every(p=>p!==null)?products.filter(p=>p!==null):null;
  const manual=/\b(cotizar con asesor|sin precios|solo solicitud|manual quote|no prices|request only)\b/.test(text);
  const faq=/\b(menu|preguntas|faq|informacion|information|consultas)\b/.test(text);
  const missing:string[]=[];
  if(/\b(pago[s]?|payment[s]?|stripe|wompi|mercado pago|cobrar)\b/.test(text)&&!manual)missing.push(tr('Los cobros automáticos no están disponibles como nodo. ¿Quieres registrar la solicitud y confirmar el pago con un asesor?', 'Automatic payments are not a flow node. Collect the request and confirm payment with an advisor instead?'));
  if(/\b(pdf|documento|imagen|foto|image|document)\b/.test(text)&&!exactMedia)missing.push(tr('Para agregar imágenes o documentos, indica su URL HTTPS pública. En modo local, puedes añadirlos después en el editor.', 'Provide a public HTTPS URL for media; the local editor can add these nodes manually.'));
  if(/\b(catalogo|catalog|precio[s]?|price[s]?|total|calcular|calculate|envio[s]?|shipping)\b/.test(text)&&!catalog&&!manual)missing.push(tr('Escribe «Productos: camiseta=50000, pantalón=70000», o responde «cotizar con asesor» para registrar una solicitud sin precios ni total.', 'Please provide exact products, prices or shipping rules. Otherwise, collect a request for a human quote?'));
  if(hours&&!exactHours)missing.push(tr('Escribe el horario exacto como «Horario: lunes a sábado, 9 a 18».','Enter the exact hours as “Hours: Monday to Saturday, 9 to 6”.'));
  if(missing.length)return clarify(...missing.slice(0,4));
  if(!order&&!appointment&&!human&&!hours&&!faq&&!exactOptions&&!exactMedia&&!catalog)return clarify(tr('¿Tu negocio necesita recibir pedidos, atender preguntas, registrar citas o contactar a un asesor?','Does your business need order intake, FAQ, appointment requests or an advisor?'),tr('¿Qué información debe pedir al cliente y qué debe suceder al final?','What information should it collect, and what should happen at the end?'));
  if(faq&&!order&&!appointment&&!human&&!hours&&!exactOptions&&!exactMedia&&!catalog)return clarify(tr('Escribe las opciones de tu menú, por ejemplo «Opciones: horarios, catálogo, asesor». ¿Qué respuesta debe tener cada una?','List menu options and exact responses, e.g. “Options: hours, catalog, advisor”.'));
  const steps: FlowStep[]=[];
  const node=(id:string,kind:FlowStep['kind'],message:string,to?:string,config?:FlowStep['config']) => {
    const x=30+(steps.length%4)*260,y=30+Math.floor(steps.length/4)*155;
    const result:FlowStep={id,kind,text:message,x,y,choices:to?[{label:tr('Siguiente','Next'),to}]:[],...(config?{config}:{})};steps.push(result);return result;
  };
  node('start','Start',tr('¡Hola! Gracias por escribirnos.','Hello! Thanks for contacting us.'),'menu');
  const menu=node('menu','Menu',tr('¿Cómo podemos ayudarte?','How can we help?'));
  function option(label:string,to:string){menu.choices.push({label,to});}
  if(order || appointment || catalog){
    const sales=order||!!catalog;
    option(sales?tr('Hacer un pedido','Place an order'):tr('Solicitar una cita','Request an appointment'),'details');
    const intake: {id:string;variable:string;text:string;config:FlowStep['config']}[]=[];
    if(catalog)node('details','Catalog',tr('Elige un producto','Choose a product'),'capture1',{variable:'product',products:catalog});
    else intake.push({id:'details',variable:'requestDetails',text:sales?tr('¿Qué producto buscas?','What product are you looking for?'):tr('¿Qué servicio necesitas y para cuándo?','What service and preferred date do you need?'),config:{variable:'requestDetails',required:true,max:500}});
    if(sales&&captureSize)intake.push({id:'size',variable:'size',text:tr('¿Qué talla necesitas?','Which size do you need?'),config:{variable:'size',required:true,max:40}});
    if(sales&&captureColor)intake.push({id:'color',variable:'color',text:tr('¿Qué color prefieres?','Which color do you prefer?'),config:{variable:'color',required:true,max:80}});
    if(/\b(nombre|name)\b/.test(text))intake.push({id:'name',variable:'customerName',text:tr('¿Con qué nombre registramos la solicitud?','What name should we use for the request?'),config:{variable:'customerName',required:true,max:100}});
    if(sales)intake.push({id:'quantity',variable:'quantity',text:tr('¿Cuántas unidades necesitas?','How many units do you need?'),config:{variable:'quantity',inputType:'number',required:true,min:1,max:1000}});
    if(catalog)steps.find(s=>s.id==='details')!.choices[0]!.to=intake[0]!.id;
    intake.forEach((v,i)=>node(v.id,'Input',v.text,intake[i+1]?.id??'request',v.config));
    if(sales){
      const fields:Record<string,{var:string}>=Object.fromEntries(intake.map(v=>[v.variable,{var:v.variable}]));
      if(catalog)fields.product={var:'product'};
      node('request','Order',tr('Recibimos tu solicitud; revisaremos disponibilidad y condiciones.','Request received; we will check availability and terms.'),'decision',{confirmation:'human',fields});
      const decision=node('decision','Condition','',undefined,{condition:{left:{var:'orderStatus'},operator:'eq',right:'confirmed'}});
      decision.choices=[{label:'True',to:'approved'},{label:'False',to:'declined'}];
      node('approved','End',tr('Gracias, tu pedido fue confirmado.','Thank you, your order was confirmed.'));
      node('declined','End',tr('No pudimos confirmar el pedido. Puedes escribirnos nuevamente.','We could not confirm the order. Contact us again if needed.'));
    }else{
      node('request','Notify',tr('Solicitud de cita: {{requestDetails}}','Appointment request: {{requestDetails}}'),'end',{recipient:'owner',notificationChannel:'inbox'});
    }
  }
  if(exactMedia){option(tr('Ver documento o imagen','View media'),'media');node('media',/\b(imagen|foto|image)\b/.test(text)?'Image':'Document',tr('Consulta este archivo','View this file'),'end',{url:exactMedia});}
  if(hours&&exactHours){option(tr('Horario','Opening hours'),'hours');node('hours','Message',exactHours,'end');}
  if(exactOptions?.length){const labels=new Set(menu.choices.map(c=>c.label.toLowerCase()));for(const [i,label] of exactOptions.slice(0,8).entries()){if(labels.has(label.toLowerCase()))continue;labels.add(label.toLowerCase());option(label,'option'+i);node('option'+i,'Handoff',tr('Un asesor te ayudará con esta opción.','An advisor will help with this option.'),'end',{recipient:'owner',notificationChannel:'inbox'});}}
  if(human||!menu.choices.length){option(tr('Hablar con un asesor','Talk to an advisor'),'advisor');node('advisor','Handoff',tr('Un asesor continuará tu atención.','An advisor will assist you.'),'end',{recipient:'owner',notificationChannel:'inbox'});}
  if(steps.some(s=>s.choices.some(c=>c.to==='end')))node('end','End',tr('Gracias por escribirnos.','Thanks for contacting us.'));
  return validateProposal({kind:'proposal',message:tr('Preparé un flujo revisable. No se ha guardado ni publicado.','I prepared a reviewable flow. It has not been saved or published.'),warnings:[tr('Revisa el texto, datos que solicitas y condiciones comerciales; no se han inventado precios ni disponibilidad.','Review wording, requested information and commercial terms; no prices or availability were invented.'),tr('Los avisos se mantienen en la bandeja interna. El pedido es una solicitud pendiente de cotización; no se calcula un total automáticamente.','Notifications stay in the internal inbox. Orders are quotation requests; a total is not calculated automatically.')],definition:{schemaVersion:1,name:order||catalog?tr('Pedidos con Otti','Orders with Otti'):appointment?tr('Solicitudes de citas','Appointment requests'):tr('Atención con Otti','Service with Otti'),steps}},raw);
}
