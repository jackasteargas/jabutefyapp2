import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { conversationMembers, users } from '../db/schema.ts';
import { parseCookies, SESSION_COOKIE_NAME, verifyTokenAndLoadUser } from './auth.ts';
import { buildAllowedCorsOrigins, isOriginAllowed } from './cors.ts';
import { isAdminPanelRole } from './permissions.ts';

// Only explicitly allowlisted public events may be published to the public
// Supabase Realtime broadcast topic. Private DMs, notifications, user status,
// and admin events are delivered exclusively over authenticated WebSockets.
const PUBLIC_REALTIME_EVENTS = new Set([
  'post:view',
  'post:reaction',
  'post:rating',
  'post:repost',
  'post:comment_count',
  'post:created',
  'post:updated',
  'post:deleted',
  'post:moderated',
  'comment:created',
  'comment:updated',
  'comment:deleted',
  'comment:reaction',
  'media:deleted',
  'sponsored:updated',
  'settings:updated',
  'user:follow_counts',
  'user:verified',
  'user:gift_approval_public',
  'user:moderated',
  'community:deleted',
]);

function publishSupabaseRealtime(payload: {
  event: string;
  data: unknown;
}) {
  if (!PUBLIC_REALTIME_EVENTS.has(payload.event)) return;

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) return;

  fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({
      messages: [
        {
          topic: 'jabutefy-live',
          event: 'realtime',
          payload,
        },
      ],
    }),
  }).catch(() => {});
}

interface AuthedSocket extends WebSocket {
  userId?: number;
  isAdmin?: boolean;
  isAlive?: boolean;
}

const userSockets = new Map<number, Set<AuthedSocket>>();
const publicSockets = new Set<AuthedSocket>();
const adminUserIds = new Set<number>();

export function getOnlineUserIds(): Set<number> {
  return new Set(userSockets.keys());
}

export function broadcastToUser(userId: number, event: string, data: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ event, data });
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(payload);
    }
  }
}

export function broadcastToUsers(userIds: number[], event: string, data: unknown) {
  for (const uid of userIds) {
    const sockets = userSockets.get(uid);
    if (!sockets || sockets.size === 0) continue;
    const payload = JSON.stringify({ event, data });
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
}

export function setAdminSocketRole(userId: number, isAdmin: boolean) {
  if (isAdmin) {
    adminUserIds.add(userId);
  } else {
    adminUserIds.delete(userId);
  }
  const sockets = userSockets.get(userId);
  if (sockets) {
    for (const sock of sockets) {
      sock.isAdmin = isAdmin;
    }
  }
}

export function broadcastToAdmins(event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const uid of adminUserIds) {
    const sockets = userSockets.get(uid);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
}

export function broadcastAll(event: string, data: unknown) {
  publishSupabaseRealtime({ event, data });
  const payload = JSON.stringify({ event, data });
  for (const sockets of userSockets.values()) {
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
  for (const sock of publicSockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(payload);
    }
  }
}

export function setupWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const allowedOrigins = buildAllowedCorsOrigins();

  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws') {
        return;
      }

      const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      if (rawOrigin) {
        const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        if (!isOriginAllowed(rawOrigin, hostHeader, allowedOrigins)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      }

      const cookies = parseCookies(req.headers.cookie);
      const token = (url.searchParams.get('token') || cookies[SESSION_COOKIE_NAME] || '').trim();
      const user = token ? await verifyTokenAndLoadUser(token) : null;
      if (token && (!user || user.status !== 'active')) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const authedWs = ws as AuthedSocket;
        authedWs.userId = user?.id;
        authedWs.isAdmin = user ? isAdminPanelRole(user.role) : false;
        authedWs.isAlive = true;
        wss.emit('connection', authedWs, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: AuthedSocket) => {
    const userId = ws.userId;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    if (!userId) {
      publicSockets.add(ws);
      ws.send(JSON.stringify({ event: 'connected', data: { userId: null } }));
      ws.on('close', () => {
        publicSockets.delete(ws);
      });
      return;
    }

    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId)!.add(ws);
    if (ws.isAdmin) {
      adminUserIds.add(userId);
    }

    ws.send(JSON.stringify({ event: 'connected', data: { userId } }));

    ws.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as {
          event?: string;
          data?: { recipientIds?: number[]; conversationId?: number; isTyping?: boolean };
        };
        if (
          parsed.event === 'typing' &&
          Number.isInteger(parsed.data?.conversationId) &&
          Array.isArray(parsed.data?.recipientIds)
        ) {
          const convId = Number(parsed.data!.conversationId);
          const members = await db
            .select({ userId: conversationMembers.userId })
            .from(conversationMembers)
            .where(eq(conversationMembers.conversationId, convId));
          const memberSet = new Set(members.map((m) => m.userId));
          if (!memberSet.has(userId)) return;
          const validRecipients = parsed.data!.recipientIds
            .filter((id) => typeof id === 'number' && id !== userId && memberSet.has(id));
          if (validRecipients.length > 0) {
            broadcastToUsers(validRecipients, 'typing', {
              conversationId: convId,
              userId,
              isTyping: Boolean(parsed.data!.isTyping),
            });
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', async () => {
      const set = userSockets.get(userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(userId);
          adminUserIds.delete(userId);
          try {
            await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, userId));
          } catch {
            // Ignore DB update errors on disconnect
          }
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return wss;
}
