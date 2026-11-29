-- Admin-only staging queue for WhatsApp Channel content.
-- This queue prepares separate copyable posts; it does not publish to WhatsApp.
CREATE TABLE IF NOT EXISTS public.whatsapp_channel_post_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL CHECK (source_type IN ('listing', 'tournament', 'article')),
  source_id text NOT NULL,
  source_title text NOT NULL,
  post_url text NOT NULL,
  post_text text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'posted', 'dismissed')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  UNIQUE (source_type, source_id)
);

ALTER TABLE public.whatsapp_channel_post_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whatsapp_channel_post_queue FROM anon, authenticated;
GRANT ALL ON TABLE public.whatsapp_channel_post_queue TO service_role;

COMMENT ON TABLE public.whatsapp_channel_post_queue IS
  'Admin-only deduplicated drafts for manual WhatsApp Channel posting; no WhatsApp API delivery.';
