import type { PostItem } from '../components/PostCard';

const SNAPSHOT_PREFIX = 'jabutefy_feed_snapshot_v1:';
const SNAPSHOT_TTL_MS = 15 * 60_000;
const SNAPSHOT_MAX_POSTS = 10;
const MAX_HEIGHT_CACHE_ENTRIES = 400;

export interface FeedPagePayload {
  posts: PostItem[];
  hasMore: boolean;
  nextOffset?: number;
  itemScores?: Record<number, number>;
  followingCreators?: Array<{
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    isOnline?: boolean;
  }>;
}

export interface FeedSnapshotRecord {
  savedAt: number;
  viewerKey: string;
  filter: string;
  seed: string;
  payload: FeedPagePayload;
}

const sessionSeeds = new Map<string, string>();
const itemHeightCache = new Map<string, number>();

export function generateFeedSeed(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function makeSeedScopeKey(viewerId: number | null | undefined, filter: string, tag: string): string {
  return `${viewerId ?? 'guest'}:${filter}:${tag}`;
}

export function getSessionFeedSeed(
  viewerId: number | null | undefined,
  filter: string,
  tag = ''
): string {
  const key = makeSeedScopeKey(viewerId, filter, tag);
  const existing = sessionSeeds.get(key);
  if (existing) return existing;
  if (!tag) {
    const snap = readFeedSnapshot(viewerId, filter);
    if (snap?.seed) {
      sessionSeeds.set(key, snap.seed);
      return snap.seed;
    }
  }
  const fresh = generateFeedSeed();
  sessionSeeds.set(key, fresh);
  return fresh;
}

export function setSessionFeedSeed(
  viewerId: number | null | undefined,
  filter: string,
  tag: string,
  seed: string
): string {
  const key = makeSeedScopeKey(viewerId, filter, tag);
  sessionSeeds.set(key, seed);
  return seed;
}

export function rotateSessionFeedSeed(
  viewerId: number | null | undefined,
  filter: string,
  tag = ''
): string {
  const next = generateFeedSeed();
  return setSessionFeedSeed(viewerId, filter, tag, next);
}

export function resetAllFeedSeeds(): void {
  sessionSeeds.clear();
}

export function getCachedItemHeight(key: string): number | undefined {
  const val = itemHeightCache.get(key);
  if (val === undefined) return undefined;
  itemHeightCache.delete(key);
  itemHeightCache.set(key, val);
  return val;
}

export function setCachedItemHeight(key: string, height: number): void {
  if (!Number.isFinite(height) || height <= 0) return;
  const rounded = Math.round(height);
  if (itemHeightCache.has(key)) {
    itemHeightCache.delete(key);
  } else if (itemHeightCache.size >= MAX_HEIGHT_CACHE_ENTRIES) {
    const oldestKey = itemHeightCache.keys().next().value;
    if (oldestKey) itemHeightCache.delete(oldestKey);
  }
  itemHeightCache.set(key, rounded);
}

export function clearFeedHeightCache(): void {
  itemHeightCache.clear();
}

function makeSnapshotStorageKey(viewerKey: string, filter: string): string {
  return `${SNAPSHOT_PREFIX}${viewerKey}:${filter}`;
}

export function readFeedSnapshot(
  viewerId: number | null | undefined,
  filter: string,
  nowMs = Date.now()
): FeedSnapshotRecord | null {
  if (typeof window === 'undefined') return null;
  if (filter !== 'for_you' && filter !== 'trending' && filter !== 'following') return null;

  const viewerKey = String(viewerId ?? 'guest');
  try {
    const raw = window.localStorage.getItem(makeSnapshotStorageKey(viewerKey, filter));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FeedSnapshotRecord;
    if (
      !parsed ||
      parsed.viewerKey !== viewerKey ||
      parsed.filter !== filter ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.seed !== 'string' ||
      !parsed.payload ||
      !Array.isArray(parsed.payload.posts) ||
      parsed.payload.posts.length === 0
    ) {
      return null;
    }
    if (nowMs - parsed.savedAt > SNAPSHOT_TTL_MS) {
      window.localStorage.removeItem(makeSnapshotStorageKey(viewerKey, filter));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeFeedSnapshot(
  viewerId: number | null | undefined,
  filter: string,
  seed: string,
  payload: FeedPagePayload,
  nowMs = Date.now()
): void {
  if (typeof window === 'undefined') return;
  if (filter !== 'for_you' && filter !== 'trending' && filter !== 'following') return;
  if (!Array.isArray(payload.posts) || payload.posts.length === 0) return;

  const viewerKey = String(viewerId ?? 'guest');
  const trimmedPosts = payload.posts.slice(0, SNAPSHOT_MAX_POSTS);
  const trimmedScores: Record<number, number> = {};
  if (payload.itemScores) {
    for (const p of trimmedPosts) {
      const score = payload.itemScores[p.id];
      if (typeof score === 'number') {
        trimmedScores[p.id] = score;
      }
    }
  }

  const record: FeedSnapshotRecord = {
    savedAt: nowMs,
    viewerKey,
    filter,
    seed,
    payload: {
      posts: trimmedPosts,
      hasMore: Boolean(payload.hasMore || payload.posts.length > SNAPSHOT_MAX_POSTS),
      nextOffset: trimmedPosts.length,
      ...(Object.keys(trimmedScores).length > 0 ? { itemScores: trimmedScores } : {}),
      ...(payload.followingCreators
        ? { followingCreators: payload.followingCreators.slice(0, 20) }
        : {}),
    },
  };

  try {
    window.localStorage.setItem(makeSnapshotStorageKey(viewerKey, filter), JSON.stringify(record));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function clearFeedSnapshots(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(SNAPSHOT_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

