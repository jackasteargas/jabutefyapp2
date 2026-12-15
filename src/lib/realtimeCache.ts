import type { QueryClient } from '@tanstack/react-query';
import type { PostItem } from '../components/PostCard';
import type { ThreadComment } from '../components/ui/CommentThread';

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
  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) => {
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

  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    const filtered = old.posts.filter((p: PostItem) => !removed.has(p.id));
    return filtered.length === old.posts.length ? old : { ...old, posts: filtered };
  });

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

  const queries = queryClient.getQueriesData<{ posts?: PostItem[] }>({ queryKey: ['feed'] });
  for (const [key, old] of queries) {
    if (!old || !Array.isArray(old.posts)) continue;
    const filter = Array.isArray(key) ? key[1] : undefined;
    const tag = Array.isArray(key) ? key[2] : undefined;

    if (tag) continue;
    const eligible =
      filter === 'home' ||
      filter === 'for_you' ||
      (filter === 'videos' && post.postType === 'video');
    if (!eligible) continue;
    if (old.posts.some((p) => p.id === post.id)) continue;

    queryClient.setQueryData(key, {
      ...old,
      posts: [post, ...old.posts],
    });
  }
}

export function patchAuthorFollowInCaches(
  queryClient: QueryClient,
  authorId: number,
  friendshipStatus: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none'
) {
  const applyStatus = (p: PostItem): PostItem =>
    p.authorId === authorId
      ? { ...p, author: { ...p.author, friendshipStatus } }
      : p;

  queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    return { ...old, posts: old.posts.map(applyStatus) };
  });

  queryClient.setQueriesData({ queryKey: ['post'] }, (old: any) => {
    if (!old || !old.post) return old;
    return { ...old, post: applyStatus(old.post as PostItem) };
  });

  queryClient.setQueriesData({ queryKey: ['user-posts'] }, (old: any) => {
    if (!old || !Array.isArray(old.posts)) return old;
    return { ...old, posts: old.posts.map(applyStatus) };
  });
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
