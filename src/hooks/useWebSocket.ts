import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '../store/useAppStore';
import { resolveNotificationRoute } from '../lib/notificationRoute';
import { getOrCreateSupabaseClient } from '../lib/supabase';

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
    if (!token) {
      setWsConnected(false);
      return;
    }

    let stopped = false;
    let retryMs = 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let wsUp = false;
    let sbUp = false;

    const syncConnectionFlag = () => {
      setWsConnected(wsUp || sbUp);
    };

    const handleMessage = (msg: WsMessage) => {
      const state = useAppStore.getState();
      const me = state.user;

          if (msg.event === 'message:new') {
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
          } else if (msg.event === 'message:reaction') {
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
          } else if (msg.event === 'message:read') {
            if (msg.data?.conversationId) {
              queryClient.invalidateQueries({
                queryKey: ['messages', msg.data.conversationId],
              });
            }
            queryClient.invalidateQueries({ queryKey: ['conversations'] });
          } else if (msg.event === 'notification:new') {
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
          } else if (msg.event === 'post:view' && msg.data?.postId && typeof msg.data?.viewCount === 'number') {
            const { postId, viewCount } = msg.data as { postId: number; viewCount: number };
            queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) => {
              if (!old || !Array.isArray(old.posts)) return old;
              return {
                ...old,
                posts: old.posts.map((p: any) => (p.id === postId ? { ...p, viewCount } : p)),
              };
            });
            queryClient.setQueriesData({ queryKey: ['video-recommendations'] }, (old: any) => {
              if (!old || !Array.isArray(old.pages)) return old;
              return {
                ...old,
                pages: old.pages.map((page: any) =>
                  Array.isArray(page.videos)
                    ? {
                        ...page,
                        videos: page.videos.map((v: any) =>
                          v.id === postId ? { ...v, viewCount } : v
                        ),
                      }
                    : page
                ),
              };
            });
          } else if (msg.event === 'post:deleted' || msg.event === 'post:moderated') {
            const removedIds = new Set<number>(
              Array.isArray(msg.data?.ids)
                ? msg.data.ids
                : msg.data?.postId &&
                    (!msg.data?.moderationStatus ||
                      msg.data.moderationStatus === 'hidden' ||
                      msg.data.moderationStatus === 'removed')
                  ? [Number(msg.data.postId)]
                  : []
            );
            if (removedIds.size > 0) {
              queryClient.setQueriesData({ queryKey: ['feed'] }, (old: any) => {
                if (!old || !Array.isArray(old.posts)) return old;
                return { ...old, posts: old.posts.filter((p: any) => !removedIds.has(p.id)) };
              });
              queryClient.setQueriesData({ queryKey: ['video-recommendations'] }, (old: any) => {
                if (!old || !Array.isArray(old.pages)) return old;
                return {
                  ...old,
                  pages: old.pages.map((page: any) =>
                    Array.isArray(page.videos)
                      ? { ...page, videos: page.videos.filter((v: any) => !removedIds.has(v.id)) }
                      : page
                  ),
                };
              });
            }
            queryClient.invalidateQueries({ queryKey: ['feed'] });
            queryClient.invalidateQueries({ queryKey: ['posts'] });
            queryClient.invalidateQueries({ queryKey: ['video-recommendations'] });
          } else if (msg.event === 'comment:deleted') {
            queryClient.invalidateQueries({ queryKey: ['comments'] });
            queryClient.invalidateQueries({ queryKey: ['feed'] });
          } else if (msg.event === 'media:deleted') {
            queryClient.invalidateQueries({ queryKey: ['feed'] });
            queryClient.invalidateQueries({ queryKey: ['video-recommendations'] });
          } else if (msg.event === 'sponsored:updated') {
            queryClient.invalidateQueries({ queryKey: ['sponsored'] });
          } else if (msg.event === 'settings:updated') {
            queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
          } else if (msg.event === 'community:deleted') {
            queryClient.invalidateQueries({ queryKey: ['groups'] });
            queryClient.invalidateQueries({ queryKey: ['pages'] });
            queryClient.invalidateQueries({ queryKey: ['marketplace'] });
          } else if (msg.event === 'account:status_changed') {
            const nextStatus = msg.data?.status;
            if (nextStatus === 'suspended' || nextStatus === 'deleted') {
              state.signOutState();
              state.openAuthModal(
                nextStatus === 'suspended'
                  ? 'Your account was suspended by an administrator.'
                  : 'Your account was removed by an administrator.'
              );
            }
          } else if (msg.event === 'account:permissions_updated') {
            fetch('/api/auth/me', {
              headers: { Authorization: `Bearer ${token}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((data) => {
                if (data?.user) {
                  useAppStore.getState().setUser(data.user);
                  queryClient.invalidateQueries({ queryKey: ['admin'] });
                }
              })
              .catch(() => {});
          } else if (msg.event === 'typing' && onTypingRef.current) {
            onTypingRef.current(msg.data);
          } else if (msg.event.startsWith('admin:')) {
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
              queryClient.invalidateQueries({ queryKey: ['admin', 'groups'] });
              queryClient.invalidateQueries({ queryKey: ['admin', 'pages'] });
              queryClient.invalidateQueries({ queryKey: ['admin', 'marketplace'] });
            }
          }
    };

    const connect = () => {
      if (stopped) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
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
