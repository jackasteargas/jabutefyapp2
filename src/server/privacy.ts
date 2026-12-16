import { and, eq, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { friendships, userBlocks } from '../db/schema.ts';
import type { DbUser } from './auth.ts';

export interface PublicUserSummary {
  id: number;
  username: string;
  firstName: string;
  lastName: string;
  fullName: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  role: string;
  isVerified: boolean;
  isOnline: boolean;
  lastSeenAt: string;
}

export function sanitizeUserPublic(user: DbUser, onlineUserIds?: Set<number>): PublicUserSummary {
  const fullName = `${user.firstName} ${user.lastName}`.trim() || user.username;
  const isOnline =
    user.showOnlineStatus && onlineUserIds ? onlineUserIds.has(user.id) : false;
  return {
    id: user.id,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName,
    avatarUrl: user.avatarUrl,
    coverUrl: user.coverUrl,
    bio: user.bio,
    role: user.role,
    isVerified: Boolean(user.isVerified),
    isOnline,
    lastSeenAt: user.showOnlineStatus ? user.lastSeenAt.toISOString() : '',
  };
}

export function sanitizeSelfUser(user: DbUser) {
  return {
    id: user.id,
    uid: user.uid,
    username: user.username,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: `${user.firstName} ${user.lastName}`.trim() || user.username,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    coverUrl: user.coverUrl,
    dateOfBirth: user.dateOfBirth,
    location: user.location,
    workplace: user.workplace,
    education: user.education,
    website: user.website,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    isVerified: Boolean(user.isVerified),
    privacyPosts: user.privacyPosts,
    privacyFriendRequests: user.privacyFriendRequests,
    privacyFriendsList: user.privacyFriendsList,
    privacySearchable: user.privacySearchable,
    privacyComments: user.privacyComments,
    showOnlineStatus: user.showOnlineStatus,
    notifyLikes: user.notifyLikes,
    notifyComments: user.notifyComments,
    notifyFriendRequests: user.notifyFriendRequests,
    notifyMessages: user.notifyMessages,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function getBlockedUserIds(userId: number): Promise<Set<number>> {
  const rows = await db
    .select()
    .from(userBlocks)
    .where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
  const blocked = new Set<number>();
  for (const r of rows) {
    if (r.blockerId === userId) blocked.add(r.blockedId);
    if (r.blockedId === userId) blocked.add(r.blockerId);
  }
  return blocked;
}

export async function getFriendIds(userId: number): Promise<Set<number>> {
  const rows = await db
    .select()
    .from(friendships)
    .where(
      and(
        eq(friendships.status, 'accepted'),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId))
      )
    );
  const friends = new Set<number>();
  for (const r of rows) {
    friends.add(r.requesterId === userId ? r.addresseeId : r.requesterId);
  }
  return friends;
}

export async function getFollowingIds(userId: number): Promise<Set<number>> {
  const rows = await db
    .select()
    .from(friendships)
    .where(
      or(
        and(
          eq(friendships.status, 'accepted'),
          or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId))
        ),
        and(eq(friendships.status, 'pending'), eq(friendships.requesterId, userId))
      )
    );
  const following = new Set<number>();
  for (const r of rows) {
    following.add(r.requesterId === userId ? r.addresseeId : r.requesterId);
  }
  return following;
}

export function canViewPost(params: {
  viewerId: number | null;
  authorId: number;
  audience: string;
  authorPrivacyPosts: string;
  friendIds: Set<number>;
  blockedIds: Set<number>;
  isGroupMember?: boolean;
  groupPrivacy?: string;
}): boolean {
  const { viewerId, authorId, audience, friendIds, blockedIds, isGroupMember, groupPrivacy } = params;
  if (blockedIds.has(authorId)) return false;
  if (viewerId !== null && viewerId === authorId) return true;

  if (groupPrivacy === 'private') {
    return Boolean(isGroupMember);
  }

  if (audience === 'only_me') return false;
  if (audience === 'friends') {
    return viewerId !== null && friendIds.has(authorId);
  }
  if (audience === 'public') {
    return true;
  }
  return false;
}

export function canViewFriendsList(
  viewerId: number | null,
  targetUser: DbUser,
  friendIds: Set<number>,
  blockedIds: Set<number>
): boolean {
  if (blockedIds.has(targetUser.id)) return false;
  if (viewerId === targetUser.id) return true;
  if (targetUser.privacyFriendsList === 'only_me') return false;
  if (targetUser.privacyFriendsList === 'friends') {
    return viewerId !== null && friendIds.has(targetUser.id);
  }
  return true;
}

export function canCommentOnAuthorPost(
  viewerId: number,
  author: DbUser,
  friendIds: Set<number>,
  blockedIds: Set<number>
): boolean {
  if (blockedIds.has(author.id)) return false;
  if (viewerId === author.id) return true;
  if (author.privacyComments === 'friends') {
    return friendIds.has(author.id);
  }
  return true;
}
