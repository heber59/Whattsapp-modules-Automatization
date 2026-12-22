import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { chargeResponse, paymentResponse, type OfferedPlan, subscriptionResponse } from './billing.rules';
import { z } from 'zod';

@Injectable()
export class MercadoPagoGateway {
  constructor(private readonly config: ConfigService) {}
  enabled() {
    return this.config.get<string>('BILLING_PROVIDER') === 'mercadopago' &&
      Boolean(this.config.get<string>('BILLING_MP_ACCESS_TOKEN') && this.config.get<string>('BILLING_MP_WEBHOOK_SECRET'));
  }
  async create(reference: string, email: string, business: string, plan: OfferedPlan) {
    const backUrl = new URL('/businesses/' + business, this.config.getOrThrow<string>('WEB_ORIGIN')).href;
    return this.request(subscriptionResponse, '/preapproval', { method:'POST', body: JSON.stringify({
      reason: 'Ottervia - '+plan.name, external_reference: reference, payer_email: email,
      auto_recurring: { frequency:1, frequency_type:'months', transaction_amount:plan.price, currency_id:plan.currency },
      back_url: backUrl, status:'pending',
    }) });
  }
  getSubscription(id: string) { return this.request(subscriptionResponse, '/preapproval/' + encodeURIComponent(id)); }
  getCharge(id: string) { return this.request(chargeResponse, '/authorized_payments/' + encodeURIComponent(id)); }
  getPayment(id: string) { return this.request(paymentResponse, '/v1/payments/' + encodeURIComponent(id)); }
  cancel(id: string) { return this.request(subscriptionResponse, '/preapproval/' + encodeURIComponent(id), { method:'PUT', body: JSON.stringify({ status:'cancelled' }) }); }

  private async request<S extends z.ZodType>(schema: S, path: string, init: RequestInit = {}): Promise<z.infer<S>> {
    if (!this.enabled()) throw new ServiceUnavailableException('Billing is not enabled');
    try {
      const response = await fetch('https://api.mercadopago.com' + path, {
        ...init, headers:{ Authorization:'Bearer '+this.config.getOrThrow<string>('BILLING_MP_ACCESS_TOKEN'), 'Content-Type':'application/json' },
        redirect:'error', signal:AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error();
      return schema.parse(await response.json());
    } catch { throw new ServiceUnavailableException('Billing provider could not confirm the request'); }
  }
}
