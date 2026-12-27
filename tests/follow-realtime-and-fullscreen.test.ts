import fs from 'fs';
import path from 'path';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import capacitorConfig from '../capacitor.config.ts';
import {
  patchAuthorFollowInCaches,
  patchUserCountsInCaches,
} from '../src/lib/realtimeCache.ts';

describe('Real-Time Follow Cache Sync, Text Size Scaling & Groups/Pages Removal', () => {
  it('patches follow status and live follower/following counts across all relevant caches', () => {
    const queryClient = new QueryClient();

    queryClient.setQueryData(['feed', 'for_you', '', 15], {
      posts: [
        {
          id: 10,
          authorId: 2,
          author: {
            id: 2,
            username: 'alex',
            fullName: 'Alex Rivera',
            avatarUrl: '',
            followerCount: 4,
            friendshipStatus: 'none',
          },
        },
      ],
      hasMore: false,
    });

    queryClient.setQueryData(['profile', 'alex'], {
      profile: {
        id: 2,
        username: 'alex',
        followerCount: 4,
        followingCount: 2,
        friendsCount: 1,
        friendshipStatus: 'none',
      },
      friends: [],
    });

    queryClient.setQueryData(['creator-suggestions', 1], {
      suggestions: [
        {
          id: 2,
          username: 'alex',
          fullName: 'Alex Rivera',
          followerCount: 4,
          friendshipStatus: 'none',
        },
      ],
    });

    queryClient.setQueryData(['creator-insights', 1], {
      followerCount: 10,
    });

    patchAuthorFollowInCaches(queryClient, 2, 'outgoing');
    patchUserCountsInCaches(
      queryClient,
      [
        { userId: 2, followerCount: 5, followingCount: 2, friendsCount: 1 },
        { userId: 1, followerCount: 11, followingCount: 3, friendsCount: 1 },
      ],
      1
    );

    const feed = queryClient.getQueryData<any>(['feed', 'for_you', '', 15]);
    expect(feed.posts[0].author.friendshipStatus).toBe('outgoing');
    expect(feed.posts[0].author.followerCount).toBe(5);

    const profile = queryClient.getQueryData<any>(['profile', 'alex']);
    expect(profile.profile.friendshipStatus).toBe('outgoing');
    expect(profile.profile.followerCount).toBe(5);
    expect(profile.profile.followingCount).toBe(2);

    const suggestions = queryClient.getQueryData<any>(['creator-suggestions', 1]);
    expect(suggestions.suggestions[0].friendshipStatus).toBe('outgoing');
    expect(suggestions.suggestions[0].followerCount).toBe(5);

    const insights = queryClient.getQueryData<any>(['creator-insights', 1]);
    expect(insights.followerCount).toBe(11);
  });

  it('enables fullscreen StatusBar overlay, 1:1 website font sizing, wide text-size scaling presets, and valid CSS variables', () => {
    expect(capacitorConfig.plugins?.StatusBar?.overlaysWebView).toBe(true);

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('html.capacitor-android');
    expect(css).not.toContain('font-size: calc(20.5px * var(--ui-scale));');
    expect(css).toContain('font-size: calc(17.5px * var(--ui-scale));');
    expect(css).toContain('--ui-scale: 0.85;');
    expect(css).toContain('--ui-scale: 1.2;');
    expect(css).toContain('--ui-scale: 1.4;');
    expect(css).not.toMatch(/html header,\s*\n\s*html nav\[aria-label='Mobile navigation'\]/);

    const componentFiles = [
      'src/components/PostCard.tsx',
      'src/components/Layout.tsx',
      'src/components/FeedView.tsx',
      'src/components/HomeCreatorsShelf.tsx',
      'src/components/HomeMediaShelf.tsx',
      'src/components/ui/CommentThread.tsx',
    ];
    for (const rel of componentFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).not.toContain('calc(var(--apk-');
    }
  });

  it('removes Groups and Pages tables, endpoints, and navigation targets across backend and frontend', () => {
    const schema = fs.readFileSync(path.resolve(process.cwd(), 'src/db/schema.ts'), 'utf8');
    for (const token of ['groupMembers', 'pageFollowers', 'pageAdmins', "pgTable('groups'", "pgTable('pages'"]) {
      expect(schema).not.toContain(token);
    }

    const communityRoutes = fs.readFileSync(path.resolve(process.cwd(), 'src/server/routes/communityRoutes.ts'), 'utf8');
    const adminRoutes = fs.readFileSync(path.resolve(process.cwd(), 'src/server/routes/adminRoutes.ts'), 'utf8');
    expect(communityRoutes).not.toContain('/api/groups');
    expect(communityRoutes).not.toContain('/api/pages');
    expect(adminRoutes).not.toContain('/api/admin/groups');
    expect(adminRoutes).not.toContain('/api/admin/pages');

    const store = fs.readFileSync(path.resolve(process.cwd(), 'src/store/useAppStore.ts'), 'utf8');
    expect(store).not.toContain("| 'groups'");
    expect(store).not.toContain("| 'pages'");
    expect(store).not.toContain('selectedGroupId');
    expect(store).not.toContain('selectedPageId');
  });
});
