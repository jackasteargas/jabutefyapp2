# Database Schema

Defined in `src/db/schema.ts` across 31 normalized PostgreSQL tables:
- **Identity & Relationships**: `users`, `friendships`, `user_blocks`
- **Content & Engagement**: `posts`, `post_media`, `post_reactions`, `comments`, `comment_reactions`, `saved_posts`, `hidden_posts`, `stories`, `story_views`, `media_assets`
- **Messaging & Notifications**: `conversations`, `conversation_members`, `messages`, `message_reads`, `notifications`
- **Communities & Commerce**: `groups`, `group_members`, `pages`, `page_followers`, `page_admins`, `marketplace_listings`, `events`, `event_invitations`
- **Moderation & System**: `reports`, `audit_logs`, `sponsored_items`, `system_settings`, `recent_searches`

All tables enforce foreign keys, cascading deletes where appropriate, and unique composite indexes (`friendships_pair_unique`, `post_reactions_unique`, `notifications_dedupe_unique`, etc.).
