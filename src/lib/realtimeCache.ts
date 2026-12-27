import type { QueryClient } from '@tanstack/react-query';
import type { PostItem } from '../components/PostCard';
import type { ThreadComment } from '../components/ui/CommentThread';

function transformFeedPostPages(
  old: any,
  transformPosts: (posts: PostItem[]) => PostItem[] | null
) {
  if (!old) return old;
  if (Array.isArray(old.posts)) {
    const nextPosts = transformPosts(old.posts as PostItem[]);
    return nextPosts ? { ...old, posts: nextPosts } : old;
  }
  if (Array.isArray(old.pages)) {
    let anyChanged = false;
    const pages = old.pages.map((page: any) => {
      if (!page || !Array.isArray(page.posts)) return page;
      const nextPosts = transformPosts(page.posts as PostItem[]);
      if (!nextPosts) return page;
      anyChanged = true;
      return { ...page, posts: nextPosts };
    });
    return anyChanged ? { ...old, pages } : old;
  }
  return old;
}

function mapPostOrShared(
  post: PostItem,
  postId: number,
  updater: (p: PostItem) => PostItem
): PostItem {
  let next = post;
  if (post.id === postId) {
    next = updater(next);
  }
  if (next.sharedPost && next.sharedPost.id === postId) {
    next = {
      ...next,
      sharedPost: updater(next.sharedPost),
    };
  }
  return next;
}

export function patchPostInCaches(
  queryClient: QueryClient,
  postId: number,
  updater: (post: PostItem) => PostItem
) {
  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) =>
    transformFeedPostPages(old, (list) => {
      let changed = false;
      const next = list.map((p) => {
        if (p.id === postId || p.sharedPost?.id === postId) {
          changed = true;
          return mapPostOrShared(p, postId, updater);
        }
        return p;
      });
      return changed ? next : null;
    })
  );

  queryClient.setQueriesData({ queryKey: ['post'] }, (old: any) => {
    if (!old || !old.post) return old;
    if (old.post.id !== postId && old.post.sharedPost?.id !== postId) return old;
    return {
      ...old,
      post: mapPostOrShared(old.post as PostItem, postId, updater),
    };
  });

  queryClient.setQueriesData({ queryKey: ['user-posts'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    let changed = false;
    const posts = old.posts.map((p: PostItem) => {
      if (p.id === postId || p.sharedPost?.id === postId) {
        changed = true;
        return mapPostOrShared(p, postId, updater);
      }
      return p;
    });
    return changed ? { ...old, posts } : old;
  });

  queryClient.setQueriesData({ queryKey: ['video-recommendations'] }, (old: any) => {
    if (!old || !Array.isArray(old.pages)) return old;
    let anyChanged = false;
    const pages = old.pages.map((page: any) => {
      if (!page || !Array.isArray(page.videos)) return page;
      let pageChanged = false;
      const videos = page.videos.map((v: PostItem) => {
        if (v.id === postId || v.sharedPost?.id === postId) {
          pageChanged = true;
          anyChanged = true;
          return mapPostOrShared(v, postId, updater);
        }
        return v;
      });
      return pageChanged ? { ...page, videos } : page;
    });
    return anyChanged ? { ...old, pages } : old;
  });
}

export function removePostFromCaches(
  queryClient: QueryClient,
  postIdOrIds: number | number[]
) {
  const removed = new Set(Array.isArray(postIdOrIds) ? postIdOrIds : [postIdOrIds]);
  if (removed.size === 0) return;

  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) =>
    transformFeedPostPages(old, (list) => {
      const filtered = list.filter((p) => !removed.has(p.id));
      return filtered.length === list.length ? null : filtered;
    })
  );

  queryClient.setQueriesData({ queryKey: ['user-posts'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    const filtered = old.posts.filter((p: PostItem) => !removed.has(p.id));
    return filtered.length === old.posts.length ? old : { ...old, posts: filtered };
  });

  queryClient.setQueriesData({ queryKey: ['video-recommendations'] }, (old: any) => {
    if (!old || !Array.isArray(old.pages)) return old;
    return {
      ...old,
      pages: old.pages.map((page: any) =>
        Array.isArray(page?.videos)
          ? { ...page, videos: page.videos.filter((v: PostItem) => !removed.has(v.id)) }
          : page
      ),
    };
  });

  for (const id of removed) {
    queryClient.removeQueries({ queryKey: ['post', id], exact: true });
  }
}

