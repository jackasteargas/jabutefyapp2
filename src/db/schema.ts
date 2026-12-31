import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  uuid,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    username: text('username').notNull().unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    firstName: text('first_name').notNull().default(''),
    lastName: text('last_name').notNull().default(''),
    bio: text('bio').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    coverUrl: text('cover_url').notNull().default(''),
    dateOfBirth: text('date_of_birth'),
    location: text('location').notNull().default(''),
    workplace: text('workplace').notNull().default(''),
    education: text('education').notNull().default(''),
    website: text('website').notNull().default(''),
    role: text('role').notNull().default('user'), // user | moderator | admin
    status: text('status').notNull().default('active'), // active | suspended | deleted
    emailVerified: boolean('email_verified').notNull().default(false),
    isVerified: boolean('is_verified').notNull().default(false),
    privacyPosts: text('privacy_posts').notNull().default('friends'), // public | friends | only_me
    privacyFriendRequests: text('privacy_friend_requests').notNull().default('everyone'),
    privacyFriendsList: text('privacy_friends_list').notNull().default('friends'),
    privacySearchable: boolean('privacy_searchable').notNull().default(true),
    privacyComments: text('privacy_comments').notNull().default('everyone'),
    showOnlineStatus: boolean('show_online_status').notNull().default(true),
    notifyLikes: boolean('notify_likes').notNull().default(true),
    notifyComments: boolean('notify_comments').notNull().default(true),
    notifyFriendRequests: boolean('notify_friend_requests').notNull().default(true),
    notifyMessages: boolean('notify_messages').notNull().default(true),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('users_username_idx').on(table.username),
    index('users_status_idx').on(table.status),
  ]
);

export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    requesterId: integer('requester_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    addresseeId: integer('addressee_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('pending'), // pending | accepted | rejected
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('friendships_pair_unique').on(table.requesterId, table.addresseeId),
    index('friendships_addressee_status_idx').on(table.addresseeId, table.status),
  ]
);

