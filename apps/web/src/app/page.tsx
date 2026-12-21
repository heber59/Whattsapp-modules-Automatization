import type { Metadata } from 'next';
import Sales from './sales';
import { publicOrigin } from './public-origin';

export const dynamic = 'force-dynamic';

const title = 'Ventas y pedidos por WhatsApp para pymes en Colombia | Whattsapp Automatization';
const description = 'Automatiza preguntas frecuentes, toma pedidos y pasa la conversación a tu equipo. Prueba los ejemplos de tienda y restaurante y consulta planes en pesos colombianos.';

export function generateMetadata(): Metadata {
  const url = publicOrigin();
  return {
    title, description,
    robots: { index: true, follow: true },
    alternates: url ? { canonical: url } : undefined,
    openGraph: { title, description, url, locale: 'es_CO', type: 'website' },
  };
}

export default function Home() {
  const software = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Whattsapp Automatization',
    url: publicOrigin(),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: ['es-CO', 'en'],
    description,
    featureList: ['Flujos de conversación configurables', 'Captura de pedidos', 'Atención por asesores'],
  };
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(software).replace(/</g, '\\u003c') }} />
    <Sales />
  </>;
}
