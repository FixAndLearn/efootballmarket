# WhatsApp Channel Queue — Release Bundle

This feature is a **manual Channel posting queue**, not automatic WhatsApp publishing. Opening WhatsApp Channels copies the draft and, per the requested faster workflow, automatically marks the item `posted`. WhatsApp does not confirm publication to the site, so the admin can use “Return to ready” if the handoff fails or the draft is not posted.

## Included application files

- `src/app/admin/page.tsx` — adds the WhatsApp tab to the admin console.
- `src/components/admin/AdminSidebar.tsx` — adds the admin navigation item.
- `src/components/admin/AdminWhatsAppChannelQueue.tsx` — queue UI, copy/open Channel/auto-mark-posted actions.
- `src/app/api/admin/whatsapp-channel/route.ts` — authenticated admin queue API.
- `supabase/migrations/20261128085740_whatsapp_channel_post_queue.sql` — service-role-only queue table and RLS policy setup; applied and verified.
- `supabase/migrations/20261128092032_whatsapp_channel_opened_status.sql` — adds the `opened` status; applied and verified.

## Current production state

- The two additive Supabase migrations listed above are applied and verified in production. The queue is protected by RLS; only the service role can read/write it.
- The latest UI change copies the draft, opens WhatsApp Channels, and automatically sets the queue status to `posted` when the admin taps the action. This is source-only until deployed. Typecheck, lint, and production build pass.
- WhatsApp does not send publication confirmation to the website. The admin can use “Return to ready” if Channels does not open or the draft is not actually posted.
- This source bundle intentionally omits `public/videos/konami-id-escrow-guide.mp4`. The video component now handles a missing/unloadable MP4 with a clear fallback panel; add that file later to restore playback. The poster image remains included.
- Deployment should be run directly from the extracted project folder with Vercel CLI in PowerShell. The admin API requires `SUPABASE_SERVICE_ROLE_KEY` on the server; it never returns that key in the browser. Do not add secrets to the bundle or paste them into chat.
