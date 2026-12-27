import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FEED_ABOVE_OVERSCAN,
  FEED_BELOW_OVERSCAN,
  computeFeedWindowRange,
} from '../src/components/WindowedTimeline.tsx';
import {
  clearFeedHeightCache,
  clearFeedSnapshots,
  getCachedItemHeight,
  getSessionFeedSeed,
  readFeedSnapshot,
  resetAllFeedSeeds,
  rotateSessionFeedSeed,
  setCachedItemHeight,
  writeFeedSnapshot,
} from '../src/lib/feedCache.ts';
import {
  patchAuthorFollowInCaches,
  patchPostInCaches,
  patchUserCountsInCaches,
  prependPublicPostToFeeds,
  removePostFromCaches,
} from '../src/lib/realtimeCache.ts';
import { getSeededVideosFromCache } from '../src/lib/routePrefetch.ts';
import type { PostItem } from '../src/components/PostCard.tsx';

function makePost(id: number, authorId = 10, overrides: Partial<PostItem> = {}): PostItem {
  return {
    id,
    authorId,
    author: {
      id: authorId,
      username: `user${authorId}`,
      fullName: `User ${authorId}`,
      avatarUrl: '',
      friendshipStatus: 'none',
      followerCount: 1,
    },
    sharedPostId: null,
    sharedPost: null,
    postType: 'text',
    content: `Post ${id}`,
    linkUrl: '',
    linkTitle: '',
    location: '',
    audience: 'public',
    createdAt: '2026-12-18T12:00:00Z',
    media: [],
    reactionCounts: {},
    totalReactions: 0,
    myReaction: null,
    commentCount: 0,
    isSaved: false,
    ...overrides,
  };
}

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const localStorage = {
    get length() {
      return store.size;
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string) {
      store.set(k, String(v));
    },
    removeItem(k: string) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
  (globalThis as any).window = { localStorage };
  return store;
}

const originalWindow = (globalThis as any).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as any).window;
  } else {
    (globalThis as any).window = originalWindow;
  }
  resetAllFeedSeeds();
  clearFeedHeightCache();
});

