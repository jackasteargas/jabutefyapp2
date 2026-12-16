import { eq, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, pool } from '../db/index.ts';
import { users } from '../db/schema.ts';

let bootstrapPromise: Promise<void> | null = null;

async function runSchemaBootstrap(): Promise<void> {
  if (!isDatabaseConfigured) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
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

    CREATE TABLE IF NOT EXISTS friendships (
      id serial PRIMARY KEY,
      requester_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      addressee_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'pending',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS user_blocks (
      id serial PRIMARY KEY,
      blocker_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id serial PRIMARY KEY,
      owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS groups (
      id serial PRIMARY KEY,
      name text NOT NULL,
      slug text NOT NULL UNIQUE,
      description text NOT NULL DEFAULT '',
      privacy text NOT NULL DEFAULT 'public',
      cover_url text NOT NULL DEFAULT '',
      rules text NOT NULL DEFAULT '',
      creator_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS group_members (
      id serial PRIMARY KEY,
      group_id integer NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role text NOT NULL DEFAULT 'member',
      status text NOT NULL DEFAULT 'active',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS pages (
      id serial PRIMARY KEY,
      name text NOT NULL,
      slug text NOT NULL UNIQUE,
      category text NOT NULL DEFAULT 'community',
      description text NOT NULL DEFAULT '',
      avatar_url text NOT NULL DEFAULT '',
      cover_url text NOT NULL DEFAULT '',
      owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS page_followers (
      id serial PRIMARY KEY,
      page_id integer NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS page_admins (
      id serial PRIMARY KEY,
      page_id integer NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role text NOT NULL DEFAULT 'admin',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS events (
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
      creator_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS event_invitations (
      id serial PRIMARY KEY,
      event_id integer NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      invited_by_id integer REFERENCES users(id) ON DELETE SET NULL,
      rsvp_status text NOT NULL DEFAULT 'invited',
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS posts (
      id serial PRIMARY KEY,
      author_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      group_id integer REFERENCES groups(id) ON DELETE CASCADE,
      page_id integer REFERENCES pages(id) ON DELETE CASCADE,
      event_id integer REFERENCES events(id) ON DELETE CASCADE,
      shared_post_id integer,
      post_type text NOT NULL DEFAULT 'text',
      content text NOT NULL DEFAULT '',
      link_url text NOT NULL DEFAULT '',
      link_title text NOT NULL DEFAULT '',
      location text NOT NULL DEFAULT '',
      audience text NOT NULL DEFAULT 'public',
      view_count integer NOT NULL DEFAULT 0,
      moderation_status text NOT NULL DEFAULT 'approved',
      moderation_reason text NOT NULL DEFAULT '',
      is_deleted boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS post_media (
      id serial PRIMARY KEY,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      media_id integer REFERENCES media_assets(id) ON DELETE SET NULL,
      url text NOT NULL,
      thumbnail_url text NOT NULL DEFAULT '',
      media_type text NOT NULL DEFAULT 'image',
      caption text NOT NULL DEFAULT '',
      duration_sec integer NOT NULL DEFAULT 0,
      width integer NOT NULL DEFAULT 0,
      height integer NOT NULL DEFAULT 0,
      allow_downloads boolean NOT NULL DEFAULT true,
      subtitles_json text NOT NULL DEFAULT '[]',
      sort_order integer NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS post_reactions (
      id serial PRIMARY KEY,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type text NOT NULL DEFAULT 'like',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS comments (
      id serial PRIMARY KEY,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS comment_reactions (
      id serial PRIMARY KEY,
      comment_id integer NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type text NOT NULL DEFAULT 'like',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS saved_posts (
      id serial PRIMARY KEY,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS hidden_posts (
      id serial PRIMARY KEY,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS stories (
      id serial PRIMARY KEY,
      author_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_url text NOT NULL DEFAULT '',
      media_type text NOT NULL DEFAULT 'image',
      caption text NOT NULL DEFAULT '',
      text_overlay text NOT NULL DEFAULT '',
      bg_color text NOT NULL DEFAULT '#1877F2',
      privacy text NOT NULL DEFAULT 'friends',
      expires_at timestamp NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS story_views (
      id serial PRIMARY KEY,
      story_id integer NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      viewer_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewed_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id serial PRIMARY KEY,
      is_group boolean NOT NULL DEFAULT false,
      title text NOT NULL DEFAULT '',
      created_by_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      id serial PRIMARY KEY,
      conversation_id integer NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role text NOT NULL DEFAULT 'member',
      joined_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS messages (
      id serial PRIMARY KEY,
      conversation_id integer NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body text NOT NULL DEFAULT '',
      attachment_url text NOT NULL DEFAULT '',
      attachment_name text NOT NULL DEFAULT '',
      attachment_type text NOT NULL DEFAULT '',
      is_deleted boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS message_reads (
      id serial PRIMARY KEY,
      conversation_id integer NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read_message_id integer NOT NULL DEFAULT 0,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      id serial PRIMARY KEY,
      message_id integer NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS marketplace_listings (
      id serial PRIMARY KEY,
      seller_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS notifications (
      id serial PRIMARY KEY,
      recipient_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id integer REFERENCES users(id) ON DELETE SET NULL,
      type text NOT NULL,
      entity_type text NOT NULL DEFAULT '',
      entity_id integer,
      message text NOT NULL,
      is_read boolean NOT NULL DEFAULT false,
      dedupe_key text,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS reports (
      id serial PRIMARY KEY,
      reporter_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type text NOT NULL,
      target_id integer NOT NULL,
      reason text NOT NULL,
      details text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'open',
      reviewed_by_id integer REFERENCES users(id) ON DELETE SET NULL,
      resolution_note text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id serial PRIMARY KEY,
      admin_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action text NOT NULL,
      target_type text NOT NULL DEFAULT '',
      target_id integer,
      metadata text NOT NULL DEFAULT '{}',
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS sponsored_items (
      id serial PRIMARY KEY,
      title text NOT NULL,
      subtitle text NOT NULL DEFAULT '',
      image_url text NOT NULL DEFAULT '',
      target_url text NOT NULL DEFAULT '',
      is_active boolean NOT NULL DEFAULT true,
      created_by_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key text PRIMARY KEY,
      value text NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS recent_searches (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      query text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS video_playlists (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name text NOT NULL,
      description text NOT NULL DEFAULT '',
      is_private boolean NOT NULL DEFAULT true,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS video_playlist_items (
      id serial PRIMARY KEY,
      playlist_id integer NOT NULL REFERENCES video_playlists(id) ON DELETE CASCADE,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      sort_order integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS video_watch_history (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      position_sec integer NOT NULL DEFAULT 0,
      duration_sec integer NOT NULL DEFAULT 0,
      completed boolean NOT NULL DEFAULT false,
      watched_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS video_downloads (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      status text NOT NULL DEFAULT 'downloading',
      size_bytes integer NOT NULL DEFAULT 0,
      downloaded_bytes integer NOT NULL DEFAULT 0,
      mime_type text NOT NULL DEFAULT 'video/mp4',
      downloaded_at timestamp,
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS post_drafts (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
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

    CREATE TABLE IF NOT EXISTS admin_permissions (
      id serial PRIMARY KEY,
      user_id integer NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      role_label text NOT NULL DEFAULT 'Moderator',
      permissions_json text NOT NULL DEFAULT '[]',
      granted_by_id integer REFERENCES users(id) ON DELETE SET NULL,
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS content_filter_rules (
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
      created_by_id integer REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS moderation_queue (
      id serial PRIMARY KEY,
      target_type text NOT NULL,
      target_id integer NOT NULL,
      author_id integer REFERENCES users(id) ON DELETE CASCADE,
      rule_id integer REFERENCES content_filter_rules(id) ON DELETE SET NULL,
      reason text NOT NULL DEFAULT '',
      matched_snippet text NOT NULL DEFAULT '',
      severity text NOT NULL DEFAULT 'medium',
      status text NOT NULL DEFAULT 'pending',
      reviewed_by_id integer REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    );

    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false;

    ALTER TABLE posts
      ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved',
      ADD COLUMN IF NOT EXISTS moderation_reason text NOT NULL DEFAULT '';

    ALTER TABLE post_media
      ADD COLUMN IF NOT EXISTS thumbnail_url text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS subtitles_json text NOT NULL DEFAULT '[]';

    ALTER TABLE comments
      ADD COLUMN IF NOT EXISTS media_url text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved',
      ADD COLUMN IF NOT EXISTS moderation_reason text NOT NULL DEFAULT '';

    INSERT INTO system_settings (key, value)
    VALUES ('main_admin_label', 'Founder')
    ON CONFLICT (key) DO NOTHING;

    CREATE INDEX IF NOT EXISTS users_username_idx ON users(username);
    CREATE INDEX IF NOT EXISTS users_status_idx ON users(status);
    CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_unique ON friendships(requester_id, addressee_id);
    CREATE INDEX IF NOT EXISTS friendships_addressee_status_idx ON friendships(addressee_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS user_blocks_pair_unique ON user_blocks(blocker_id, blocked_id);
    CREATE INDEX IF NOT EXISTS media_assets_owner_idx ON media_assets(owner_id);
    CREATE INDEX IF NOT EXISTS groups_privacy_idx ON groups(privacy);
    CREATE UNIQUE INDEX IF NOT EXISTS group_members_unique ON group_members(group_id, user_id);
    CREATE INDEX IF NOT EXISTS pages_category_idx ON pages(category);
    CREATE UNIQUE INDEX IF NOT EXISTS page_followers_unique ON page_followers(page_id, user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS page_admins_unique ON page_admins(page_id, user_id);
    CREATE INDEX IF NOT EXISTS events_start_time_idx ON events(start_time);
    CREATE UNIQUE INDEX IF NOT EXISTS event_invitations_unique ON event_invitations(event_id, user_id);
    CREATE INDEX IF NOT EXISTS posts_author_created_idx ON posts(author_id, created_at);
    CREATE INDEX IF NOT EXISTS posts_group_idx ON posts(group_id);
    CREATE INDEX IF NOT EXISTS posts_page_idx ON posts(page_id);
    CREATE INDEX IF NOT EXISTS posts_event_idx ON posts(event_id);
    CREATE INDEX IF NOT EXISTS post_media_post_idx ON post_media(post_id);
    CREATE UNIQUE INDEX IF NOT EXISTS post_reactions_unique ON post_reactions(post_id, user_id);
    CREATE INDEX IF NOT EXISTS comments_post_idx ON comments(post_id);
    CREATE UNIQUE INDEX IF NOT EXISTS comment_reactions_unique ON comment_reactions(comment_id, user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS saved_posts_unique ON saved_posts(post_id, user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS hidden_posts_unique ON hidden_posts(post_id, user_id);
    CREATE INDEX IF NOT EXISTS stories_expires_idx ON stories(expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS story_views_unique ON story_views(story_id, viewer_id);
    CREATE UNIQUE INDEX IF NOT EXISTS conversation_members_unique ON conversation_members(conversation_id, user_id);
    CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS message_reads_unique ON message_reads(conversation_id, user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS message_reactions_unique ON message_reactions(message_id, user_id);
    CREATE INDEX IF NOT EXISTS marketplace_category_status_idx ON marketplace_listings(category, status);
    CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON notifications(recipient_id, is_read);
    CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_unique ON notifications(recipient_id, dedupe_key);
    CREATE INDEX IF NOT EXISTS reports_status_idx ON reports(status);
    CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS recent_searches_user_idx ON recent_searches(user_id, created_at);
    CREATE INDEX IF NOT EXISTS video_playlists_user_idx ON video_playlists(user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS video_playlist_items_unique ON video_playlist_items(playlist_id, post_id);
    CREATE INDEX IF NOT EXISTS video_playlist_items_playlist_idx ON video_playlist_items(playlist_id);
    CREATE UNIQUE INDEX IF NOT EXISTS video_watch_history_unique ON video_watch_history(user_id, post_id);
    CREATE INDEX IF NOT EXISTS video_watch_history_user_idx ON video_watch_history(user_id, watched_at);
    CREATE UNIQUE INDEX IF NOT EXISTS video_downloads_unique ON video_downloads(user_id, post_id);
    CREATE INDEX IF NOT EXISTS video_downloads_user_status_idx ON video_downloads(user_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS post_drafts_user_mode_unique ON post_drafts(user_id, mode);
    CREATE INDEX IF NOT EXISTS admin_permissions_user_idx ON admin_permissions(user_id);
    CREATE INDEX IF NOT EXISTS content_filter_rules_enabled_idx ON content_filter_rules(enabled);
    CREATE INDEX IF NOT EXISTS moderation_queue_status_idx ON moderation_queue(status, created_at);
    CREATE INDEX IF NOT EXISTS moderation_queue_target_idx ON moderation_queue(target_type, target_id);
  `);

  const superAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'super_admin'))
    .limit(1);

  if (superAdmins.length === 0) {
    const existingAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .orderBy(sql`${users.id} ASC`)
      .limit(1);

    if (existingAdmins.length > 0) {
      await db
        .update(users)
        .set({ role: 'super_admin', updatedAt: new Date() })
        .where(eq(users.id, existingAdmins[0].id));
    }
  }
}

export async function ensureAdminSchema(): Promise<void> {
  if (!isDatabaseConfigured) return;
  if (!bootstrapPromise) {
    bootstrapPromise = runSchemaBootstrap().catch((err) => {
      bootstrapPromise = null;
      console.warn('Database schema bootstrap warning:', (err as Error)?.message || err);
    });
  }
  await bootstrapPromise;
}