export const userBlocks = pgTable(
  'user_blocks',
  {
    id: serial('id').primaryKey(),
    blockerId: integer('blocker_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedId: integer('blocked_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_blocks_pair_unique').on(table.blockerId, table.blockedId)]
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // image | video | file
    storageProvider: text('storage_provider').notNull().default('r2'), // r2 | stream
    storageKey: text('storage_key').notNull(),
    url: text('url').notNull(),
    thumbnailUrl: text('thumbnail_url').notNull().default(''),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    processingStatus: text('processing_status').notNull().default('ready'),
    visibility: text('visibility').notNull().default('public'),
    aiVerdict: text('ai_verdict').notNull().default('unscanned'), // unscanned | authentic | suspicious | ai_generated | error
    aiConfidence: integer('ai_confidence'),
    aiScannedAt: timestamp('ai_scanned_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('media_assets_owner_idx').on(table.ownerId)]
);

export const events = pgTable(
  'events',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    coverUrl: text('cover_url').notNull().default(''),
    startTime: timestamp('start_time').notNull(),
    endTime: timestamp('end_time'),
    venue: text('venue').notNull().default(''),
    isOnline: boolean('is_online').notNull().default(false),
    meetingUrl: text('meeting_url').notNull().default(''),
    visibility: text('visibility').notNull().default('public'), // public | private
    creatorId: integer('creator_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('events_start_time_idx').on(table.startTime)]
);

export const eventInvitations = pgTable(
  'event_invitations',
  {
    id: serial('id').primaryKey(),
    eventId: integer('event_id')
      .references(() => events.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    invitedById: integer('invited_by_id').references(() => users.id, { onDelete: 'set null' }),
    rsvpStatus: text('rsvp_status').notNull().default('invited'), // invited | going | interested | not_going
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('event_invitations_unique').on(table.eventId, table.userId)]
);

export const posts = pgTable(
  'posts',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    eventId: integer('event_id').references(() => events.id, { onDelete: 'cascade' }),
    sharedPostId: integer('shared_post_id'),
    postType: text('post_type').notNull().default('text'), // text | image | multi_image | video | link | shared
    content: text('content').notNull().default(''),
    linkUrl: text('link_url').notNull().default(''),
    linkTitle: text('link_title').notNull().default(''),
    linkDescription: text('link_description').notNull().default(''),
    linkImage: text('link_image').notNull().default(''),
    location: text('location').notNull().default(''),
    audience: text('audience').notNull().default('public'), // public | friends | only_me
    viewCount: integer('view_count').notNull().default(0),
    moderationStatus: text('moderation_status').notNull().default('approved'), // approved | flagged | hidden | removed
    moderationReason: text('moderation_reason').notNull().default(''),
    aiTopicsJson: text('ai_topics_json').notNull().default('[]'),
    aiQualityScore: integer('ai_quality_score'),
    aiModerationJson: text('ai_moderation_json').notNull().default('{}'),
    aiScannedAt: timestamp('ai_scanned_at'),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('posts_author_created_idx').on(table.authorId, table.createdAt),
    index('posts_event_idx').on(table.eventId),
  ]
);

export const postMedia = pgTable(
  'post_media',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    mediaId: integer('media_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    url: text('url').notNull(),
    thumbnailUrl: text('thumbnail_url').notNull().default(''),
    mediaType: text('media_type').notNull().default('image'), // image | video
    caption: text('caption').notNull().default(''),
    durationSec: integer('duration_sec').notNull().default(0),
    width: integer('width').notNull().default(0),
    height: integer('height').notNull().default(0),
    allowDownloads: boolean('allow_downloads').notNull().default(true),
    subtitlesJson: text('subtitles_json').notNull().default('[]'),
    blurDataUrl: text('blur_data_url').notNull().default(''),
    framingJson: text('framing_json').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [index('post_media_post_idx').on(table.postId)]
);

export const postReactions = pgTable(
  'post_reactions',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull().default('like'), // like | love | care | haha | wow | sad | angry
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('post_reactions_unique').on(table.postId, table.userId)]
);

export const postRatings = pgTable(
  'post_ratings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    rating: integer('rating').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('post_ratings_post_user_unique').on(table.postId, table.userId),
    index('post_ratings_post_id_idx').on(table.postId),
    index('post_ratings_user_id_idx').on(table.userId),
    check('post_ratings_rating_check', sql`${table.rating} >= 1 AND ${table.rating} <= 5`),
  ]
);

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    parentId: integer('parent_id'),
    content: text('content').notNull().default(''),
    mediaUrl: text('media_url').notNull().default(''),
    mediaType: text('media_type').notNull().default(''), // '' | photo | sticker | gif
    moderationStatus: text('moderation_status').notNull().default('approved'), // approved | flagged | hidden | removed
    moderationReason: text('moderation_reason').notNull().default(''),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('comments_post_idx').on(table.postId)]
);

export const commentReactions = pgTable(
  'comment_reactions',
  {
    id: serial('id').primaryKey(),
    commentId: integer('comment_id')
      .references(() => comments.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull().default('like'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('comment_reactions_unique').on(table.commentId, table.userId)]
);

export const savedPosts = pgTable(
  'saved_posts',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('saved_posts_unique').on(table.postId, table.userId)]
);

export const hiddenPosts = pgTable(
  'hidden_posts',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('hidden_posts_unique').on(table.postId, table.userId)]
);

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  isGroup: boolean('is_group').notNull().default(false),
  title: text('title').notNull().default(''),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('conversation_members_unique').on(table.conversationId, table.userId)]
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    body: text('body').notNull().default(''),
    attachmentUrl: text('attachment_url').notNull().default(''),
    attachmentName: text('attachment_name').notNull().default(''),
    attachmentType: text('attachment_type').notNull().default(''),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('messages_conversation_idx').on(table.conversationId, table.createdAt)]
);

export const messageReads = pgTable(
  'message_reads',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    lastReadMessageId: integer('last_read_message_id').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('message_reads_unique').on(table.conversationId, table.userId)]
);

export const messageReactions = pgTable(
  'message_reactions',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('message_reactions_unique').on(table.messageId, table.userId)]
);

