-- Five Pro Marketplace Features Migration
-- 1) Screenshot fingerprint vault & price-drop / verified screenshot columns
-- 2) Persistent guest drop alerts (email & WhatsApp channels)
-- 3) Dual-sided Escrow-Backed Swap orders

-- ---------------------------------------------------------------------------
-- 1. Listings enhancements (Price-drop tracking + verified screenshot flag)
-- ---------------------------------------------------------------------------
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS previous_price numeric(12,2),
  ADD COLUMN IF NOT EXISTS price_dropped_at timestamptz,
  ADD COLUMN IF NOT EXISTS screenshot_verified boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.listings_track_price_drop()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = 'pg_catalog', 'public'
AS $$
BEGIN
  IF NEW.price IS DISTINCT FROM OLD.price THEN
    IF NEW.price < OLD.price THEN
      NEW.previous_price := COALESCE(
        CASE
          WHEN OLD.price_dropped_at IS NOT NULL
            AND OLD.price_dropped_at > now() - interval '7 days'
            AND OLD.previous_price IS NOT NULL
            AND OLD.previous_price > NEW.price
          THEN OLD.previous_price
          ELSE NULL
        END,
        OLD.price
      );
      NEW.price_dropped_at := now();
    ELSIF NEW.price > OLD.price THEN
      NEW.previous_price := NULL;
      NEW.price_dropped_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_listings_track_price_drop ON public.listings;
CREATE TRIGGER trg_listings_track_price_drop
  BEFORE UPDATE OF price ON public.listings
  FOR EACH ROW
  EXECUTE FUNCTION public.listings_track_price_drop();

-- ---------------------------------------------------------------------------
-- 2. Upload-time Screenshot Fingerprint Vault (blocks stolen/sold photos early)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.listing_image_fingerprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  image_url text NOT NULL,
  sha256_hash text NOT NULL,
  phash_bits text,
  dhash_bits text,
  width integer,
  height integer,
  ocr_detected_ovr integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lif_sha256 ON public.listing_image_fingerprints (sha256_hash);
CREATE INDEX IF NOT EXISTS idx_lif_seller ON public.listing_image_fingerprints (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lif_listing ON public.listing_image_fingerprints (listing_id);

ALTER TABLE public.listing_image_fingerprints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Sellers view own uploaded image fingerprints" ON public.listing_image_fingerprints;
CREATE POLICY "Sellers view own uploaded image fingerprints"
  ON public.listing_image_fingerprints
  FOR SELECT
  TO authenticated
  USING (seller_id = auth.uid() OR public.is_admin_user());

-- ---------------------------------------------------------------------------
-- 3. Persistent Guest Drop Alerts (Email + WhatsApp)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_drop_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  contact_value text NOT NULL,
  topic text NOT NULL DEFAULT 'new_squads' CHECK (topic IN ('new_squads', 'tournament', 'buyer_requests', 'custom_filter')),
  search_query text,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  unsubscribe_token text NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),
  is_active boolean NOT NULL DEFAULT true,
  last_matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_guest_drop_alerts_contact_topic
  ON public.guest_drop_alerts (channel, lower(contact_value), topic, COALESCE(search_query, ''));

CREATE INDEX IF NOT EXISTS idx_guest_drop_alerts_active
  ON public.guest_drop_alerts (is_active, topic)
  WHERE is_active = true;

ALTER TABLE public.guest_drop_alerts ENABLE ROW LEVEL SECURITY;

-- Locked to service_role / server endpoints only (no direct anon/auth client reads)
DROP POLICY IF EXISTS "Service role manages guest drop alerts" ON public.guest_drop_alerts;
CREATE POLICY "Service role manages guest drop alerts"
  ON public.guest_drop_alerts
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 4. Dual-Sided Swap Escrow Room (orders, account_deliveries, escrow_accounts)
-- ---------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_type text NOT NULL DEFAULT 'purchase' CHECK (order_type IN ('purchase', 'swap')),
  ADD COLUMN IF NOT EXISTS swap_offer_id uuid,
  ADD COLUMN IF NOT EXISTS swap_summary text,
  ADD COLUMN IF NOT EXISTS swap_buyer_listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL;

ALTER TABLE public.account_deliveries
  ADD COLUMN IF NOT EXISTS delivery_side text NOT NULL DEFAULT 'seller' CHECK (delivery_side IN ('seller', 'buyer'));

ALTER TABLE public.account_deliveries
  DROP CONSTRAINT IF EXISTS account_deliveries_order_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS account_deliveries_order_side_uidx
  ON public.account_deliveries (order_id, delivery_side);

ALTER TABLE public.escrow_accounts
  ADD COLUMN IF NOT EXISTS swap_buyer_delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS swap_seller_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS swap_buyer_confirmed_at timestamptz;

DROP POLICY IF EXISTS "Swap buyers can submit buyer side credentials" ON public.account_deliveries;
CREATE POLICY "Swap buyers can submit buyer side credentials"
  ON public.account_deliveries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    delivery_side = 'buyer'
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = account_deliveries.order_id
        AND o.order_type = 'swap'
        AND o.buyer_id = auth.uid()
        AND o.status IN ('escrow_locked', 'seller_delivered', 'buyer_reviewing')
    )
  );

DROP POLICY IF EXISTS "Swap buyers can update buyer side credentials" ON public.account_deliveries;
CREATE POLICY "Swap buyers can update buyer side credentials"
  ON public.account_deliveries
  FOR UPDATE
  TO authenticated
  USING (
    delivery_side = 'buyer'
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = account_deliveries.order_id
        AND o.order_type = 'swap'
        AND o.buyer_id = auth.uid()
        AND o.status IN ('escrow_locked', 'seller_delivered', 'buyer_reviewing')
    )
  )
  WITH CHECK (
    delivery_side = 'buyer'
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = account_deliveries.order_id
        AND o.order_type = 'swap'
        AND o.buyer_id = auth.uid()
        AND o.status IN ('escrow_locked', 'seller_delivered', 'buyer_reviewing')
    )
  );
