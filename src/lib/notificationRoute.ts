import type { NavSection, NavigateOptions } from '../store/useAppStore';

export interface NotificationTargetInput {
  type: string;
  entityType?: string | null;
  entityId?: number | null;
  actor?: { username?: string | null } | null;
}

export function resolveNotificationRoute(n: NotificationTargetInput): {
  nav: NavSection;
  opts?: NavigateOptions;
} {
  const type = n.type || '';
  const entityType = n.entityType || '';
  const entityId = n.entityId ?? null;

  if ((type === 'message' || entityType === 'conversation') && entityId) {
    return { nav: 'messages', opts: { conversationId: entityId } };
  }
  if (type === 'message') {
    return { nav: 'messages' };
  }

  if (
    entityType === 'post' ||
    type === 'reaction' ||
    type === 'share' ||
    type === 'comment' ||
    type === 'comment_reply'
  ) {
    if (entityId) {
      return {
        nav: 'home',
        opts: {
          postId: entityId,
          openComments: type === 'comment' || type === 'comment_reply',
        },
      };
    }
    return { nav: 'home' };
  }

  if (type === 'friend_request' || type === 'friend_accepted') {
    if (n.actor?.username) {
      return { nav: 'profile', opts: { username: n.actor.username } };
    }
    return { nav: 'notifications' };
  }

  if (type === 'group_activity' || entityType === 'group') {
    return entityId ? { nav: 'groups', opts: { groupId: entityId } } : { nav: 'groups' };
  }

  if (type === 'event_invite' || entityType === 'event') {
    return entityId ? { nav: 'events', opts: { eventId: entityId } } : { nav: 'events' };
  }

  if (entityType === 'page') {
    return entityId ? { nav: 'pages', opts: { pageId: entityId } } : { nav: 'pages' };
  }

  if (entityType === 'user' && n.actor?.username) {
    return { nav: 'profile', opts: { username: n.actor.username } };
  }

  return { nav: 'notifications' };
}