export const marketplaceListings = pgTable(
  'marketplace_listings',
  {
    id: serial('id').primaryKey(),
    sellerId: integer('seller_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    priceCents: integer('price_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    category: text('category').notNull().default('Electronics'),
    condition: text('condition').notNull().default('good'), // new | like_new | good | fair
    location: text('location').notNull().default(''),
    imageUrls: text('image_urls').notNull().default('[]'),
    status: text('status').notNull().default('active'), // active | sold | removed
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('marketplace_category_status_idx').on(table.category, table.status)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    recipientId: integer('recipient_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    entityType: text('entity_type').notNull().default(''),
    entityId: integer('entity_id'),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    dedupeKey: text('dedupe_key'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('notifications_recipient_idx').on(table.recipientId, table.isRead),
    uniqueIndex('notifications_dedupe_unique').on(table.recipientId, table.dedupeKey),
  ]
);

export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    reporterId: integer('reporter_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetType: text('target_type').notNull(), // post | comment | user | listing
    targetId: integer('target_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details').notNull().default(''),
    status: text('status').notNull().default('open'), // open | reviewed | resolved | dismissed
    reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    resolutionNote: text('resolution_note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('reports_status_idx').on(table.status)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    adminId: integer('admin_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull().default(''),
    targetId: integer('target_id'),
    metadata: text('metadata').notNull().default('{}'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);

export const sponsoredItems = pgTable('sponsored_items', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  imageUrl: text('image_url').notNull().default(''),
  targetUrl: text('target_url').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const recentSearches = pgTable(
  'recent_searches',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    query: text('query').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('recent_searches_user_idx').on(table.userId, table.createdAt)]
);

export const videoPlaylists = pgTable(
  'video_playlists',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    isPrivate: boolean('is_private').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('video_playlists_user_idx').on(table.userId)]
);

export const videoPlaylistItems = pgTable(
  'video_playlist_items',
  {
    id: serial('id').primaryKey(),
    playlistId: integer('playlist_id')
      .references(() => videoPlaylists.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('video_playlist_items_unique').on(table.playlistId, table.postId),
    index('video_playlist_items_playlist_idx').on(table.playlistId),
  ]
);

export const videoWatchHistory = pgTable(
  'video_watch_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    positionSec: integer('position_sec').notNull().default(0),
    durationSec: integer('duration_sec').notNull().default(0),
    completed: boolean('completed').notNull().default(false),
    watchedAt: timestamp('watched_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('video_watch_history_unique').on(table.userId, table.postId),
    index('video_watch_history_user_idx').on(table.userId, table.watchedAt),
  ]
);

export const videoDownloads = pgTable(
  'video_downloads',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('downloading'), // downloading | completed | failed
    sizeBytes: integer('size_bytes').notNull().default(0),
    downloadedBytes: integer('downloaded_bytes').notNull().default(0),
    mimeType: text('mime_type').notNull().default('video/mp4'),
    downloadedAt: timestamp('downloaded_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('video_downloads_unique').on(table.userId, table.postId),
    index('video_downloads_user_status_idx').on(table.userId, table.status),
  ]
);

export const postDrafts = pgTable(
  'post_drafts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    mode: text('mode').notNull().default('post'), // post | video | reel
    title: text('title').notNull().default(''),
    content: text('content').notNull().default(''),
    audience: text('audience').notNull().default('friends'),
    location: text('location').notNull().default(''),
    feeling: text('feeling').notNull().default(''),
    linkUrl: text('link_url').notNull().default(''),
    mediaJson: text('media_json').notNull().default('[]'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('post_drafts_user_mode_unique').on(table.userId, table.mode)]
);

export const userPreferences = pgTable('user_preferences', {
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .primaryKey(),
  darkMode: boolean('dark_mode').notNull().default(false),
  playbackSpeed: text('playback_speed').notNull().default('1'),
  preferredQuality: text('preferred_quality').notNull().default('auto'),
  autoplay: boolean('autoplay').notNull().default(true),
  ambientMode: boolean('ambient_mode').notNull().default(true),
  subtitlesEnabled: boolean('subtitles_enabled').notNull().default(false),
  subtitleLang: text('subtitle_lang').notNull().default(''),
  volume: text('volume').notNull().default('1'),
  muted: boolean('muted').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const adminPermissions = pgTable(
  'admin_permissions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    roleLabel: text('role_label').notNull().default('Moderator'),
    permissionsJson: text('permissions_json').notNull().default('[]'),
    grantedById: integer('granted_by_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('admin_permissions_user_idx').on(table.userId)]
);

export const contentFilterRules = pgTable(
  'content_filter_rules',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    enabled: boolean('enabled').notNull().default(true),
    targetTypesJson: text('target_types_json').notNull().default('["post","video","reel","comment"]'),
    ruleType: text('rule_type').notNull().default('keyword'), // keyword | regex | domain_link | spam_velocity | media_policy | ai_safety
    pattern: text('pattern').notNull().default(''),
    action: text('action').notNull().default('flag_for_review'), // flag_for_review | auto_hide | auto_delete | block_upload
    severity: text('severity').notNull().default('medium'), // low | medium | high | critical
    hitCount: integer('hit_count').notNull().default(0),
    lastTriggeredAt: timestamp('last_triggered_at'),
    createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('content_filter_rules_enabled_idx').on(table.enabled)]
);

export const moderationQueue = pgTable(
  'moderation_queue',
  {
    id: serial('id').primaryKey(),
    targetType: text('target_type').notNull(), // post | video | reel | comment | media
    targetId: integer('target_id').notNull(),
    authorId: integer('author_id').references(() => users.id, { onDelete: 'cascade' }),
    ruleId: integer('rule_id').references(() => contentFilterRules.id, { onDelete: 'set null' }),
    reason: text('reason').notNull().default(''),
    matchedSnippet: text('matched_snippet').notNull().default(''),
    severity: text('severity').notNull().default('medium'),
    status: text('status').notNull().default('pending'), // pending | approved | removed
    reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('moderation_queue_status_idx').on(table.status, table.createdAt),
    index('moderation_queue_target_idx').on(table.targetType, table.targetId),
  ]
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    platform: text('platform').notNull().default('web'), // web | android | ios
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull().default(''),
    auth: text('auth').notNull().default(''),
    fcmToken: text('fcm_token').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('push_subscriptions_user_endpoint_unique').on(table.userId, table.endpoint),
    index('push_subscriptions_user_idx').on(table.userId),
  ]
);

export const aiMediaScans = pgTable(
  'ai_media_scans',
  {
    id: serial('id').primaryKey(),
    mediaAssetId: integer('media_asset_id').references(() => mediaAssets.id, { onDelete: 'set null' }),
    postId: integer('post_id').references(() => posts.id, { onDelete: 'set null' }),
    uploaderId: integer('uploader_id').references(() => users.id, { onDelete: 'cascade' }),
    mediaKind: text('media_kind').notNull().default('image'), // image | video
    source: text('source').notNull().default('upload_gate'), // upload_gate | admin_manual
    verdict: text('verdict').notNull().default('authentic'), // authentic | suspicious | ai_generated | error
    confidence: integer('confidence').notNull().default(0), // 0..100
    provider: text('provider').notNull().default('hybrid'), // hybrid | metadata_only | gemini | external
    signalsJson: text('signals_json').notNull().default('[]'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    summary: text('summary').notNull().default(''),
    previewDataUrl: text('preview_data_url').notNull().default(''),
    framesAnalyzed: integer('frames_analyzed').notNull().default(1),
    reviewStatus: text('review_status').notNull().default('auto_approved'), // auto_approved | pending_review | auto_rejected | appealed | approved | rejected
    appealNote: text('appeal_note').notNull().default(''),
    appealedAt: timestamp('appealed_at'),
    reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewNote: text('review_note').notNull().default(''),
    reviewedAt: timestamp('reviewed_at'),
    r2Deleted: boolean('r2_deleted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_media_scans_status_idx').on(table.reviewStatus, table.createdAt),
    index('ai_media_scans_uploader_idx').on(table.uploaderId, table.createdAt),
    index('ai_media_scans_asset_idx').on(table.mediaAssetId),
  ]
);

export const giftBundles = pgTable(
  'gift_bundles',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    icon: text('icon').notNull().default('🎁'),
    gifUrl: text('gif_url').notNull().default(''),
    coins: integer('coins').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    badgeColor: text('badge_color').notNull().default('#EC4899'),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('gift_bundles_active_sort_idx').on(table.isActive, table.sortOrder),
    check('gift_bundles_coins_pos', sql`${table.coins} > 0`),
    check('gift_bundles_amount_pos', sql`${table.amountMinor} > 0`),
  ]
);

export const giftOrders = pgTable(
  'gift_orders',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recipientId: integer('recipient_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id').references(() => posts.id, { onDelete: 'set null' }),
    bundleId: integer('bundle_id')
      .references(() => giftBundles.id, { onDelete: 'restrict' })
      .notNull(),
    giftName: text('gift_name').notNull().default('Gift'),
    giftIcon: text('gift_icon').notNull().default('🎁'),
    coins: integer('coins').notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    platformFeeMinor: integer('platform_fee_minor').notNull().default(0),
    creatorAmountMinor: integer('creator_amount_minor').notNull().default(0),
    note: text('note').notNull().default(''),
    provider: text('provider').notNull().default('paystack_test'), // paystack | paystack_test
    paystackTxId: text('paystack_tx_id').unique(),
    status: text('status').notNull().default('pending'), // pending | paid | failed | refunded
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('gift_orders_sender_idx').on(table.senderId, table.createdAt),
    index('gift_orders_recipient_idx').on(table.recipientId, table.status, table.createdAt),
    index('gift_orders_post_idx').on(table.postId, table.status),
  ]
);

export const creatorWallets = pgTable(
  'creator_wallets',
  {
    userId: integer('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull().default('NGN'),
    availableMinor: integer('available_minor').notNull().default(0),
    totalEarnedMinor: integer('total_earned_minor').notNull().default(0),
    totalGiftsReceived: integer('total_gifts_received').notNull().default(0),
    totalCoinsReceived: integer('total_coins_received').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    check('creator_wallets_avail_nonneg', sql`${table.availableMinor} >= 0`),
    check('creator_wallets_earned_nonneg', sql`${table.totalEarnedMinor} >= 0`),
  ]
);

export const walletLedger = pgTable(
  'wallet_ledger',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    txType: text('tx_type').notNull(), // gift_received | refund | payout | adjustment
    amountMinor: integer('amount_minor').notNull(),
    balanceAfterMinor: integer('balance_after_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    reference: text('reference').notNull().unique(),
    orderId: integer('order_id').references(() => giftOrders.id, { onDelete: 'set null' }),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('wallet_ledger_user_idx').on(table.userId, table.createdAt)]
);
