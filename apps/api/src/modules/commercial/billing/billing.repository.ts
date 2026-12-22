import { Injectable, ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../../shared/database/database.service';
import { catalog, type OfferedPlan, type ProviderCharge, type ProviderPayment, type ProviderSubscription, eligiblePayment, validCheckoutUrl } from './billing.rules';

export type Subscription = {
  plan:keyof typeof catalog; id:string; business_id:string; provider_id:string|null; status:string; checkout_url:string|null;
  provider_version:string; paid_until:Date|null; trial_until:Date|null;
};
@Injectable()
export class BillingRepository {
  constructor(private readonly database: DatabaseService) {}
  get authoring() { return this.database.authoring; }
  async status(business: string): Promise<Subscription | null> {
    return (await this.database.query<Subscription>('SELECT * FROM app.billing_subscriptions WHERE business_id=$1',[business])).rows[0] ?? null;
  }
  async reserve(business: string,plan:OfferedPlan["id"]): Promise<Subscription | null> {
    return (await this.database.query<Subscription>(`INSERT INTO app.billing_subscriptions(business_id,status,plan)
      VALUES($1,'creating',$2) ON CONFLICT(business_id) DO UPDATE SET plan=EXCLUDED.plan,status='creating',updated_at=now()
      WHERE app.billing_subscriptions.status='trialing' AND app.billing_subscriptions.provider_id IS NULL RETURNING *`,[business,plan])).rows[0] ?? null;
  }
  async markReview(reference: string) {
    await this.database.query(`UPDATE app.billing_subscriptions SET status='review',updated_at=now() WHERE id=$1 AND status='creating'`,[reference]);
  }
  async applySubscription(data: ProviderSubscription): Promise<boolean> {
    const updated = await this.database.query(`UPDATE app.billing_subscriptions
      SET provider_id=$2,status=$3,checkout_url=COALESCE($4,checkout_url),provider_version=$5,updated_at=now()
      WHERE id=$1 AND plan=$6 AND (provider_id IS NULL OR provider_id=$2) AND provider_version<=$5
      AND (status<>'cancelled' OR $3='cancelled') RETURNING id`,
    [data.external_reference,data.id,data.status,validCheckoutUrl(data.init_point),data.version,Object.values(catalog).find(p=>p.price===data.auto_recurring.transaction_amount)?.id]);
    return Boolean(updated.rowCount);
  }
  async chargeForPayment(payment: string): Promise<string | undefined> {
    return (await this.database.query<{charge_id:string}>('SELECT charge_id FROM app.billing_payments WHERE payment_id=$1',[payment])).rows[0]?.charge_id;
  }
  async applyCharge(charge: ProviderCharge, payment: ProviderPayment|null, now: Date) {
    const approved = eligiblePayment(charge,payment,now);
    if (payment && charge.payment?.id !== payment.id) throw new ConflictException('Payment does not match charge');
    const updatedAt = payment && payment.date_last_updated > charge.last_modified ? payment.date_last_updated : charge.last_modified;
    await this.database.transaction(async client => {
      const sub = (await client.query<Subscription>(`SELECT id,plan FROM app.billing_subscriptions WHERE id=$1 AND provider_id=$2 FOR UPDATE`,[charge.external_reference,charge.preapproval_id])).rows[0];
      if (!sub) return;
      if (catalog[sub.plan].price!==charge.transaction_amount || (payment && payment.transaction_amount!==charge.transaction_amount))
        throw new ConflictException('Payment amount does not match subscription');
      await client.query(`INSERT INTO app.billing_payments(charge_id,subscription_id,payment_id,approved,debit_at,updated_at,amount,currency)
        VALUES($1,$2,$3,$4,$5,$6,$7,'COP') ON CONFLICT(charge_id) DO UPDATE
        SET payment_id=EXCLUDED.payment_id,approved=EXCLUDED.approved,debit_at=EXCLUDED.debit_at,updated_at=EXCLUDED.updated_at
        WHERE app.billing_payments.subscription_id=EXCLUDED.subscription_id AND
        (app.billing_payments.updated_at < EXCLUDED.updated_at OR (app.billing_payments.updated_at = EXCLUDED.updated_at AND NOT EXCLUDED.approved))`,
      [charge.id,sub.id,payment?.id??null,approved,charge.debit_date,updatedAt,charge.transaction_amount]);
      await client.query(`UPDATE app.billing_subscriptions s SET paid_until=(SELECT max(p.debit_at + interval '1 month')
        FROM app.billing_payments p WHERE p.subscription_id=s.id AND p.approved),updated_at=now() WHERE s.id=$1`,[sub.id]);
    });
  }
}
