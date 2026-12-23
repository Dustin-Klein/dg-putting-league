CREATE TABLE putting_league.owner_subscriptions (
  stripe_session_id text PRIMARY KEY,
  owner_id uuid NOT NULL,
  stripe_price_id text NOT NULL,
  stripe_customer_id text,
  stripe_subscription_id text UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  cancels boolean NOT NULL DEFAULT false,
  cancel_at timestamptz,
  paid_through date,
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_at timestamptz,
  open_owner_id uuid GENERATED ALWAYS AS (CASE WHEN closed_at IS NULL THEN owner_id END) STORED
    UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT
);
CREATE INDEX owner_subscriptions_history ON putting_league.owner_subscriptions (owner_id, created_at DESC);

ALTER TABLE putting_league.owner_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON putting_league.owner_subscriptions FROM PUBLIC, anon, authenticated, app_server;
GRANT SELECT, INSERT, UPDATE ON putting_league.owner_subscriptions TO app_server;
