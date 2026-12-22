import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import type { Principal } from '../../../shared/auth/auth.types';
import { BusinessesService } from '../../businesses/businesses.service';
import { BillingRepository } from './billing.repository';
import { MercadoPagoGateway } from './mercado-pago.gateway';
import { planIds } from '../commercial.rules';
import { catalog, plans, validCheckoutUrl } from './billing.rules';

@Injectable()
export class BillingService {
  constructor(private readonly businesses: BusinessesService, private readonly repository: BillingRepository, private readonly gateway: MercadoPagoGateway) {}
  private async access(user:Principal,business:string,write=false) {
    if (!z.uuid().safeParse(business).success) throw new BadRequestException('Invalid business identifier');
    const membership=await this.businesses.find(user,business);
    if (write && membership.role!=='owner') throw new ForbiddenException('Only the business owner manages billing');
    return membership;
  }
  async status(user:Principal,business:string) {
    const membership=await this.access(user,business);
    if (this.repository.authoring) return {plans,plan:plans[0],checkoutAvailable:false,canManage:false,subscription:null};
    const sub=await this.repository.status(business);
    return {
      plans, plan:sub ? catalog[sub.plan] : plans[0], checkoutAvailable:this.gateway.enabled(), canManage:membership.role==='owner',
      subscription:sub ? { status:sub.status, paidUntil:sub.paid_until, trialUntil:sub.trial_until,
        entitled: (sub.status==='authorized' && Boolean(sub.paid_until && sub.paid_until > new Date())) ||
          (['trialing','creating','pending','authorized'].includes(sub.status) && Boolean(sub.trial_until && sub.trial_until > new Date())),
        checkoutUrl:membership.role==='owner' && sub.status==='pending' ? validCheckoutUrl(sub.checkout_url??undefined):null,
      }:null,
    };
  }
  async subscribe(user:Principal,business:string,body:unknown) {
    await this.access(user,business,true);
    if (this.repository.authoring) throw new ServiceUnavailableException('Live billing is disabled in local authoring mode');
    if (!this.gateway.enabled()) throw new ServiceUnavailableException('Billing unavailable');
    const input=z.object({plan:z.enum(planIds)}).strict().safeParse(body);
    if (!input.success) throw new BadRequestException('Select a valid subscription plan');
    const plan=catalog[input.data.plan];
    const email=z.email().max(254).safeParse(user.email);
    if (!email.success) throw new BadRequestException('Verified account email required');
    const existing=await this.repository.status(business);
    if (existing?.status==='pending' && existing.plan!==plan.id) throw new ConflictException('Another plan is already pending');
    if (existing?.status==='pending' && validCheckoutUrl(existing.checkout_url??undefined)) return this.status(user,business);
    const sub=await this.repository.reserve(business,plan.id);
    if (!sub) throw new ConflictException('Subscription exists; review the existing request first');
    try {
      const created=await this.gateway.create(sub.id,email.data,business,plan);
      if (created.auto_recurring.transaction_amount!==plan.price || created.external_reference!==sub.id || created.status!=='pending' || !validCheckoutUrl(created.init_point)) throw new Error();
      if (!await this.repository.applySubscription(created)) throw new Error();
    } catch {
      await this.repository.markReview(sub.id);
      throw new ServiceUnavailableException('Checkout could not be confirmed; do not retry until reviewed');
    }
    return this.status(user,business);
  }
  async cancel(user:Principal,business:string) {
    await this.access(user,business,true);
    if (this.repository.authoring) throw new ServiceUnavailableException('Live billing is disabled in local authoring mode');
    const sub=await this.repository.status(business);
    if (!sub?.provider_id) throw new ConflictException('No confirmed subscription to cancel');
    if (sub.status==='cancelled') return this.status(user,business);
    const result=await this.gateway.cancel(sub.provider_id);
    if (result.id!==sub.provider_id || result.external_reference!==sub.id || result.status!=='cancelled') throw new ServiceUnavailableException('Cancellation could not be confirmed');
    await this.repository.applySubscription(result);
    return this.status(user,business);
  }
  async reconcile(user:Principal,business:string) {
    await this.access(user,business,true);
    if (this.repository.authoring) throw new ServiceUnavailableException('Live billing is disabled in local authoring mode');
    const sub=await this.repository.status(business);
    if (!sub?.provider_id) throw new ConflictException('No confirmed provider reference; review with support');
    await this.subscriptionNotice(sub.provider_id);
    return this.status(user,business);
  }
  async subscriptionNotice(id:string) {
    const data=await this.gateway.getSubscription(id);
    if (data.id!==id) throw new ServiceUnavailableException('Provider resource mismatch');
    await this.repository.applySubscription(data);
  }
  async chargeNotice(id:string) {
    const charge=await this.gateway.getCharge(id);
    if (charge.id!==id) throw new ServiceUnavailableException('Provider charge mismatch');
    const sub=await this.gateway.getSubscription(charge.preapproval_id);
    if (sub.auto_recurring.transaction_amount!==charge.transaction_amount || sub.id!==charge.preapproval_id || sub.external_reference!==charge.external_reference) throw new ServiceUnavailableException('Provider resource mismatch');
    await this.repository.applySubscription(sub);
    const payment=charge.payment ? await this.gateway.getPayment(charge.payment.id) : null;
    await this.repository.applyCharge(charge,payment,new Date());
  }
  async paymentNotice(id:string) {
    const chargeId=await this.repository.chargeForPayment(id);
    if (chargeId) await this.chargeNotice(chargeId);
  }
}
