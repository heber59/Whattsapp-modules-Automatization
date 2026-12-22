ALTER TABLE app.commercial_requests DROP CONSTRAINT commercial_requests_plan_check,
  ADD CONSTRAINT commercial_requests_plan_check CHECK (plan IN ('full-access','basic','pro'));

-- Existing subscriptions retain their contracted price. New reservations specify a plan.
ALTER TABLE app.billing_subscriptions ADD COLUMN plan text NOT NULL DEFAULT 'full-access'
  CHECK (plan IN ('full-access','basic','pro'));
ALTER TABLE app.billing_subscriptions ALTER COLUMN plan DROP DEFAULT;

ALTER TABLE app.billing_payments DROP CONSTRAINT billing_payments_amount_check,
  ADD CONSTRAINT billing_payments_amount_check CHECK (amount IN (50000,59000,89000));
