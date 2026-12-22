import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const plans = [
  { id:'basic', name:'Basic', price:59000, currency:'COP', interval:'month' },
  { id:'pro', name:'Pro', price:89000, currency:'COP', interval:'month' },
] as const;
export type OfferedPlan = typeof plans[number];
const legacy = { id: 'full-access', name: 'Full access', price: 50000, currency: 'COP', interval: 'month' } as const;
export const catalog = { 'full-access':legacy, basic:plans[0], pro:plans[1] };
export const providerId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
export const providerNumericId = z.union([providerId, z.number().int().positive().safe().transform(String)]);
export const providerDate = z.iso.datetime({ offset: true }).transform(value => new Date(value));
const amount = z.union([z.number(), z.string().regex(/^\d+(?:\.0+)?$/).transform(Number)]).pipe(z.literal([legacy.price,plans[0].price,plans[1].price]));

export const subscriptionResponse = z.object({
  id: providerId,
  external_reference: z.uuid(),
  version: z.number().int().nonnegative().safe(),
  status: z.enum(['pending', 'authorized', 'paused', 'cancelled']),
  init_point: z.url().optional(),
  auto_recurring: z.object({ frequency: z.literal(1), frequency_type: z.literal('months'), currency_id: z.literal('COP'), transaction_amount: amount }),
});
export const chargeResponse = z.object({
  id: providerNumericId,
  preapproval_id: providerId,
  external_reference: z.uuid(),
  currency_id: z.literal('COP'),
  transaction_amount: amount,
  debit_date: providerDate,
  last_modified: providerDate,
  payment: z.object({ id: providerNumericId }).nullish(),
});
export const paymentResponse = z.object({
  id: providerNumericId,
  status: z.string(),
  currency_id: z.literal('COP'),
  transaction_amount: amount,
  transaction_amount_refunded: z.number().min(0),
  date_last_updated: providerDate,
  date_approved: providerDate.nullish(),
});
export const notice = z.object({
  type: z.enum(['subscription_preapproval','subscription_authorized_payment','payment']),
  data: z.object({ id: providerNumericId }),
});
export type ProviderSubscription = z.infer<typeof subscriptionResponse>;
export type ProviderCharge = z.infer<typeof chargeResponse>;
export type ProviderPayment = z.infer<typeof paymentResponse>;

export function validCheckoutUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.mercadopago.com.co' && !url.port && !url.username && !url.password && url.pathname.startsWith('/subscriptions/checkout') ? url.href : null;
  } catch { return null; }
}

/** Uses the documented Mercado Pago manifest, not WhatsApp's raw-body HMAC. */
export function validSignature(secret: string, header: string | undefined, requestId: string | undefined, dataId: string | undefined): boolean {
  if (typeof header !== 'string' || !header || header.length > 256 || typeof requestId !== 'string' || !requestId || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId) || !providerId.safeParse(dataId).success) return false;
  const pairs = header.split(',').map(p => p.trim().split('='));
  if (pairs.length !== 2 || pairs.some(p => p.length !== 2) || new Set(pairs.map(p => p[0])).size !== 2) return false;
  const parts = Object.fromEntries(pairs);
  if (!/^\d{10,13}$/.test(parts.ts ?? '') || !/^[a-f0-9]{64}$/.test(parts.v1 ?? '')) return false;
  const manifest = 'id:' + dataId!.toLowerCase() + ';request-id:' + requestId + ';ts:' + parts.ts + ';';
  return timingSafeEqual(createHmac('sha256',secret).update(manifest).digest(), Buffer.from(parts.v1!,'hex'));
}

export function eligiblePayment(charge: ProviderCharge, payment: ProviderPayment | null, now: Date): boolean {
  return Boolean(payment && payment.transaction_amount===charge.transaction_amount && charge.payment?.id === payment.id && payment.status === 'approved' && payment.transaction_amount_refunded === 0 &&
    payment.date_approved && payment.date_approved <= now && charge.debit_date <= now);
}
