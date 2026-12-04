-- Track a WhatsApp handoff separately from a confirmed Channel post.
-- `opened` means the admin opened WhatsApp from the queue; it does not prove publication.
ALTER TABLE public.whatsapp_channel_post_queue
  DROP CONSTRAINT IF EXISTS whatsapp_channel_post_queue_status_check;

ALTER TABLE public.whatsapp_channel_post_queue
  ADD CONSTRAINT whatsapp_channel_post_queue_status_check
  CHECK (status IN ('pending', 'opened', 'posted', 'dismissed'));
