-- ============================================================================
-- Money reconciliation evidence pack — 2026-12-04 (READ-ONLY)
-- Project: fdnflvbknoopethbihns (production). Safe to re-run at any time.
-- ============================================================================

-- Case 1: payment + order + escrow + listing
select p.id as payment_id, p.status as payment_status, p.amount, p.phone_number,
       p.merchant_request_id, p.checkout_request_id, p.mpesa_receipt_number,
       p.result_code, p.result_desc, p.raw_callback, p.created_at as payment_created,
       o.order_number, o.status as order_status, o.updated_at as order_updated,
       e.escrow_state, e.held_amount, l.status as listing_status, l.reserved_order_id
from public.payments p
join public.orders o on o.id = p.order_id
join public.escrow_accounts e on e.order_id = o.id
join public.listings l on l.id = o.listing_id
where p.id = '751ec525-8f03-4820-8899-04e3e005ddbd';

-- Case 2: order + escrow + listing + payment absence
select o.id as order_id, o.order_number, o.status as order_status, o.total_amount,
       o.checkout_protocol_version, o.created_at,
       e.id as escrow_id, e.escrow_state, e.held_amount,
       l.status as listing_status, l.reserved_order_id,
       (select count(*) from public.payments p where p.order_id = o.id) as payment_rows
from public.orders o
join public.escrow_accounts e on e.order_id = o.id
join public.listings l on l.id = o.listing_id
where o.id = '00fb9005-e8f5-4fd7-923a-64c12a6bab35';

-- Settlement receipts touching either case (expected: zero rows)
select * from public.mpesa_settlement_receipts
where receipt_number = 'UYYFFHIIK'
   or entity_id::text in ('751ec525-8f03-4820-8899-04e3e005ddbd',
                          '613f9deb-d5c8-49ad-a980-976747f6022e',
                          '00fb9005-e8f5-4fd7-923a-64c12a6bab35');

-- Observations touching either case (expected: zero rows)
select * from public.listing_payment_review_observations
where order_id in ('613f9deb-d5c8-49ad-a980-976747f6022e',
                   '00fb9005-e8f5-4fd7-923a-64c12a6bab35');

-- Platform-wide sweep (expected: only the one claim, nothing else in flight)
select 'buyer_receipt_claims' as metric, count(*)::text as value
from public.payments where raw_callback->>'buyer_submitted_receipt' is not null
union all
select 'pending_or_processing_payments', count(*)::text
from public.payments where status in ('pending','processing')
union all
select 'orders_awaiting_payment', count(*)::text
from public.orders where status = 'payment_pending'
union all
select 'pending_withdrawals', count(*)::text
from public.seller_withdrawals where status in ('pending','approved','processing')
union all
select 'nonzero_wallets', count(*)::text
from public.profiles
where deleted_at is null and (coalesce(available_balance,0) > 0 or coalesce(escrow_balance,0) > 0);
