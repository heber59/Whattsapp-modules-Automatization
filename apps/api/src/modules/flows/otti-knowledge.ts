/** Versioned, small-domain lexical retrieval; no external embeddings or customer corpus. */
export const knowledge = [
  {id:'graph',source:'docs/flows.md#validation-and-versioning',keywords:'flujo flow nodos menu inicio final validar pasos conectar',text:'One Start, all nodes reachable, each path reaches End. End has no choices; Menu has labelled choices; Condition two ordered true/false; other nodes one continuation. No automatic cycles. 200 steps, 64 KiB, 20 choices, 4000 chars text.'},
  {id:'capabilities',source:'docs/flows.md#implemented-contract',keywords:'crear flujo flow catalogo pdf imagen espera codigo timer pago',text:'Only Start, Message, Menu, End, Input, Set, Condition, Calculate, Document, Image, Catalog, Cart, Order, Notify, Handoff are implemented. No timers, arbitrary code, HTTP actions or automatic external payment.'},
  {id:'orders',source:'docs/operations-and-authoring.md#node-configuration',keywords:'pedido venta vender comprar order shop servicio reserva cita talla cantidad cliente',text:'Input captures configured safe variables (text, number, email, phone). Order uses configured fields and confirmation mode. Human confirmation pauses; branch on orderStatus confirmed/cancelled after resumption. Never invent prices, availability or commercial rules.'},
  {id:'products',source:'docs/product-scope.md#merchant-configuration',keywords:'catalogo producto stock precio costo total shipping envio domicilio inventario',text:'Catalog requires explicit product names and nonnegative prices; cart and calculations need defined values. Merchants own stock and shipping decisions. Ask for missing prices/rules instead of inventing.'},
  {id:'media',source:'docs/operations-and-authoring.md#node-configuration',keywords:'pdf documento imagen foto media link',text:'Document and Image require user-supplied public HTTPS links. Do not network-fetch or invent links.'},
  {id:'handoff',source:'docs/operations-and-authoring.md#operations',keywords:'asesor humano soporte contacto advisor handoff notificar confirmacion',text:'Handoff pauses and creates an inbox notice. Notify defaults to inbox. WhatsApp alerts require provided E.164 recipient, approved template and language. Provider acceptance is not delivery.'},
  {id:'review',source:'docs/flows.md#programmatic-authoring',keywords:'publicar guardar aplicar draft revision simulacion preview',text:'Propose and simulate without side effects. Human reviews, applies to draft, explicitly saves, publishes an immutable version and assigns WhatsApp separately. Do not publish or mutate automatically.'},
] as const;
type Knowledge = typeof knowledge[number];
const tokenize = (value:string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]+/g) ?? [];
export function retrieveRules(prompt:string): Knowledge[] {
  const words=new Set(tokenize(prompt));
  const core=knowledge.filter(r=>['graph','capabilities','review'].includes(r.id));
  const relevant=knowledge.filter(r=>!core.includes(r)).sort((a,b)=>score(b)-score(a)).filter(r=>score(r)>0).slice(0,3);
  return [...core,...relevant];
  function score(rule:Knowledge){return tokenize(rule.keywords).filter(w=>words.has(w)).length*10;}
}
