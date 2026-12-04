-- Consolidate image fingerprints onto listing_image_fingerprints and drop
-- verified zero-row legacy tables (listing_credentials, login_history,
-- payment_receipts, seller_verifications).

-- 1. Backfill image hashes from legacy listing_fingerprints into listing_image_fingerprints
DO $$
DECLARE
  rec RECORD;
  idx integer;
  total_len integer;
  cur_item text;
  next_item text;
  v_sha text;
  v_phash text;
  v_image_url text;
BEGIN
  FOR rec IN
    SELECT lf.listing_id, lf.seller_id, lf.image_hashes, lf.created_at
    FROM public.listing_fingerprints lf
    WHERE lf.image_hashes IS NOT NULL
      AND array_length(lf.image_hashes, 1) > 0
  LOOP
    total_len := array_length(rec.image_hashes, 1);

    SELECT li.image_url INTO v_image_url
    FROM public.listing_images li
    WHERE li.listing_id = rec.listing_id
    ORDER BY li.is_primary DESC, li.display_order ASC
    LIMIT 1;

    idx := 1;
    WHILE idx <= total_len LOOP
      cur_item := rec.image_hashes[idx];
      IF cur_item LIKE 'exact:%' THEN
        v_sha := substr(cur_item, 7);
        v_phash := NULL;
        IF idx + 1 <= total_len THEN
          next_item := rec.image_hashes[idx + 1];
          IF next_item LIKE 'phash:%' THEN
            v_phash := substr(next_item, 7);
          END IF;
        END IF;

        IF v_sha <> '' AND NOT EXISTS (
          SELECT 1
          FROM public.listing_image_fingerprints lif
          WHERE lif.listing_id = rec.listing_id
            AND lif.sha256_hash = v_sha
        ) THEN
          INSERT INTO public.listing_image_fingerprints (
            seller_id,
            listing_id,
            image_url,
            sha256_hash,
            phash_bits,
            created_at
          ) VALUES (
            rec.seller_id,
            rec.listing_id,
            COALESCE(v_image_url, 'legacy://listing/' || rec.listing_id::text),
            v_sha,
            v_phash,
            COALESCE(rec.created_at, now())
          );
        END IF;
      END IF;
      idx := idx + 1;
    END LOOP;
  END LOOP;
END $$;

-- 2. Drop unused zero-row legacy tables replaced by account_deliveries,
--    Supabase Auth, payments/mpesa_settlement_receipts, and seller_verification_requests.
DROP TABLE IF EXISTS public.listing_credentials;
DROP TABLE IF EXISTS public.login_history;
DROP TABLE IF EXISTS public.payment_receipts;
DROP TABLE IF EXISTS public.seller_verifications;
