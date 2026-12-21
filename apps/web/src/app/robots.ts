import type { MetadataRoute } from 'next';
import { publicOrigin } from './public-origin';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const origin = publicOrigin();
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
    sitemap: origin ? origin + '/sitemap.xml' : undefined,
  };
}
