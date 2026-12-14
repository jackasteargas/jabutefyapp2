# Database Schema

Defined in `src/db/schema.ts`, generated in `drizzle/0000_sparkling_stryfe.sql`, and provided as a clean from-scratch script in `supabase/schema.sql` across 41 normalized Supabase PostgreSQL tables:
- **Identity & Relationships**: `users`, `friendships`, `user_blocks`, `user_preferences`, `admin_permissions`
- **Content & Engagement**: `posts`, `post_media`, `post_reactions`, `comments`, `comment_reactions`, `saved_posts`, `hidden_posts`, `post_drafts`, `stories`, `story_views`, `media_assets`
- **Video & Watch**: `video_playlists`, `video_playlist_items`, `video_watch_history`, `video_downloads`
- **Messaging & Notifications**: `conversations`, `conversation_members`, `messages`, `message_reads`, `message_reactions`, `notifications`
- **Communities & Commerce**: `groups`, `group_members`, `pages`, `page_followers`, `page_admins`, `marketplace_listings`, `events`, `event_invitations`
- **Moderation & System**: `reports`, `audit_logs`, `sponsored_items`, `system_settings`, `recent_searches`, `content_filter_rules`, `moderation_queue`

All tables enforce foreign keys, cascading deletes where appropriate, and unique composite indexes (`friendships_pair_unique`, `post_reactions_unique`, `notifications_dedupe_unique`, etc.).