describe('Homepage Feed Windowing & FB/IG-style Caching', () => {
  it('renders only visible items + 1 above + strictly 2 posts below screen', () => {
    expect(FEED_ABOVE_OVERSCAN).toBe(1);
    expect(FEED_BELOW_OVERSCAN).toBe(2);

    // At top of feed with 2 items visible (0, 1): mounts 0..3 (2 items below screen)
    expect(
      computeFeedWindowRange({ itemCount: 20, firstVisible: 0, lastVisible: 1 })
    ).toEqual({ start: 0, end: 3 });

    // Scrolled mid-feed with items 6..7 visible: mounts 5..9 (1 above, 2 below)
    expect(
      computeFeedWindowRange({ itemCount: 20, firstVisible: 6, lastVisible: 7 })
    ).toEqual({ start: 5, end: 9 });

    // Near bottom: clamps cleanly to itemCount - 1
    expect(
      computeFeedWindowRange({ itemCount: 20, firstVisible: 18, lastVisible: 19 })
    ).toEqual({ start: 17, end: 19 });

    // Empty timeline
    expect(
      computeFeedWindowRange({ itemCount: 0, firstVisible: 0, lastVisible: 0 })
    ).toEqual({ start: 0, end: -1 });
  });

  it('keeps session seeds stable across remounts and rotates on explicit refresh', () => {
    const first = getSessionFeedSeed(42, 'for_you', '');
    const remount = getSessionFeedSeed(42, 'for_you', '');
    expect(remount).toBe(first);

    const rotated = rotateSessionFeedSeed(42, 'for_you', '');
    expect(rotated).not.toBe(first);
    expect(getSessionFeedSeed(42, 'for_you', '')).toBe(rotated);
  });

  it('persists viewer-scoped feed snapshots with TTL expiry and clears on sign-out', () => {
    installMockLocalStorage();
    const now = 1_700_000_000_000;
    const posts = Array.from({ length: 14 }, (_, idx) => makePost(idx + 1));

    writeFeedSnapshot(7, 'for_you', 'seed-7', { posts, hasMore: true, itemScores: { 1: 99 } }, now);

    // Viewer isolation: user 8 or guest cannot read user 7 snapshot
    expect(readFeedSnapshot(8, 'for_you', now + 1000)).toBeNull();
    expect(readFeedSnapshot(null, 'for_you', now + 1000)).toBeNull();

    // Valid snapshot trims to at most 10 posts
    const hit = readFeedSnapshot(7, 'for_you', now + 60_000);
    expect(hit).not.toBeNull();
    expect(hit?.seed).toBe('seed-7');
    expect(hit?.payload.posts).toHaveLength(10);
    expect(hit?.payload.itemScores).toEqual({ 1: 99 });

    // Expired after 15 minutes
    expect(readFeedSnapshot(7, 'for_you', now + 16 * 60_000)).toBeNull();

    // Clear removes all snapshots
    writeFeedSnapshot(7, 'trending', 'seed-t', { posts: posts.slice(0, 3), hasMore: false }, now);
    clearFeedSnapshots();
    expect(readFeedSnapshot(7, 'trending', now + 1000)).toBeNull();

    // Cold-boot session seed reuses a non-expired snapshot seed
    writeFeedSnapshot(9, 'for_you', 'snap-seed-9', { posts: posts.slice(0, 2), hasMore: true }, Date.now());
    expect(getSessionFeedSeed(9, 'for_you', '')).toBe('snap-seed-9');
  });

  it('tracks measured timeline item heights in LRU cache', () => {
    setCachedItemHeight('post-1', 412.6);
    setCachedItemHeight('post-2', 520.2);
    expect(getCachedItemHeight('post-1')).toBe(413);
    expect(getCachedItemHeight('post-2')).toBe(520);
    clearFeedHeightCache();
    expect(getCachedItemHeight('post-1')).toBeUndefined();
  });

  it('syncs realtime post/follow/count patches across infiniteQuery pages and extracts video seeds', () => {
    const queryClient = new QueryClient();
    const p1 = makePost(101, 5, {
      postType: 'video',
      media: [{ id: 1, url: '/api/media/file/v1.mp4', mediaType: 'video', caption: '' }],
    });
    const p2 = makePost(102, 6);

    queryClient.setQueryData(['feed', 'for_you', '', 'seed-a'], {
      pages: [
        { posts: [p1], hasMore: true, nextOffset: 1 },
        { posts: [p2], hasMore: false, nextOffset: 2 },
      ],
      pageParams: [0, 1],
    });

    patchPostInCaches(queryClient, 102, (p) => ({ ...p, isSaved: true, totalReactions: 12 }));
    patchAuthorFollowInCaches(queryClient, 5, 'friends');
    patchUserCountsInCaches(queryClient, [
      { userId: 5, followerCount: 88, followingCount: 12, friendsCount: 4 },
    ]);

    const newPost = makePost(103, 9);
    prependPublicPostToFeeds(queryClient, newPost);

    const infiniteData = queryClient.getQueryData<any>(['feed', 'for_you', '', 'seed-a']);
    expect(infiniteData.pages[0].posts.map((p: PostItem) => p.id)).toEqual([103, 101]);
    expect(infiniteData.pages[0].posts[1].author.friendshipStatus).toBe('friends');
    expect(infiniteData.pages[0].posts[1].author.followerCount).toBe(88);
    expect(infiniteData.pages[1].posts[0].isSaved).toBe(true);
    expect(infiniteData.pages[1].posts[0].totalReactions).toBe(12);

    const seeded = getSeededVideosFromCache(queryClient);
    expect(seeded?.posts.map((p: any) => p.id)).toEqual([101]);

    removePostFromCaches(queryClient, 102);
    const afterRemove = queryClient.getQueryData<any>(['feed', 'for_you', '', 'seed-a']);
    expect(afterRemove.pages[1].posts).toEqual([]);
  });
});

