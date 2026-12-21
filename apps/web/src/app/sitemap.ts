import type { MetadataRoute } from 'next';
import { publicOrigin } from './public-origin';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = publicOrigin();
  return origin ? [{ url: origin + '/' }] : [];
}
