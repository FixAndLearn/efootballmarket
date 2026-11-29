-- Split public.listings SELECT RLS by role so anonymous visitors never
-- evaluate the EXISTS (SELECT 1 FROM public.orders ...) branch after
-- anon SELECT privileges on public.orders were revoked.

DROP POLICY IF EXISTS "Public published listings viewable" ON public.listings;
DROP POLICY IF EXISTS "Published or party listings viewable" ON public.listings;

CREATE POLICY "Public published listings viewable"
  ON public.listings
  FOR SELECT
  TO anon
  USING (
    (status)::text = 'published'::text
    AND deleted_at IS NULL
  );

CREATE POLICY "Published or party listings viewable"
  ON public.listings
  FOR SELECT
  TO authenticated
  USING (
    ((status)::text = 'published'::text AND deleted_at IS NULL)
    OR seller_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.listing_id = listings.id
        AND (o.buyer_id = auth.uid() OR o.seller_id = auth.uid())
    )
    OR public.is_admin_user()
  );

-- Scope member/owner-only RLS policies to authenticated for defense-in-depth
-- parity with REVOKE ALL FROM anon.

DROP POLICY IF EXISTS "Members can view conversations" ON public.conversations;
CREATE POLICY "Members can view conversations"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members
      WHERE conversation_members.conversation_id = conversations.id
        AND conversation_members.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Members can view messages" ON public.messages;
CREATE POLICY "Members can view messages"
  ON public.messages
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members
      WHERE conversation_members.conversation_id = messages.conversation_id
        AND conversation_members.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Members can insert messages" ON public.messages;
CREATE POLICY "Members can insert messages"
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (
      SELECT 1 FROM public.conversation_members
      WHERE conversation_members.conversation_id = messages.conversation_id
        AND conversation_members.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can manage own favorites" ON public.favorites;
CREATE POLICY "Users can manage own favorites"
  ON public.favorites
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Escrow visible to participants" ON public.escrow_accounts;
CREATE POLICY "Escrow visible to participants"
  ON public.escrow_accounts
  FOR SELECT
  TO authenticated
  USING (auth.uid() = buyer_id OR auth.uid() = seller_id);

DROP POLICY IF EXISTS "Users can read own notifications" ON public.notifications;
CREATE POLICY "Users can read own notifications"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = recipient_id);

DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = recipient_id)
  WITH CHECK (auth.uid() = recipient_id);

DROP POLICY IF EXISTS "Buyers and sellers can view their own orders" ON public.orders;
CREATE POLICY "Buyers and sellers can view their own orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = buyer_id OR auth.uid() = seller_id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);
