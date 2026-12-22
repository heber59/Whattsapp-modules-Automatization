CREATE TABLE app.billing_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES app.businesses(id) ON DELETE CASCADE,
  provider_id text UNIQUE,
  status text NOT NULL CHECK (status IN ('trialing','creating','pending','authorized','paused','cancelled','review')),
  checkout_url text,
  provider_version bigint NOT NULL DEFAULT -1,
  paid_until timestamptz,
  trial_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.billing_payments (
  charge_id text PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES app.billing_subscriptions(id) ON DELETE CASCADE,
  payment_id text UNIQUE,
  approved boolean NOT NULL,
  debit_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  amount integer NOT NULL CHECK (amount = 50000),
  currency text NOT NULL CHECK (currency = 'COP')
);
CREATE INDEX billing_payments_subscription_idx ON app.billing_payments(subscription_id);
ALTER TABLE app.billing_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.billing_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.billing_subscriptions, app.billing_payments FROM PUBLIC;
