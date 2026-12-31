-- Jabutefy — Clean From-Scratch Supabase PostgreSQL Schema (41 tables)
-- Run this script once in the Supabase Dashboard -> SQL Editor (or let the API
-- auto-bootstrap it on first request via src/server/adminSchemaBootstrap.ts).

CREATE TABLE IF NOT EXISTS public.users (
  id serial PRIMARY KEY,
  uid text NOT NULL UNIQUE,
  username text NOT NULL UNIQUE,
  email text NOT NULL UNIQUE,
  password_hash text,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  avatar_url text NOT NULL DEFAULT '',
  cover_url text NOT NULL DEFAULT '',
  date_of_birth text,
  location text NOT NULL DEFAULT '',
  workplace text NOT NULL DEFAULT '',
  education text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'user',
  status text NOT NULL DEFAULT 'active',
  email_verified boolean NOT NULL DEFAULT false,
  is_verified boolean NOT NULL DEFAULT false,
  privacy_posts text NOT NULL DEFAULT 'friends',
  privacy_friend_requests text NOT NULL DEFAULT 'everyone',
  privacy_friends_list text NOT NULL DEFAULT 'friends',
  privacy_searchable boolean NOT NULL DEFAULT true,
  privacy_comments text NOT NULL DEFAULT 'everyone',
  show_online_status boolean NOT NULL DEFAULT true,
  notify_likes boolean NOT NULL DEFAULT true,
  notify_comments boolean NOT NULL DEFAULT true,
  notify_friend_requests boolean NOT NULL DEFAULT true,
  notify_messages boolean NOT NULL DEFAULT true,
  last_seen_at timestamp NOT NULL DEFAULT now(),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.friendships (
  id serial PRIMARY KEY,
  requester_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  addressee_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  id serial PRIMARY KEY,
  blocker_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  blocked_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media_assets (
  id serial PRIMARY KEY,
  owner_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  storage_provider text NOT NULL DEFAULT 'r2',
  storage_key text NOT NULL,
  url text NOT NULL,
  thumbnail_url text NOT NULL DEFAULT '',
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  processing_status text NOT NULL DEFAULT 'ready',
  visibility text NOT NULL DEFAULT 'public',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.groups (
  id serial PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  privacy text NOT NULL DEFAULT 'public',
  cover_url text NOT NULL DEFAULT '',
  rules text NOT NULL DEFAULT '',
  creator_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_members (
  id serial PRIMARY KEY,
  group_id integer NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  status text NOT NULL DEFAULT 'active',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pages (
  id serial PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  category text NOT NULL DEFAULT 'community',
  description text NOT NULL DEFAULT '',
  avatar_url text NOT NULL DEFAULT '',
  cover_url text NOT NULL DEFAULT '',
  owner_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.page_followers (
  id serial PRIMARY KEY,
  page_id integer NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.page_admins (
  id serial PRIMARY KEY,
  page_id integer NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'admin',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.events (
  id serial PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  cover_url text NOT NULL DEFAULT '',
  start_time timestamp NOT NULL,
  end_time timestamp,
  venue text NOT NULL DEFAULT '',
  is_online boolean NOT NULL DEFAULT false,
  meeting_url text NOT NULL DEFAULT '',
  visibility text NOT NULL DEFAULT 'public',
  creator_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_invitations (
  id serial PRIMARY KEY,
  event_id integer NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invited_by_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  rsvp_status text NOT NULL DEFAULT 'invited',
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.posts (
  id serial PRIMARY KEY,
  author_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  group_id integer REFERENCES public.groups(id) ON DELETE CASCADE,
  page_id integer REFERENCES public.pages(id) ON DELETE CASCADE,
  event_id integer REFERENCES public.events(id) ON DELETE CASCADE,
  shared_post_id integer,
  post_type text NOT NULL DEFAULT 'text',
  content text NOT NULL DEFAULT '',
  link_url text NOT NULL DEFAULT '',
  link_title text NOT NULL DEFAULT '',
  link_description text NOT NULL DEFAULT '',
  link_image text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  audience text NOT NULL DEFAULT 'public',
  view_count integer NOT NULL DEFAULT 0,
  moderation_status text NOT NULL DEFAULT 'approved',
  moderation_reason text NOT NULL DEFAULT '',
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.post_media (
  id serial PRIMARY KEY,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  media_id integer REFERENCES public.media_assets(id) ON DELETE SET NULL,
  url text NOT NULL,
  thumbnail_url text NOT NULL DEFAULT '',
  media_type text NOT NULL DEFAULT 'image',
  caption text NOT NULL DEFAULT '',
  duration_sec integer NOT NULL DEFAULT 0,
  width integer NOT NULL DEFAULT 0,
  height integer NOT NULL DEFAULT 0,
  allow_downloads boolean NOT NULL DEFAULT true,
  subtitles_json text NOT NULL DEFAULT '[]',
  blur_data_url text NOT NULL DEFAULT '',
  framing_json text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.post_reactions (
  id serial PRIMARY KEY,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'like',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.post_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT post_ratings_post_user_unique UNIQUE (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_ratings_post_id_idx ON public.post_ratings(post_id);
CREATE INDEX IF NOT EXISTS post_ratings_user_id_idx ON public.post_ratings(user_id);
CREATE INDEX IF NOT EXISTS posts_shared_post_id_idx
  ON public.posts(shared_post_id)
  WHERE shared_post_id IS NOT NULL AND is_deleted = false;

CREATE OR REPLACE FUNCTION public.set_post_ratings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_ratings_updated_at ON public.post_ratings;
CREATE TRIGGER trg_post_ratings_updated_at
  BEFORE UPDATE ON public.post_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_post_ratings_updated_at();

ALTER TABLE public.post_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own post ratings" ON public.post_ratings;
CREATE POLICY "Users can view their own post ratings"
  ON public.post_ratings
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = post_ratings.user_id
        AND u.uid = (select auth.uid())::text
    )
  );

DROP POLICY IF EXISTS "Users can rate other users posts" ON public.post_ratings;
CREATE POLICY "Users can rate other users posts"
  ON public.post_ratings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = post_ratings.user_id
        AND u.uid = (select auth.uid())::text
    )
    AND EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_ratings.post_id
        AND p.author_id <> post_ratings.user_id
        AND p.is_deleted = false
    )
  );

DROP POLICY IF EXISTS "Users can update their own post ratings" ON public.post_ratings;
CREATE POLICY "Users can update their own post ratings"
  ON public.post_ratings
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = post_ratings.user_id
        AND u.uid = (select auth.uid())::text
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = post_ratings.user_id
        AND u.uid = (select auth.uid())::text
    )
    AND EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = post_ratings.post_id
        AND p.author_id <> post_ratings.user_id
        AND p.is_deleted = false
    )
  );

DROP POLICY IF EXISTS "Users can delete their own post ratings" ON public.post_ratings;
CREATE POLICY "Users can delete their own post ratings"
  ON public.post_ratings
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = post_ratings.user_id
        AND u.uid = (select auth.uid())::text
    )
  );

CREATE TABLE IF NOT EXISTS public.comments (
  id serial PRIMARY KEY,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  author_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  parent_id integer,
  content text NOT NULL DEFAULT '',
  media_url text NOT NULL DEFAULT '',
  media_type text NOT NULL DEFAULT '',
  moderation_status text NOT NULL DEFAULT 'approved',
  moderation_reason text NOT NULL DEFAULT '',
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.comment_reactions (
  id serial PRIMARY KEY,
  comment_id integer NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'like',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saved_posts (
  id serial PRIMARY KEY,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hidden_posts (
  id serial PRIMARY KEY,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conversations (
  id serial PRIMARY KEY,
  is_group boolean NOT NULL DEFAULT false,
  title text NOT NULL DEFAULT '',
  created_by_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conversation_members (
  id serial PRIMARY KEY,
  conversation_id integer NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  joined_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.messages (
  id serial PRIMARY KEY,
  conversation_id integer NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  attachment_url text NOT NULL DEFAULT '',
  attachment_name text NOT NULL DEFAULT '',
  attachment_type text NOT NULL DEFAULT '',
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.message_reads (
  id serial PRIMARY KEY,
  conversation_id integer NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  last_read_message_id integer NOT NULL DEFAULT 0,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.message_reactions (
  id serial PRIMARY KEY,
  message_id integer NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  id serial PRIMARY KEY,
  seller_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_cents integer NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  category text NOT NULL DEFAULT 'Electronics',
  condition text NOT NULL DEFAULT 'good',
  location text NOT NULL DEFAULT '',
  image_urls text NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'active',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id serial PRIMARY KEY,
  recipient_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  actor_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  type text NOT NULL,
  entity_type text NOT NULL DEFAULT '',
  entity_id integer,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  dedupe_key text,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reports (
  id serial PRIMARY KEY,
  reporter_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_type text NOT NULL,
  target_id integer NOT NULL,
  reason text NOT NULL,
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open',
  reviewed_by_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  resolution_note text NOT NULL DEFAULT '',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id serial PRIMARY KEY,
  admin_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  target_type text NOT NULL DEFAULT '',
  target_id integer,
  metadata text NOT NULL DEFAULT '{}',
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sponsored_items (
  id serial PRIMARY KEY,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  target_url text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.recent_searches (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  query text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.video_playlists (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  is_private boolean NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.video_playlist_items (
  id serial PRIMARY KEY,
  playlist_id integer NOT NULL REFERENCES public.video_playlists(id) ON DELETE CASCADE,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.video_watch_history (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  position_sec integer NOT NULL DEFAULT 0,
  duration_sec integer NOT NULL DEFAULT 0,
  completed boolean NOT NULL DEFAULT false,
  watched_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.video_downloads (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id integer NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'downloading',
  size_bytes integer NOT NULL DEFAULT 0,
  downloaded_bytes integer NOT NULL DEFAULT 0,
  mime_type text NOT NULL DEFAULT 'video/mp4',
  downloaded_at timestamp,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.post_drafts (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'post',
  title text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  audience text NOT NULL DEFAULT 'friends',
  location text NOT NULL DEFAULT '',
  feeling text NOT NULL DEFAULT '',
  link_url text NOT NULL DEFAULT '',
  media_json text NOT NULL DEFAULT '[]',
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id integer PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  dark_mode boolean NOT NULL DEFAULT false,
  playback_speed text NOT NULL DEFAULT '1',
  preferred_quality text NOT NULL DEFAULT 'auto',
  autoplay boolean NOT NULL DEFAULT true,
  ambient_mode boolean NOT NULL DEFAULT true,
  subtitles_enabled boolean NOT NULL DEFAULT false,
  subtitle_lang text NOT NULL DEFAULT '',
  volume text NOT NULL DEFAULT '1',
  muted boolean NOT NULL DEFAULT false,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_permissions (
  id serial PRIMARY KEY,
  user_id integer NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  role_label text NOT NULL DEFAULT 'Moderator',
  permissions_json text NOT NULL DEFAULT '[]',
  granted_by_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.content_filter_rules (
  id serial PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  target_types_json text NOT NULL DEFAULT '["post","video","reel","comment"]',
  rule_type text NOT NULL DEFAULT 'keyword',
  pattern text NOT NULL DEFAULT '',
  action text NOT NULL DEFAULT 'flag_for_review',
  severity text NOT NULL DEFAULT 'medium',
  hit_count integer NOT NULL DEFAULT 0,
  last_triggered_at timestamp,
  created_by_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.moderation_queue (
  id serial PRIMARY KEY,
  target_type text NOT NULL,
  target_id integer NOT NULL,
  author_id integer REFERENCES public.users(id) ON DELETE CASCADE,
  rule_id integer REFERENCES public.content_filter_rules(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '',
  matched_snippet text NOT NULL DEFAULT '',
  severity text NOT NULL DEFAULT 'medium',
  status text NOT NULL DEFAULT 'pending',
  reviewed_by_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamp,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'web',
  endpoint text NOT NULL,
  p256dh text NOT NULL DEFAULT '',
  auth text NOT NULL DEFAULT '',
  fcm_token text NOT NULL DEFAULT '',
  user_agent text NOT NULL DEFAULT '',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

-- Indexes & Unique Constraints
CREATE INDEX IF NOT EXISTS users_username_idx ON public.users(username);
CREATE INDEX IF NOT EXISTS users_status_idx ON public.users(status);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_unique ON public.friendships(requester_id, addressee_id);
CREATE INDEX IF NOT EXISTS friendships_addressee_status_idx ON public.friendships(addressee_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS user_blocks_pair_unique ON public.user_blocks(blocker_id, blocked_id);
CREATE INDEX IF NOT EXISTS media_assets_owner_idx ON public.media_assets(owner_id);
CREATE INDEX IF NOT EXISTS groups_privacy_idx ON public.groups(privacy);
CREATE UNIQUE INDEX IF NOT EXISTS group_members_unique ON public.group_members(group_id, user_id);
CREATE INDEX IF NOT EXISTS pages_category_idx ON public.pages(category);
CREATE UNIQUE INDEX IF NOT EXISTS page_followers_unique ON public.page_followers(page_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS page_admins_unique ON public.page_admins(page_id, user_id);
CREATE INDEX IF NOT EXISTS events_start_time_idx ON public.events(start_time);
CREATE UNIQUE INDEX IF NOT EXISTS event_invitations_unique ON public.event_invitations(event_id, user_id);
CREATE INDEX IF NOT EXISTS posts_author_created_idx ON public.posts(author_id, created_at);
CREATE INDEX IF NOT EXISTS posts_group_idx ON public.posts(group_id);
CREATE INDEX IF NOT EXISTS posts_page_idx ON public.posts(page_id);
CREATE INDEX IF NOT EXISTS posts_event_idx ON public.posts(event_id);
CREATE INDEX IF NOT EXISTS post_media_post_idx ON public.post_media(post_id);
CREATE UNIQUE INDEX IF NOT EXISTS post_reactions_unique ON public.post_reactions(post_id, user_id);
CREATE INDEX IF NOT EXISTS comments_post_idx ON public.comments(post_id);
CREATE UNIQUE INDEX IF NOT EXISTS comment_reactions_unique ON public.comment_reactions(comment_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS saved_posts_unique ON public.saved_posts(post_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS hidden_posts_unique ON public.hidden_posts(post_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS conversation_members_unique ON public.conversation_members(conversation_id, user_id);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON public.messages(conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS message_reads_unique ON public.message_reads(conversation_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS message_reactions_unique ON public.message_reactions(message_id, user_id);
CREATE INDEX IF NOT EXISTS marketplace_category_status_idx ON public.marketplace_listings(category, status);
CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON public.notifications(recipient_id, is_read);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_unique ON public.notifications(recipient_id, dedupe_key);
CREATE INDEX IF NOT EXISTS reports_status_idx ON public.reports(status);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON public.audit_logs(created_at);
CREATE INDEX IF NOT EXISTS recent_searches_user_idx ON public.recent_searches(user_id, created_at);
CREATE INDEX IF NOT EXISTS video_playlists_user_idx ON public.video_playlists(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS video_playlist_items_unique ON public.video_playlist_items(playlist_id, post_id);
CREATE INDEX IF NOT EXISTS video_playlist_items_playlist_idx ON public.video_playlist_items(playlist_id);
CREATE UNIQUE INDEX IF NOT EXISTS video_watch_history_unique ON public.video_watch_history(user_id, post_id);
CREATE INDEX IF NOT EXISTS video_watch_history_user_idx ON public.video_watch_history(user_id, watched_at);
CREATE UNIQUE INDEX IF NOT EXISTS video_downloads_unique ON public.video_downloads(user_id, post_id);
CREATE INDEX IF NOT EXISTS video_downloads_user_status_idx ON public.video_downloads(user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS post_drafts_user_mode_unique ON public.post_drafts(user_id, mode);
CREATE INDEX IF NOT EXISTS admin_permissions_user_idx ON public.admin_permissions(user_id);
CREATE INDEX IF NOT EXISTS content_filter_rules_enabled_idx ON public.content_filter_rules(enabled);
CREATE INDEX IF NOT EXISTS moderation_queue_status_idx ON public.moderation_queue(status, created_at);
CREATE INDEX IF NOT EXISTS moderation_queue_target_idx ON public.moderation_queue(target_type, target_id);
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_endpoint_unique ON public.push_subscriptions(user_id, endpoint);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions(user_id);

-- Gifts & Creator Wallets (Paystack-ready, ledger-first)
CREATE TABLE IF NOT EXISTS public.gift_bundles (
  id serial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  icon text NOT NULL DEFAULT '🎁',
  gif_url text NOT NULL DEFAULT '',
  coins integer NOT NULL CHECK (coins > 0),
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL DEFAULT 'NGN',
  badge_color text NOT NULL DEFAULT '#EC4899',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gift_bundles_active_sort_idx ON public.gift_bundles(is_active, sort_order);

CREATE TABLE IF NOT EXISTS public.gift_orders (
  id serial PRIMARY KEY,
  reference text NOT NULL UNIQUE,
  sender_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  recipient_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id integer REFERENCES public.posts(id) ON DELETE SET NULL,
  bundle_id integer NOT NULL REFERENCES public.gift_bundles(id) ON DELETE RESTRICT,
  gift_name text NOT NULL DEFAULT 'Gift',
  gift_icon text NOT NULL DEFAULT '🎁',
  coins integer NOT NULL,
  amount_minor integer NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  platform_fee_minor integer NOT NULL DEFAULT 0,
  creator_amount_minor integer NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  provider text NOT NULL DEFAULT 'paystack_test',
  paystack_tx_id text UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  paid_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gift_orders_sender_idx ON public.gift_orders(sender_id, created_at);
CREATE INDEX IF NOT EXISTS gift_orders_recipient_idx ON public.gift_orders(recipient_id, status, created_at);
CREATE INDEX IF NOT EXISTS gift_orders_post_idx ON public.gift_orders(post_id, status);

CREATE TABLE IF NOT EXISTS public.creator_wallets (
  user_id integer PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  currency text NOT NULL DEFAULT 'NGN',
  available_minor integer NOT NULL DEFAULT 0 CHECK (available_minor >= 0),
  total_earned_minor integer NOT NULL DEFAULT 0 CHECK (total_earned_minor >= 0),
  total_gifts_received integer NOT NULL DEFAULT 0,
  total_coins_received integer NOT NULL DEFAULT 0,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_ledger (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tx_type text NOT NULL,
  amount_minor integer NOT NULL,
  balance_after_minor integer NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  reference text NOT NULL UNIQUE,
  order_id integer REFERENCES public.gift_orders(id) ON DELETE SET NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_ledger_user_idx ON public.wallet_ledger(user_id, created_at);

-- Security Hardening: Enable RLS on ALL tables in public schema and block direct
-- PostgREST access for anon/authenticated roles (API server uses owner/service role).
DO $$
DECLARE
  tbl record;
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl.tablename);
    IF tbl.tablename <> 'post_ratings' THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated;', tbl.tablename);
    END IF;
  END LOOP;
END;
$$;
