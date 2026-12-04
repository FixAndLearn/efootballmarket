-- A member can read their own alerts and mark them read, but must never be
-- able to forge payment/order/support content or edit a notification URL.
-- Existing recipient-scoped SELECT/UPDATE RLS policies still apply.
REVOKE UPDATE ON TABLE public.notifications FROM authenticated;
GRANT UPDATE (is_read) ON TABLE public.notifications TO authenticated;

-- The existing recipient_id index supports basic lookups. These additional
-- indexes cover stable inbox pagination and exact unread counts, respectively.
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created_id
  ON public.notifications (recipient_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread_recipient
  ON public.notifications (recipient_id) WHERE is_read = false;
