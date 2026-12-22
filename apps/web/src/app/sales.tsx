'use client';

import { useEffect, useRef, useState } from 'react';
import { usePortal } from './portal';
import { ContactSection, PlansSection } from '../features/commercial/components';
import './sales.css';

function ConversationDemo() {
  const { t } = usePortal();
  const [shop, setShop] = useState(false);
  const [step, setStep] = useState<'menu' | 'order' | 'person' | 'done'>('menu');
  const [orderAsked, setOrderAsked] = useState(false);
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => { const element = chat.current; if (element) element.scrollTo({top: element.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); }, [step, shop]);
  const product = shop ? t('Canvas tote', 'Bolso de lona') : t('Lunch special', 'Almuerzo del día');
  const price = shop ? '$48.000' : '$18.000';
  const request = t('I want one', 'Quiero uno');
  const person = t('Ask a person', 'Hablar con alguien');
  const pickup = t('Pick up in store', 'Recoger en el local');
  return <section className="sample" aria-label={t('Interactive example', 'Ejemplo interactivo')}>
    <div className="sample-switch">
      {[t('Restaurant', 'Restaurante'), t('Shop', 'Tienda')].map((name, i) =>
        <button key={i} aria-pressed={shop === Boolean(i)} onClick={() => { setShop(Boolean(i)); setStep('menu'); setOrderAsked(false); }}>{name}</button>
      )}
    </div>
    <div className="sample-window">
      <div className="sample-title">
        <svg width="42" height="42" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="20" fill="#c9fb83" />
          <path d={shop ? 'M11 16h18l1 14H10l1-14ZM16 18v-4a4 4 0 0 1 8 0v4' : 'M9 26h22M11 23a9 9 0 0 1 18 0ZM20 14v-3M18 11h4'} stroke="#123e33" strokeWidth="2" fill="none" strokeLinecap="round"/>
        </svg>
        <strong>{shop ? 'Casa Palma' : 'Cocina de Ana'}</strong>
        <small>{t('Simulation', 'Simulación')}</small>
      </div>
      <div className="sample-chat" ref={chat} aria-live="polite">
        <span className="from-client">{shop ? t('Hi! How much is the bag?', '¡Hola! ¿Cuánto cuesta el bolso?') : t('Hi! What’s for lunch?', '¡Hola! ¿Qué hay de almuerzo?')}</span>
        <span><b>{product} · {price} COP</b><br />{shop ? t('Available in sand and black.', 'Lo tenemos en arena y negro.') : t('Chicken, rice, salad and juice.', 'Pollo, arroz, ensalada y jugo.')}</span>
        {orderAsked && <><span className="from-client">{request}</span><span>{t('Would you like to pick it up?', '¿Quieres recogerlo en el local?')}</span></>}
        {step === 'done' && <><span className="from-client">{pickup}</span><span>{t('Pickup request received. Our team will confirm availability.', 'Recibimos tu solicitud para recoger en el local. El equipo te confirmará la disponibilidad.')}</span></>}
        {step === 'person' && <><span className="from-client">{person}</span><span>{t('Your question is in the team’s inbox.', 'Tu consulta quedó en la bandeja del equipo.')}</span></>}
      </div>
      <div className="sample-options">
        {step === 'menu' && <button onClick={() => { setOrderAsked(true); setStep('order'); }}>{request}</button>}
        {step === 'order' && <button onClick={() => setStep('done')}>{pickup}</button>}
        {step === 'menu' || step === 'order'
          ? <button onClick={() => setStep('person')}>{person}</button>
          : <button onClick={() => { setStep('menu'); setOrderAsked(false); }}>↻ {t('Try again', 'Volver a probar')}</button>}
      </div>
    </div>
    <small>{t('Choose a reply to try the demo. No messages are sent.', 'Elige una respuesta para probar. No se envían mensajes.')}</small>
  </section>;
}

export default function HomePage() {
  const { t } = usePortal();
  const steps = [
    [t('Answer common questions', 'Responde lo de siempre'), t('Set up your hours, prices and delivery zones once in a visual editor.', 'Configura tus horarios, precios y barrios de cobertura en un editor visual.')],
    [t('Collect order details', 'Recoge los datos del pedido'), t('Ask about size, quantity or pickup, one step at a time.', 'Pregunta por la talla, la cantidad o la forma de entrega, paso a paso.')],
    [t('Bring in your team', 'Dale paso a tu equipo'), t('Send special requests to a person who can review the conversation.', 'Pasa las solicitudes especiales a una persona que pueda revisar la conversación.')]
  ];
  const questions = [
    [t('Can I connect my WhatsApp today?', '¿Puedo conectar mi WhatsApp hoy?'), t('The connection is in pilot testing and requires setup with Meta. Contact us to review your number and business needs.', 'La conexión está en piloto y requiere configuración con Meta. Escríbenos para revisar tu número y las necesidades de tu negocio.')],
    [t('Do I need to code?', '¿Necesito saber programar?'), t('Use the visual editor to connect questions, replies and options, then simulate the conversation before publishing.', 'En el editor visual conectas preguntas, respuestas y opciones. Puedes simular la conversación antes de publicar.')],
    [t('Will I be charged when I request a plan?', '¿Me cobran al solicitar un plan?'), t('No. We save your request for a personal follow-up. No subscription starts automatically.', 'No. Guardamos tu solicitud para contactarte. La suscripción no se activa automáticamente.')]
  ];
  return <main className="portal-home sales">
    <div className="sales-intro">
      <div>
        <span className="section-kicker"><span className="green-dot" />{t('FOR SMALL BUSINESSES IN COLOMBIA', 'PARA PEQUEÑOS NEGOCIOS EN COLOMBIA')}</span>
        <h1>{t('Keep every order in sight on', 'Que ningún pedido se pierda en')} <em>WhatsApp.</em></h1>
        <p>{t('Too many chats to keep up? Design automated replies, guide customers through their orders and let your team handle special requests.', '¿Te entran más chats de los que puedes atender? Diseña respuestas automáticas, guía a tus clientes en cada pedido y deja las consultas especiales en manos de tu equipo.')}</p>
        <div className="hero-actions">
          <a className="button-link" href="#contact">{t('Discuss my business', 'Hablar de mi negocio')} ↗</a>
          <a className="button-link" href="#plans">{t('View plans', 'Ver planes')} ↓</a>
        </div>
        <small>{t('Visual editor available now. WhatsApp connection in pilot testing.', 'Editor visual disponible. Conexión con WhatsApp en piloto.')}</small>
      </div>
      <ConversationDemo />
    </div>
    <section id="solutions" className="sales-steps">
      <h2>{t('From the first hello to a clear order', 'Del primer «hola» a un pedido claro')}</h2>
      <div className="solution-grid">{steps.map(([title, body], i) =>
        <article key={title}><b>0{i + 1}</b><h3>{title}</h3><p>{body}</p></article>
      )}</div>
    </section>
    <section id="purpose" className="sales-faq">
      <h2>{t('Before you get started', 'Antes de empezar')}</h2>
      <div>{questions.map(([question, answer]) =>
        <details key={question}><summary>{question}</summary><p>{answer}</p></details>
      )}</div>
    </section>
    <PlansSection />
    <ContactSection />
  </main>;
}
