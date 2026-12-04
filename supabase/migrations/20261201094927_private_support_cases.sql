-- Private, signed-in support case tracking. A case only records a help request:
-- it does NOT pause escrow, approve a refund, or initiate an M-Pesa transfer.
-- Only the server-side service role can access this table. All customer reads
-- and writes are scoped to the verified auth user in /api/support/cases.
CREATE TABLE public.support_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number text NOT NULL DEFAULT ('EFM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16))) UNIQUE,
  request_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  CONSTRAINT support_cases_user_request_unique UNIQUE (user_id, request_id),
  order_id uuid REFERENCES public.orders (id) ON DELETE SET NULL,
  topic text NOT NULL CHECK (topic IN (
    'active_order', 'withdrawal', 'verification', 'scammer_appeal', 'custom_squad', 'other'
  )),
  reference text NOT NULL DEFAULT '' CHECK (char_length(reference) <= 120),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 10 AND 1500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  -- Incremented by the admin API with an optimistic WHERE clause so two
  -- staff members cannot silently overwrite each other's case updates.
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  public_response text CHECK (public_response IS NULL OR char_length(public_response) BETWEEN 10 AND 2000),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX support_cases_user_recent_idx ON public.support_cases (user_id, created_at DESC);
CREATE INDEX support_cases_queue_idx ON public.support_cases (status, created_at DESC);

ALTER TABLE public.support_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.support_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.support_cases TO service_role;
COMMENT ON TABLE public.support_cases IS 'Private help requests; not escrow disputes or payment instructions. Delete with account unless a separately governed hold applies to financial records.';