export function prependPublicPostToFeeds(queryClient: QueryClient, post: PostItem) {
  if (!post || post.audience !== 'public') return;

  const queries = queryClient.getQueriesData<any>({ queryKey: ['feed'] });
  for (const [key, old] of queries) {
    if (!old) continue;
    const filter = Array.isArray(key) ? key[1] : undefined;
    const tag = Array.isArray(key) ? key[2] : undefined;

    if (tag) continue;
    const eligible =
      filter === 'home' ||
      filter === 'for_you' ||
      (filter === 'videos' && post.postType === 'video');
    if (!eligible) continue;

    if (Array.isArray(old.posts)) {
      if (old.posts.some((p: PostItem) => p.id === post.id)) continue;
      queryClient.setQueryData(key, {
        ...old,
        posts: [post, ...old.posts],
      });
    } else if (Array.isArray(old.pages) && old.pages.length > 0 && Array.isArray(old.pages[0]?.posts)) {
      const alreadyExists = old.pages.some(
        (page: any) => Array.isArray(page?.posts) && page.posts.some((p: PostItem) => p.id === post.id)
      );
      if (alreadyExists) continue;
      const firstPage = old.pages[0];
      queryClient.setQueryData(key, {
        ...old,
        pages: [{ ...firstPage, posts: [post, ...firstPage.posts] }, ...old.pages.slice(1)],
      });
    }
  }
}

export type FollowStatusValue = 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';

export interface UserFollowCountsPatch {
  userId: number;
  followerCount: number;
  followingCount: number;
  friendsCount: number;
}

export function patchAuthorFollowInCaches(
  queryClient: QueryClient,
  authorId: number,
  friendshipStatus: FollowStatusValue
) {
  const applyStatus = (p: PostItem): PostItem => {
    let next = p;
    if (p.authorId === authorId) {
      next = { ...next, author: { ...next.author, friendshipStatus } };
    }
    if (next.sharedPost && next.sharedPost.authorId === authorId) {
      next = {
        ...next,
        sharedPost: {
          ...next.sharedPost,
          author: { ...next.sharedPost.author, friendshipStatus },
        },
      };
    }
    return next;
  };

  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) =>
    transformFeedPostPages(old, (list) => list.map(applyStatus))
  );

  queryClient.setQueriesData({ queryKey: ['post'] }, (old: any) => {
    if (!old || !old.post) return old;
    return { ...old, post: applyStatus(old.post as PostItem) };
  });

  queryClient.setQueriesData({ queryKey: ['user-posts'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    return { ...old, posts: old.posts.map(applyStatus) };
  });

  queryClient.setQueriesData({ queryKey: ['video-recommendations'] }, (old: any) => {
    if (!old || !Array.isArray(old.pages)) return old;
    return {
      ...old,
      pages: old.pages.map((page: any) =>
        Array.isArray(page?.videos)
          ? { ...page, videos: page.videos.map(applyStatus) }
          : page
      ),
    };
  });

  queryClient.setQueriesData({ queryKey: ['profile'] }, (old: any) => {
    if (!old || !old.profile || old.profile.id !== authorId) return old;
    return {
      ...old,
      profile: {
        ...old.profile,
        friendshipStatus,
      },
    };
  });

  queryClient.setQueriesData({ queryKey: ['profile-follow-status'] }, (old: any) => {
    if (!old) return old;
    if (old.profile && old.profile.id === authorId) {
      return {
        ...old,
        friendshipStatus,
        profile: {
          ...old.profile,
          friendshipStatus,
        },
      };
    }
    return old;
  });

  queryClient.setQueriesData({ queryKey: ['creator-suggestions'] }, (old: any) => {
    if (!old || !Array.isArray(old.suggestions)) return old;
    let changed = false;
    const suggestions = old.suggestions.map((s: any) => {
      if (s.id !== authorId) return s;
      changed = true;
      return { ...s, friendshipStatus };
    });
    return changed ? { ...old, suggestions } : old;
  });
}

