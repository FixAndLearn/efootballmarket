-- ============================================================================
-- Evidence pack (READ-ONLY) — the four abandoned checkouts, 2026-12-06
-- Re-runnable. No writes. Run any time before or during the statement check.
-- ============================================================================

SELECT o.order_number, o.id AS order_id, o.status, o.total_amount,
       o.order_type, o.checkout_protocol_version, o.created_at,
       listing:listings(id, title, status)
  FROM public.orders o
  JOIN public.listings l ON l.id = o.listing_id
 WHERE o.id IN ('3dcbaa84-b2e3-4d73-8bcb-3767cf8a6c52',
                '6609cc4f-720a-4a59-af71-23a2bff6c224',
                'dae0f4a7-2606-43b1-a07b-6fee5b57e678',
                'b6d56cf2-eec8-45f1-bdbd-c8d176ff4257')
 ORDER BY o.created_at;

SELECT id, order_id, amount, status, checkout_request_id, merchant_request_id,
       mpesa_receipt_number, result_code, created_at
  FROM public.payments
 WHERE order_id IN ('3dcbaa84-b2e3-4d73-8bcb-3767cf8a6c52',
                    '6609cc4f-720a-4a59-af71-23a2bff6c224',
                    'dae0f4a7-2606-43b1-a07b-6fee5b57e678',
                    'b6d56cf2-eec8-45f1-bdbd-c8d176ff4257')
 ORDER BY order_id, created_at;

SELECT id, order_id, escrow_state, held_amount, initial_release_amount
  FROM public.escrow_accounts
 WHERE order_id IN ('3dcbaa84-b2e3-4d73-8bcb-3767cf8a6c52',
                    '6609cc4f-720a-4a59-af71-23a2bff6c224',
                    'dae0f4a7-2606-43b1-a07b-6fee5b57e678',
                    'b6d56cf2-eec8-45f1-bdbd-c8d176ff4257');

SELECT count(*) AS settlement_receipts
  FROM public.mpesa_settlement_receipts
 WHERE entity_id::text IN ('3dcbaa84-b2e3-4d73-8bcb-3767cf8a6c52',
                           '6609cc4f-720a-4a59-af71-23a2bff6c224',
                           'dae0f4a7-2606-43b1-a07b-6fee5b57e678',
                           'b6d56cf2-eec8-45f1-bdbd-c8d176ff4257',
                           '2d48296f-a6b4-4e4f-af55-b430cbb5764e',
                           '58b9fada-67a8-4c23-b95b-ad6abeca6427');

-- Zero settlement receipts is expected before reconciliation.
-- Any non-zero count => do not run scripts 02–05.
