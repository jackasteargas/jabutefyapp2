import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '../store/useAppStore';
import { resolveNotificationRoute } from '../lib/notificationRoute';
import { getOrCreateSupabaseClient } from '../lib/supabase';
import {
  getFetchCredentials,
  resolveApiMediaTree,
  resolveApiUrl,
  resolveWsUrl,
} from '../lib/mobileRuntime';
import {
  patchAuthorFollowInCaches,
  patchCommentReactionInCache,
  patchPostInCaches,
  patchUserCountsInCaches,
  prependPublicPostToFeeds,
  removeCommentFromCache,
  removePostFromCaches,
  updateCommentInCache,
  upsertCommentInCache,
} from '../lib/realtimeCache';

type WsMessage = {
  event: string;
  data: any;
};

export function useWebSocket(
  onTyping?: (payload: { conversationId: number; userId: number; isTyping: boolean }) => void
) {
  const token = useAppStore((s) => s.token);
  const setWsConnected = useAppStore((s) => s.setWsConnected);
  const queryClient = useQueryClient();
  const wsRef = useRef<WebSocket | null>(null);
  const onTypingRef = useRef(onTyping);
  onTypingRef.current = onTyping;

  useEffect(() => {
    let stopped = false;
    let retryMs = 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let wsUp = false;
    let sbUp = false;

    const syncConnectionFlag = () => {
      setWsConnected(wsUp || sbUp);
    };

    const handleMessage = (rawMsg: WsMessage) => {
      const msg: WsMessage = {
        ...rawMsg,
        data: resolveApiMediaTree(rawMsg.data),
      };
      const state = useAppStore.getState();
      const me = state.user;
      const isAuthed = Boolean(state.token && me);

      if (msg.event === 'message:new' && isAuthed) {
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        if (msg.data?.conversationId) {
          queryClient.invalidateQueries({
            queryKey: ['messages', msg.data.conversationId],
          });
        }
        const isFromOther = me && msg.data?.senderId && msg.data.senderId !== me.id;
        const viewingThisChat =
          state.activeNav === 'messages' &&
          state.selectedConversationId === msg.data?.conversationId;
        if (isFromOther && !viewingThisChat && me.notifyMessages !== false) {
          state.pushToast({
            title: msg.data?.sender?.fullName || 'New message',
            body: msg.data?.body || msg.data?.attachmentName || 'Sent an attachment',
            avatarUrl: msg.data?.sender?.avatarUrl,
            avatarName: msg.data?.sender?.fullName,
            navTarget: 'messages',
            navOpts: { conversationId: msg.data?.conversationId },
          });
        }
      } else if (msg.event === 'message:reaction' && isAuthed) {
        if (msg.data?.conversationId) {
          queryClient.invalidateQueries({
            queryKey: ['messages', msg.data.conversationId],
          });
        }
        const isFromOther = me && msg.data?.actorId && msg.data.actorId !== me.id;
        const viewingThisChat =
          state.activeNav === 'messages' &&
          state.selectedConversationId === msg.data?.conversationId;
        if (isFromOther && !viewingThisChat && msg.data?.emoji && me.notifyMessages !== false) {
          state.pushToast({
            title: msg.data?.actorName || 'Message reaction',
            body: `Reacted ${msg.data.emoji} to a message`,
            avatarUrl: msg.data?.actorAvatar,
            avatarName: msg.data?.actorName,
            emojiBadge: msg.data.emoji,
            navTarget: 'messages',
            navOpts: { conversationId: msg.data?.conversationId },
          });
        }
      } else if (msg.event === 'message:read' && isAuthed) {
        if (msg.data?.conversationId) {
          queryClient.invalidateQueries({
            queryKey: ['messages', msg.data.conversationId],
          });
        }
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
      } else if (msg.event === 'notification:new' && isAuthed) {
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        const n = msg.data;
        if (n && n.type !== 'message') {
          const allow =
            (n.type === 'reaction' && me?.notifyLikes !== false) ||
            (n.type === 'comment' && me?.notifyComments !== false) ||
            ((n.type === 'friend_request' || n.type === 'friend_accepted') &&
              me?.notifyFriendRequests !== false) ||
            !['reaction', 'comment', 'friend_request', 'friend_accepted'].includes(n.type);

          if (allow) {
            const target = resolveNotificationRoute(n);
            state.pushToast({
              title: n.actor?.fullName || 'jabutefy',
              body: n.message || 'New activity',
              avatarUrl: n.actor?.avatarUrl,
              avatarName: n.actor?.fullName,
              navTarget: target.nav,
              navOpts: target.opts,
            });
          }
        }
      } else if (msg.event === 'gift:received' && isAuthed) {
        queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        if (msg.data?.postId) {
          queryClient.invalidateQueries({ queryKey: ['post-gifts', Number(msg.data.postId)] });
        }
        const g = msg.data;
        if (g) {
          state.pushToast({
            title: `${g.giftIcon || '🎁'} You received a gift!`,
            body: `${g.sender?.fullName || 'A supporter'} sent ${g.giftName || 'a gift'} (${g.coins || 0} coins)`,
            avatarUrl: g.sender?.avatarUrl,
            avatarName: g.sender?.fullName,
            emojiBadge: g.giftIcon || '🎁',
            navTarget: 'dashboard',
          });
        }
      } else if (msg.event === 'post:view' && msg.data?.postId && typeof msg.data?.viewCount === 'number') {
        const { postId, viewCount } = msg.data as { postId: number; viewCount: number };
        patchPostInCaches(queryClient, Number(postId), (p) => ({ ...p, viewCount }));
      } else if (msg.event === 'post:reaction' && msg.data?.postId) {
        const { postId, actorId, myReaction, reactionCounts, totalReactions } = msg.data as {
          postId: number;
          actorId?: number;
          myReaction: string | null;
          reactionCounts: Record<string, number>;
          totalReactions: number;
        };
        patchPostInCaches(queryClient, Number(postId), (p) => ({
          ...p,
          reactionCounts: reactionCounts ?? p.reactionCounts,
          totalReactions: typeof totalReactions === 'number' ? totalReactions : p.totalReactions,
          ...(me && actorId === me.id ? { myReaction: myReaction ?? null } : {}),
        }));
      } else if (msg.event === 'post:rating' && msg.data?.postId) {
        const { postId, actorId, myRating, ratingCount, averageRating } = msg.data as {
          postId: number;
          actorId?: number;
          myRating?: number | null;
          ratingCount?: number;
          averageRating?: number;
        };
        patchPostInCaches(queryClient, Number(postId), (p) => ({
          ...p,
          ratingCount: typeof ratingCount === 'number' ? ratingCount : p.ratingCount,
          averageRating: typeof averageRating === 'number' ? averageRating : p.averageRating,
          ...(me && actorId === me.id && (typeof myRating === 'number' || myRating === null)
            ? { myRating }
            : {}),
        }));
      } else if (msg.event === 'post:repost' && msg.data?.postId) {
        const { postId, actorId, reposted, repostCount } = msg.data as {
          postId: number;
          actorId?: number;
          reposted?: boolean;
          repostCount?: number;
        };
        patchPostInCaches(queryClient, Number(postId), (p) => ({
          ...p,
          repostCount: typeof repostCount === 'number' ? repostCount : p.repostCount,
          ...(me && actorId === me.id && typeof reposted === 'boolean'
            ? { isReposted: reposted }
            : {}),
        }));
      } else if (msg.event === 'post:comment_count' && msg.data?.postId && typeof msg.data?.commentCount === 'number') {
        const { postId, commentCount } = msg.data as { postId: number; commentCount: number };
        patchPostInCaches(queryClient, Number(postId), (p) => ({ ...p, commentCount }));
      } else if (msg.event === 'post:created' && msg.data?.post) {
        prependPublicPostToFeeds(queryClient, msg.data.post);
      } else if (msg.event === 'post:updated' && msg.data?.postId) {
        const { postId, content, audience, location } = msg.data as {
          postId: number;
          content?: string;
          audience?: string;
          location?: string;
        };
        patchPostInCaches(queryClient, Number(postId), (p) => ({
          ...p,
          ...(typeof content === 'string' ? { content } : {}),
          ...(typeof audience === 'string' ? { audience } : {}),
          ...(typeof location === 'string' ? { location } : {}),
        }));
      } else if (msg.event === 'post:deleted' || msg.event === 'post:moderated') {
        const removedIds: number[] = Array.isArray(msg.data?.ids)
          ? msg.data.ids.map(Number).filter(Boolean)
          : msg.data?.postId &&
            (!msg.data?.moderationStatus ||
              msg.data.moderationStatus === 'hidden' ||
              msg.data.moderationStatus === 'removed')
            ? [Number(msg.data.postId)]
            : [];
        if (removedIds.length > 0) {
          removePostFromCaches(queryClient, removedIds);
        }
      } else if (msg.event === 'comment:created' && msg.data?.postId) {
        const postId = Number(msg.data.postId);
        if (msg.data.comment) {
          upsertCommentInCache(queryClient, postId, msg.data.comment);
        }
        if (typeof msg.data.commentCount === 'number') {
          patchPostInCaches(queryClient, postId, (p) => ({
            ...p,
            commentCount: msg.data.commentCount,
          }));
        }
      } else if (msg.event === 'comment:updated' && msg.data?.postId && msg.data?.commentId) {
        updateCommentInCache(
          queryClient,
          Number(msg.data.postId),
          Number(msg.data.commentId),
          String(msg.data.content || '')
        );
      } else if (msg.event === 'comment:deleted') {
        if (msg.data?.postId && msg.data?.commentId) {
          removeCommentFromCache(
            queryClient,
            Number(msg.data.postId),
            Number(msg.data.commentId)
          );
        }
        if (msg.data?.postId && typeof msg.data?.commentCount === 'number') {
          patchPostInCaches(queryClient, Number(msg.data.postId), (p) => ({
            ...p,
            commentCount: msg.data.commentCount,
          }));
        }
      } else if (msg.event === 'comment:reaction' && msg.data?.commentId) {
        const { postId, commentId, actorId, reactionCount, myReaction } = msg.data as {
          postId?: number;
          commentId: number;
          actorId?: number;
          reactionCount: number;
          myReaction?: boolean;
        };
        patchCommentReactionInCache(
          queryClient,
          typeof postId === 'number' ? postId : undefined,
          Number(commentId),
          reactionCount,
          me && actorId === me.id ? Boolean(myReaction) : undefined
        );
      } else if (msg.event === 'media:deleted') {
        if (msg.data?.postId) {
          removePostFromCaches(queryClient, Number(msg.data.postId));
        }
      } else if (msg.event === 'sponsored:updated') {
        queryClient.invalidateQueries({ queryKey: ['sponsored'] });
      } else if (msg.event === 'settings:updated') {
        queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
        queryClient.invalidateQueries({ queryKey: ['public-settings'] });
        queryClient.invalidateQueries({ queryKey: ['profile'] });
      } else if (msg.event === 'user:follow_counts' && Array.isArray(msg.data?.counts)) {
        patchUserCountsInCaches(queryClient, msg.data.counts, me?.id);
      } else if (msg.event === 'user:follow_status' && isAuthed && msg.data?.targetUserId) {
        patchAuthorFollowInCaches(
          queryClient,
          Number(msg.data.targetUserId),
          msg.data.status
        );
        queryClient.invalidateQueries({ queryKey: ['friends'] });
        queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
        queryClient.invalidateQueries({ queryKey: ['creator-suggestions'] });
        queryClient.invalidateQueries({ queryKey: ['profile'] });
      } else if (msg.event === 'user:gift_approval' && isAuthed) {
        queryClient.invalidateQueries({ queryKey: ['wallet', 'me'] });
        queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: ['user-posts'] });
        if (msg.data?.approved) {
          state.pushToast({
            title: '🎁 Gifts Unlocked!',
            body: 'You are now approved to receive gifts. Open Creator Studio to view Earnings & Settings.',
            emojiBadge: '🎁',
            navTarget: 'dashboard',
          });
        }
      } else if (msg.event === 'user:gift_approval_public') {
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: ['user-posts'] });
        queryClient.invalidateQueries({ queryKey: ['profile'] });
      } else if (msg.event === 'user:verified') {
        queryClient.invalidateQueries({ queryKey: ['profile'] });
        queryClient.invalidateQueries({ queryKey: ['feed'] });
        queryClient.invalidateQueries({ queryKey: ['user-posts'] });
        queryClient.invalidateQueries({ queryKey: ['search'] });
        queryClient.invalidateQueries({ queryKey: ['comments'] });
        queryClient.invalidateQueries({ queryKey: ['friends'] });
        queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
        if (isAuthed && me && msg.data?.userId === me.id && typeof msg.data?.isVerified === 'boolean') {
          useAppStore.getState().setUser({ ...me, isVerified: msg.data.isVerified });
        }
      } else if (msg.event === 'community:deleted') {
        queryClient.invalidateQueries({ queryKey: ['marketplace'] });
      } else if (msg.event === 'account:status_changed' && isAuthed) {
        const nextStatus = msg.data?.status;
        if (nextStatus === 'suspended' || nextStatus === 'deleted') {
          state.signOutState();
          state.openAuthModal(
            nextStatus === 'suspended'
              ? 'Your account was suspended by an administrator.'
              : 'Your account was removed by an administrator.'
          );
        }
      } else if (msg.event === 'account:permissions_updated' && isAuthed) {
        fetch(resolveApiUrl('/api/auth/me'), {
          credentials: getFetchCredentials(),
          headers: { Authorization: `Bearer ${token}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.user) {
              useAppStore.getState().setUser(data.user);
              queryClient.invalidateQueries({ queryKey: ['admin'] });
            }
          })
          .catch(() => { });
      } else if (msg.event === 'typing' && isAuthed && onTypingRef.current) {
        onTypingRef.current(msg.data);
      } else if (msg.event.startsWith('admin:') && isAuthed) {
        queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
        if (msg.event === 'admin:content_created' || msg.event === 'admin:content_deleted' || msg.event === 'admin:content_updated') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
          state.pushAdminEvent({
            event: msg.event,
            summary:
              msg.event === 'admin:content_created'
                ? `New ${msg.data?.targetType || 'post'} #${msg.data?.id} (${msg.data?.moderationStatus || 'approved'})`
                : msg.event === 'admin:content_deleted'
                  ? `Deleted content (${(msg.data?.ids || []).join(', ')})`
                  : `Updated content #${msg.data?.postId} -> ${msg.data?.moderationStatus}`,
          });
        } else if (msg.event === 'admin:comment_created' || msg.event === 'admin:comment_deleted') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
          state.pushAdminEvent({
            event: msg.event,
            summary:
              msg.event === 'admin:comment_created'
                ? `New comment #${msg.data?.id} on post #${msg.data?.postId}`
                : `Deleted comment(s) ${(msg.data?.ids || []).join(', ')}`,
          });
        } else if (msg.event === 'admin:media_deleted') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'media'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
          state.pushAdminEvent({
            event: msg.event,
            summary: `Deleted media asset #${msg.data?.mediaId}`,
            severity: 'warning',
          });
        } else if (msg.event === 'admin:user_updated') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
          state.pushAdminEvent({
            event: msg.event,
            summary: `User moderation update (${msg.data?.status || msg.data?.role || 'updated'})`,
            severity: msg.data?.status === 'deleted' || msg.data?.status === 'suspended' ? 'warning' : 'info',
          });
        } else if (msg.event === 'admin:filter_triggered') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'moderation-queue'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'filters'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
          state.pushAdminEvent({
            event: msg.event,
            summary: `Auto-filter (${msg.data?.decision}) on ${msg.data?.targetType}: ${msg.data?.reason}`,
            severity: 'danger',
          });
        } else if (msg.event === 'admin:filter_updated' || msg.event === 'admin:moderation_resolved') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'filters'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'moderation-queue'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
        } else if (msg.event === 'admin:report_new') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] });
          state.pushAdminEvent({
            event: msg.event,
            summary: `New report on ${msg.data?.report?.targetType} #${msg.data?.report?.targetId}: ${msg.data?.report?.reason}`,
            severity: 'warning',
          });
        } else if (msg.event === 'admin:team_updated') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'team'] });
          queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
          state.pushAdminEvent({
            event: msg.event,
            summary: `Admin team permissions ${msg.data?.action || 'updated'} for user #${msg.data?.userId}`,
          });
        } else if (msg.event === 'admin:community_updated') {
          queryClient.invalidateQueries({ queryKey: ['admin', 'marketplace'] });
        }
      }
    };

    const connect = () => {
      if (stopped) return;
      const url = resolveWsUrl(token);
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        retryMs = 1000;
        wsUp = true;
        syncConnectionFlag();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as WsMessage;
          handleMessage(msg);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        wsUp = false;
        syncConnectionFlag();
        wsRef.current = null;
        if (!stopped && !sbUp) {
          timer = setTimeout(connect, retryMs);
          retryMs = Math.min(retryMs * 2, 15000);
        }
      };
    };

    connect();

    const activeSupabase = getOrCreateSupabaseClient();
    const sbChannel = activeSupabase
      ? activeSupabase
        .channel('jabutefy-live')
        .on('broadcast', { event: 'realtime' }, ({ payload }) => {
          if (!payload || typeof payload.event !== 'string') return;
          const me = useAppStore.getState().user;
          if (Array.isArray(payload.targetUserIds) && (!me || !payload.targetUserIds.includes(me.id))) {
            return;
          }
          if (
            payload.adminOnly &&
            (!me || !['super_admin', 'admin', 'moderator'].includes(me.role))
          ) {
            return;
          }
          handleMessage({ event: payload.event, data: payload.data });
        })
        .subscribe((status) => {
          sbUp = status === 'SUBSCRIBED';
          syncConnectionFlag();
        })
      : null;

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      wsRef.current?.close();
      wsRef.current = null;
      if (sbChannel && activeSupabase) {
        activeSupabase.removeChannel(sbChannel);
      }
      setWsConnected(false);
    };
  }, [token, queryClient, setWsConnected]);

  const sendTyping = (conversationId: number, recipientIds: number[], isTyping: boolean) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          event: 'typing',
          data: { conversationId, recipientIds, isTyping },
        })
      );
    }
  };

  return { sendTyping };
}