export function patchUserCountsInCaches(
  queryClient: QueryClient,
  counts: UserFollowCountsPatch[],
  currentUserId?: number | null
) {
  if (!Array.isArray(counts) || counts.length === 0) return;
  const countsById = new Map<number, UserFollowCountsPatch>();
  for (const item of counts) {
    if (item && Number.isInteger(item.userId)) {
      countsById.set(item.userId, item);
    }
  }
  if (countsById.size === 0) return;

  const applyPostAuthorCounts = (p: PostItem): PostItem => {
    let next = p;
    const authorCounts = countsById.get(p.authorId);
    if (authorCounts) {
      next = {
        ...next,
        author: {
          ...next.author,
          followerCount: authorCounts.followerCount,
        },
      };
    }
    if (next.sharedPost) {
      const sharedCounts = countsById.get(next.sharedPost.authorId);
      if (sharedCounts) {
        next = {
          ...next,
          sharedPost: {
            ...next.sharedPost,
            author: {
              ...next.sharedPost.author,
              followerCount: sharedCounts.followerCount,
            },
          },
        };
      }
    }
    return next;
  };

  queryClient.setQueriesData({ queryKey: ['profile'] }, (old: any) => {
    if (!old || !old.profile) return old;
    const c = countsById.get(old.profile.id);
    if (!c) return old;
    return {
      ...old,
      profile: {
        ...old.profile,
        followerCount: c.followerCount,
        followingCount: c.followingCount,
        friendsCount: c.friendsCount,
      },
    };
  });

  queryClient.setQueriesData({ queryKey: ['profile-follow-status'] }, (old: any) => {
    if (!old || !old.profile) return old;
    const c = countsById.get(old.profile.id);
    if (!c) return old;
    return {
      ...old,
      profile: {
        ...old.profile,
        followerCount: c.followerCount,
        followingCount: c.followingCount,
        friendsCount: c.friendsCount,
      },
    };
  });

  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) =>
    transformFeedPostPages(old, (list) => {
      let changed = false;
      const posts = list.map((p) => {
        if (countsById.has(p.authorId) || (p.sharedPost && countsById.has(p.sharedPost.authorId))) {
          changed = true;
          return applyPostAuthorCounts(p);
        }
        return p;
      });
      return changed ? posts : null;
    })
  );

  queryClient.setQueriesData({ queryKey: ['post'] }, (old: any) => {
    if (!old || !old.post) return old;
    const p = old.post as PostItem;
    if (!countsById.has(p.authorId) && !(p.sharedPost && countsById.has(p.sharedPost.authorId))) {
      return old;
    }
    return { ...old, post: applyPostAuthorCounts(p) };
  });

  queryClient.setQueriesData({ queryKey: ['user-posts'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    let changed = false;
    const posts = old.posts.map((p: PostItem) => {
      if (countsById.has(p.authorId) || (p.sharedPost && countsById.has(p.sharedPost.authorId))) {
        changed = true;
        return applyPostAuthorCounts(p);
      }
      return p;
    });
    return changed ? { ...old, posts } : old;
  });

  queryClient.setQueriesData({ queryKey: ['video-recommendations'] }, (old: any) => {
    if (!old || !Array.isArray(old.pages)) return old;
    let anyChanged = false;
    const pages = old.pages.map((page: any) => {
      if (!page || !Array.isArray(page.videos)) return page;
      let pageChanged = false;
      const videos = page.videos.map((v: PostItem) => {
        if (countsById.has(v.authorId) || (v.sharedPost && countsById.has(v.sharedPost.authorId))) {
          pageChanged = true;
          anyChanged = true;
          return applyPostAuthorCounts(v);
        }
        return v;
      });
      return pageChanged ? { ...page, videos } : page;
    });
    return anyChanged ? { ...old, pages } : old;
  });

  for (const keyPrefix of ['creator-suggestions', 'friend-suggestions']) {
    queryClient.setQueriesData({ queryKey: [keyPrefix] }, (old: any) => {
      if (!old || !Array.isArray(old.suggestions)) return old;
      let changed = false;
      const suggestions = old.suggestions.map((s: any) => {
        const c = countsById.get(s.id);
        if (!c) return s;
        changed = true;
        return { ...s, followerCount: c.followerCount };
      });
      return changed ? { ...old, suggestions } : old;
    });
  }

  if (typeof currentUserId === 'number' && countsById.has(currentUserId)) {
    const meCounts = countsById.get(currentUserId)!;
    queryClient.setQueriesData({ queryKey: ['creator-insights'] }, (old: any) => {
      if (!old || typeof old.followerCount !== 'number') return old;
      return { ...old, followerCount: meCounts.followerCount };
    });
  }
}

export function upsertCommentInCache(
  queryClient: QueryClient,
  postId: number,
  comment: ThreadComment
) {
  queryClient.setQueryData(['comments', postId], (old: any) => {
    if (!old || !Array.isArray(old.comments)) return old;
    const exists = old.comments.some((c: ThreadComment) => c.id === comment.id);
    if (exists) {
      return {
        ...old,
        comments: old.comments.map((c: ThreadComment) =>
          c.id === comment.id ? { ...c, ...comment } : c
        ),
      };
    }
    return {
      ...old,
      comments: [...old.comments, comment],
    };
  });
}

export function updateCommentInCache(
  queryClient: QueryClient,
  postId: number,
  commentId: number,
  content: string
) {
  queryClient.setQueryData(['comments', postId], (old: any) => {
    if (!old || !Array.isArray(old.comments)) return old;
    return {
      ...old,
      comments: old.comments.map((c: ThreadComment) =>
        c.id === commentId ? { ...c, content } : c
      ),
    };
  });
}

export function removeCommentFromCache(
  queryClient: QueryClient,
  postId: number,
  commentId: number
) {
  queryClient.setQueryData(['comments', postId], (old: any) => {
    if (!old || !Array.isArray(old.comments)) return old;
    return {
      ...old,
      comments: old.comments.filter((c: ThreadComment) => c.id !== commentId),
    };
  });
}

export function patchCommentReactionInCache(
  queryClient: QueryClient,
  postId: number | undefined,
  commentId: number,
  reactionCount: number,
  myReaction?: boolean
) {
  const updater = (old: any) => {
    if (!old || !Array.isArray(old.comments)) return old;
    let changed = false;
    const nextComments = old.comments.map((c: ThreadComment) => {
      if (c.id !== commentId) return c;
      changed = true;
      return {
        ...c,
        reactionCount,
        ...(typeof myReaction === 'boolean' ? { myReaction } : {}),
      };
    });
    return changed ? { ...old, comments: nextComments } : old;
  };

  if (typeof postId === 'number' && postId > 0) {
    queryClient.setQueryData(['comments', postId], updater);
  } else {
    queryClient.setQueriesData({ queryKey: ['comments'] }, updater);
  }
}
