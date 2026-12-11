import type { Express, Response } from 'express';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  adminPermissions,
  comments,
  contentFilterRules,
  groups,
  marketplaceListings,
  moderationQueue,
  pages,
  postMedia,
  posts,
  users,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireMainAdmin,
  requirePermission,
  type AuthRequest,
} from '../auth.ts';
import { writeAuditLog } from '../helpers.ts';
import {
  cleanupStorageForPostIds,
  cleanupStorageForUser,
  deleteMediaAssetWithStorage,
} from '../mediaCleanup.ts';
import {
  classifyPostTargetType,
  evaluateContentFilters,
  invalidateFilterRulesCache,
  recordModerationHits,
} from '../moderation.ts';
import {
  ADMIN_PERMISSIONS,
  isMainAdminRole,
  PERMISSION_CATALOG,
  ROLE_PRESETS,
  sanitizePermissionList,
} from '../permissions.ts';
import { broadcastAll, broadcastToAdmins, broadcastToUser, getOnlineUserIds, setAdminSocketRole } from '../ws.ts';

export function registerAdminExtendedRoutes(app: Express) {
  // ---------------------------------------------------------------------------
  // 1. Main Admin Team & Granular Permissions
  // ---------------------------------------------------------------------------
  app.get(
    '/api/admin/team',
    requireAuth,
    requirePermission('team.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const teamUsers = await db
          .select()
          .from(users)
          .where(or(eq(users.role, 'super_admin'), eq(users.role, 'admin'), eq(users.role, 'moderator')))
          .orderBy(desc(users.createdAt));

        const permRows = await db.select().from(adminPermissions);
        const permMap = new Map(permRows.map((p) => [p.userId, p]));
        const onlineIds = getOnlineUserIds();

        const members = teamUsers.map((u) => {
          const permRow = permMap.get(u.id);
          let permissions: string[] = [];
          if (isMainAdminRole(u.role)) {
            permissions = [...ADMIN_PERMISSIONS];
          } else if (permRow) {
            try {
              permissions = sanitizePermissionList(JSON.parse(permRow.permissionsJson || '[]'));
            } catch {
              permissions = [];
            }
          } else if (u.role === 'admin') {
            permissions = [...ROLE_PRESETS.full_admin.permissions];
          } else {
            permissions = [...ROLE_PRESETS.content_moderator.permissions];
          }

          return {
            id: u.id,
            username: u.username,
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            avatarUrl: u.avatarUrl,
            role: u.role,
            isMainAdmin: isMainAdminRole(u.role),
            roleLabel: isMainAdminRole(u.role)
              ? 'Main Admin'
              : permRow?.roleLabel || (u.role === 'admin' ? 'Full Admin' : 'Content Moderator'),
            permissions,
            notes: permRow?.notes || '',
            grantedById: permRow?.grantedById ?? null,
            online: onlineIds.has(u.id),
            status: u.status,
            createdAt: u.createdAt.toISOString(),
          };
        });

        return res.json({
          members,
          catalog: PERMISSION_CATALOG,
          presets: ROLE_PRESETS,
        });
      } catch (err) {
        console.error('Failed to load admin team:', err);
        return res.status(500).json({ error: 'Failed to load admin team' });
      }
    }
  );

  app.post('/api/admin/team', requireAuth, requireMainAdmin, async (req: AuthRequest, res: Response) => {
    const mainAdmin = req.currentUser!;
    const schema = z.object({
      identifier: z.string().min(1).max(180).optional(),
      userId: z.number().int().positive().optional(),
      role: z.enum(['admin', 'moderator']).default('moderator'),
      roleLabel: z.string().min(2).max(60).default('Moderator'),
      permissions: z.array(z.string()).default([]),
      notes: z.string().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.userId && !parsed.data.identifier)) {
      return res.status(400).json({ error: 'Provide a valid user ID, username, or email' });
    }

    try {
      let targetUser;
      if (parsed.data.userId) {
        const rows = await db.select().from(users).where(eq(users.id, parsed.data.userId)).limit(1);
        targetUser = rows[0];
      } else {
        const idStr = parsed.data.identifier!.trim().toLowerCase();
        const rows = await db
          .select()
          .from(users)
          .where(or(eq(users.email, idStr), eq(users.username, idStr)))
          .limit(1);
        targetUser = rows[0];
      }

      if (!targetUser) {
        return res.status(404).json({ error: 'User not found' });
      }
      if (isMainAdminRole(targetUser.role)) {
        return res.status(400).json({ error: 'Main Admin already has all permissions' });
      }

      const cleanPerms = sanitizePermissionList(parsed.data.permissions).filter(
        (p) => p !== 'team.manage'
      );

      await db
        .update(users)
        .set({ role: parsed.data.role, updatedAt: new Date() })
        .where(eq(users.id, targetUser.id));

      await db
        .insert(adminPermissions)
        .values({
          userId: targetUser.id,
          roleLabel: parsed.data.roleLabel.trim(),
          permissionsJson: JSON.stringify(cleanPerms),
          grantedById: mainAdmin.id,
          notes: parsed.data.notes.trim(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: adminPermissions.userId,
          set: {
            roleLabel: parsed.data.roleLabel.trim(),
            permissionsJson: JSON.stringify(cleanPerms),
            grantedById: mainAdmin.id,
            notes: parsed.data.notes.trim(),
            updatedAt: new Date(),
          },
        });

      setAdminSocketRole(targetUser.id, true);

      await writeAuditLog({
        adminId: mainAdmin.id,
        action: 'admin_team_member_added',
        targetType: 'user',
        targetId: targetUser.id,
        metadata: { role: parsed.data.role, roleLabel: parsed.data.roleLabel, permissions: cleanPerms },
      });

      broadcastToAdmins('admin:team_updated', { userId: targetUser.id, action: 'added' });
      broadcastToUser(targetUser.id, 'account:permissions_updated', { action: 'added' });
      return res.status(201).json({ success: true, userId: targetUser.id });
    } catch (err) {
      console.error('Failed to add team member:', err);
      return res.status(500).json({ error: 'Failed to add team member' });
    }
  });

  app.patch(
    '/api/admin/team/:userId',
    requireAuth,
    requireMainAdmin,
    async (req: AuthRequest, res: Response) => {
      const mainAdmin = req.currentUser!;
      const targetUserId = Number(req.params.userId);
      const schema = z.object({
        role: z.enum(['admin', 'moderator']).optional(),
        roleLabel: z.string().min(2).max(60).optional(),
        permissions: z.array(z.string()).optional(),
        notes: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(targetUserId) || !parsed.success) {
        return res.status(400).json({ error: 'Invalid team update payload' });
      }

      try {
        const rows = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
        const target = rows[0];
        if (!target) return res.status(404).json({ error: 'User not found' });
        if (isMainAdminRole(target.role)) {
          return res.status(400).json({ error: 'Main Admin permissions cannot be restricted' });
        }

        if (parsed.data.role) {
          await db
            .update(users)
            .set({ role: parsed.data.role, updatedAt: new Date() })
            .where(eq(users.id, targetUserId));
        }

        const existingPermRows = await db
          .select()
          .from(adminPermissions)
          .where(eq(adminPermissions.userId, targetUserId))
          .limit(1);

        const nextLabel =
          parsed.data.roleLabel?.trim() || existingPermRows[0]?.roleLabel || 'Moderator';
        const nextPerms = parsed.data.permissions
          ? sanitizePermissionList(parsed.data.permissions).filter((p) => p !== 'team.manage')
          : existingPermRows[0]
            ? sanitizePermissionList(JSON.parse(existingPermRows[0].permissionsJson || '[]'))
            : [];
        const nextNotes = parsed.data.notes ?? existingPermRows[0]?.notes ?? '';

        await db
          .insert(adminPermissions)
          .values({
            userId: targetUserId,
            roleLabel: nextLabel,
            permissionsJson: JSON.stringify(nextPerms),
            grantedById: mainAdmin.id,
            notes: nextNotes,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: adminPermissions.userId,
            set: {
              roleLabel: nextLabel,
              permissionsJson: JSON.stringify(nextPerms),
              grantedById: mainAdmin.id,
              notes: nextNotes,
              updatedAt: new Date(),
            },
          });

        await writeAuditLog({
          adminId: mainAdmin.id,
          action: 'admin_team_permissions_updated',
          targetType: 'user',
          targetId: targetUserId,
          metadata: { roleLabel: nextLabel, permissions: nextPerms },
        });

        broadcastToAdmins('admin:team_updated', { userId: targetUserId, action: 'updated' });
        broadcastToUser(targetUserId, 'account:permissions_updated', { action: 'updated' });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to update team permissions' });
      }
    }
  );

  app.delete(
    '/api/admin/team/:userId',
    requireAuth,
    requireMainAdmin,
    async (req: AuthRequest, res: Response) => {
      const mainAdmin = req.currentUser!;
      const targetUserId = Number(req.params.userId);
      if (!Number.isInteger(targetUserId)) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }
      if (targetUserId === mainAdmin.id) {
        return res.status(400).json({ error: 'Main Admin cannot revoke their own access' });
      }

      try {
        const rows = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
        if (!rows[0]) return res.status(404).json({ error: 'User not found' });
        if (isMainAdminRole(rows[0].role)) {
          return res.status(400).json({ error: 'Cannot revoke another Main Admin' });
        }

        await db.delete(adminPermissions).where(eq(adminPermissions.userId, targetUserId));
        await db
          .update(users)
          .set({ role: 'user', updatedAt: new Date() })
          .where(eq(users.id, targetUserId));

        setAdminSocketRole(targetUserId, false);

        await writeAuditLog({
          adminId: mainAdmin.id,
          action: 'admin_team_access_revoked',
          targetType: 'user',
          targetId: targetUserId,
        });

        broadcastToAdmins('admin:team_updated', { userId: targetUserId, action: 'removed' });
        broadcastToUser(targetUserId, 'account:permissions_updated', { action: 'removed' });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to revoke admin access' });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. User Deletion & Bulk User Actions
  // ---------------------------------------------------------------------------
  app.delete(
    '/api/admin/users/:id',
    requireAuth,
    requirePermission('users.delete'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const targetId = Number(req.params.id);
      const permanent = req.query.permanent === 'true';

      if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'Invalid user ID' });
      if (targetId === admin.id) {
        return res.status(400).json({ error: 'You cannot delete your own account from here' });
      }

      try {
        const rows = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
        const target = rows[0];
        if (!target) return res.status(404).json({ error: 'User not found' });
        if (isMainAdminRole(target.role)) {
          return res.status(403).json({ error: 'Main Admin accounts cannot be deleted' });
        }
        if (permanent && !req.isMainAdmin) {
          return res.status(403).json({ error: 'Only the Main Admin can permanently purge users' });
        }

        if (permanent) {
          await cleanupStorageForUser(targetId);
          await db.delete(users).where(eq(users.id, targetId));
        } else {
          await db
            .update(users)
            .set({ status: 'deleted', role: 'user', updatedAt: new Date() })
            .where(eq(users.id, targetId));
          await db
            .update(posts)
            .set({ isDeleted: true, moderationStatus: 'removed', updatedAt: new Date() })
            .where(eq(posts.authorId, targetId));
          await db.delete(adminPermissions).where(eq(adminPermissions.userId, targetId));
        }

        setAdminSocketRole(targetId, false);

        await writeAuditLog({
          adminId: admin.id,
          action: permanent ? 'user_purged' : 'user_deleted',
          targetType: 'user',
          targetId,
          metadata: { username: target.username, permanent },
        });

        broadcastToAdmins('admin:user_updated', { userId: targetId, status: 'deleted', permanent });
        broadcastToUser(targetId, 'account:status_changed', { status: 'deleted' });
        broadcastAll('user:moderated', { userId: targetId, status: 'deleted' });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to delete user' });
      }
    }
  );

  app.post(
    '/api/admin/users/bulk',
    requireAuth,
    requirePermission('users.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        ids: z.array(z.number().int().positive()).min(1).max(100),
        action: z.enum(['suspend', 'activate', 'delete']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid bulk user payload' });

      if (
        parsed.data.action === 'delete' &&
        !req.isMainAdmin &&
        !req.currentPermissions?.includes('users.delete')
      ) {
        return res.status(403).json({ error: 'Missing permission: users.delete' });
      }

      const safeIds = parsed.data.ids.filter((id) => id !== admin.id);
      if (safeIds.length === 0) {
        return res.status(400).json({ error: 'No eligible user IDs selected' });
      }

      try {
        const targets = await db.select().from(users).where(inArray(users.id, safeIds));
        const filteredIds = targets.filter((u) => !isMainAdminRole(u.role)).map((u) => u.id);
        if (filteredIds.length === 0) {
          return res.status(400).json({ error: 'No modifiable users in selection' });
        }

        const nextStatus =
          parsed.data.action === 'suspend'
            ? 'suspended'
            : parsed.data.action === 'activate'
              ? 'active'
              : 'deleted';

        await db
          .update(users)
          .set({ status: nextStatus, updatedAt: new Date() })
          .where(inArray(users.id, filteredIds));

        await writeAuditLog({
          adminId: admin.id,
          action: `users_bulk_${parsed.data.action}`,
          targetType: 'user',
          metadata: { ids: filteredIds },
        });

        broadcastToAdmins('admin:user_updated', { ids: filteredIds, status: nextStatus });
        for (const uid of filteredIds) {
          broadcastToUser(uid, 'account:status_changed', { status: nextStatus });
        }
        broadcastAll('user:moderated', { ids: filteredIds, status: nextStatus });
        return res.json({ success: true, count: filteredIds.length });
      } catch {
        return res.status(500).json({ error: 'Bulk user action failed' });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3. Content (Posts, Videos, Reels), Comments & Media Deletion
  // ---------------------------------------------------------------------------
  app.patch(
    '/api/admin/posts/:id/moderation',
    requireAuth,
    requirePermission('moderation.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const postId = Number(req.params.id);
      const schema = z.object({
        moderationStatus: z.enum(['approved', 'flagged', 'hidden', 'removed']),
        reason: z.string().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(postId) || !parsed.success) {
        return res.status(400).json({ error: 'Invalid moderation update' });
      }

      try {
        await db
          .update(posts)
          .set({
            moderationStatus: parsed.data.moderationStatus,
            moderationReason: parsed.data.reason,
            isDeleted: parsed.data.moderationStatus === 'removed',
            updatedAt: new Date(),
          })
          .where(eq(posts.id, postId));

        if (parsed.data.moderationStatus === 'removed') {
          await cleanupStorageForPostIds([postId]);
        }

        await writeAuditLog({
          adminId: admin.id,
          action: 'post_moderation_updated',
          targetType: 'post',
          targetId: postId,
          metadata: parsed.data,
        });

        broadcastToAdmins('admin:content_updated', {
          postId,
          moderationStatus: parsed.data.moderationStatus,
        });
        broadcastAll('post:moderated', {
          postId,
          moderationStatus: parsed.data.moderationStatus,
        });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to update content moderation status' });
      }
    }
  );

  app.post(
    '/api/admin/posts/bulk-delete',
    requireAuth,
    requirePermission('content.delete'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        ids: z.array(z.number().int().positive()).min(1).max(100),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid post IDs' });

      try {
        await cleanupStorageForPostIds(parsed.data.ids);
        await db
          .update(posts)
          .set({ isDeleted: true, moderationStatus: 'removed', updatedAt: new Date() })
          .where(inArray(posts.id, parsed.data.ids));

        await writeAuditLog({
          adminId: admin.id,
          action: 'posts_bulk_deleted',
          targetType: 'post',
          metadata: { ids: parsed.data.ids },
        });

        broadcastToAdmins('admin:content_deleted', { ids: parsed.data.ids });
        broadcastAll('post:deleted', { ids: parsed.data.ids });
        return res.json({ success: true, count: parsed.data.ids.length });
      } catch {
        return res.status(500).json({ error: 'Bulk post deletion failed' });
      }
    }
  );

  app.post(
    '/api/admin/comments/bulk-delete',
    requireAuth,
    requirePermission('comments.delete'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        ids: z.array(z.number().int().positive()).min(1).max(100),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid comment IDs' });

      try {
        await db
          .update(comments)
          .set({ isDeleted: true, moderationStatus: 'removed', updatedAt: new Date() })
          .where(inArray(comments.id, parsed.data.ids));

        await writeAuditLog({
          adminId: admin.id,
          action: 'comments_bulk_deleted',
          targetType: 'comment',
          metadata: { ids: parsed.data.ids },
        });

        broadcastToAdmins('admin:comment_deleted', { ids: parsed.data.ids });
        broadcastAll('comment:deleted', { ids: parsed.data.ids });
        return res.json({ success: true, count: parsed.data.ids.length });
      } catch {
        return res.status(500).json({ error: 'Bulk comment deletion failed' });
      }
    }
  );

  app.delete(
    '/api/admin/media/:id',
    requireAuth,
    requirePermission('content.delete'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const mediaId = Number(req.params.id);
      if (!Number.isInteger(mediaId)) return res.status(400).json({ error: 'Invalid media ID' });

      try {
        const result = await deleteMediaAssetWithStorage(mediaId);
        if (!result.deleted || !result.asset) {
          return res.status(404).json({ error: 'Media asset not found' });
        }

        await writeAuditLog({
          adminId: admin.id,
          action: 'media_deleted',
          targetType: 'media',
          targetId: mediaId,
          metadata: { kind: result.asset.kind, url: result.asset.url },
        });

        broadcastToAdmins('admin:media_deleted', { mediaId });
        broadcastAll('media:deleted', { mediaId });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to delete media asset' });
      }
    }
  );

  app.delete(
    '/api/admin/groups/:id',
    requireAuth,
    requirePermission('communities.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid group ID' });
      try {
        await db.delete(groups).where(eq(groups.id, id));
        await writeAuditLog({ adminId: admin.id, action: 'group_deleted', targetType: 'group', targetId: id });
        broadcastToAdmins('admin:community_updated', { type: 'group', id });
        broadcastAll('community:deleted', { type: 'group', id });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to delete group' });
      }
    }
  );

  app.delete(
    '/api/admin/pages/:id',
    requireAuth,
    requirePermission('communities.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid page ID' });
      try {
        await db.delete(pages).where(eq(pages.id, id));
        await writeAuditLog({ adminId: admin.id, action: 'page_deleted', targetType: 'page', targetId: id });
        broadcastToAdmins('admin:community_updated', { type: 'page', id });
        broadcastAll('community:deleted', { type: 'page', id });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to delete page' });
      }
    }
  );

  app.delete(
    '/api/admin/marketplace/:id',
    requireAuth,
    requirePermission('communities.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid listing ID' });
      try {
        await db.delete(marketplaceListings).where(eq(marketplaceListings.id, id));
        await writeAuditLog({ adminId: admin.id, action: 'listing_deleted', targetType: 'listing', targetId: id });
        broadcastToAdmins('admin:community_updated', { type: 'listing', id });
        broadcastAll('community:deleted', { type: 'listing', id });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to delete listing' });
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. Automated Content Filtering Rules & Moderation Queue
  // ---------------------------------------------------------------------------
  app.get(
    '/api/admin/filters',
    requireAuth,
    requirePermission('filters.manage'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const rows = await db
          .select()
          .from(contentFilterRules)
          .orderBy(desc(contentFilterRules.createdAt));
        return res.json({
          rules: rows.map((r) => ({
            ...r,
            targetTypes: (() => {
              try {
                return JSON.parse(r.targetTypesJson);
              } catch {
                return ['post', 'video', 'reel', 'comment'];
              }
            })(),
            lastTriggeredAt: r.lastTriggeredAt ? r.lastTriggeredAt.toISOString() : null,
            createdAt: r.createdAt.toISOString(),
            updatedAt: r.updatedAt.toISOString(),
          })),
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load automated filter rules' });
      }
    }
  );

  app.post(
    '/api/admin/filters',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const schema = z.object({
        name: z.string().min(2).max(100),
        description: z.string().max(300).optional().default(''),
        enabled: z.boolean().optional().default(true),
        targetTypes: z
          .array(z.enum(['post', 'video', 'reel', 'comment']))
          .min(1)
          .default(['post', 'video', 'reel', 'comment']),
        ruleType: z.enum(['keyword', 'regex', 'domain_link', 'spam_velocity', 'media_policy', 'ai_safety']),
        pattern: z.string().max(2000).default(''),
        action: z.enum(['flag_for_review', 'auto_hide', 'auto_delete', 'block_upload']),
        severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid filter rule payload' });

      try {
        const [created] = await db
          .insert(contentFilterRules)
          .values({
            name: parsed.data.name.trim(),
            description: parsed.data.description.trim(),
            enabled: parsed.data.enabled,
            targetTypesJson: JSON.stringify(parsed.data.targetTypes),
            ruleType: parsed.data.ruleType,
            pattern: parsed.data.pattern.trim(),
            action: parsed.data.action,
            severity: parsed.data.severity,
            createdById: admin.id,
          })
          .returning();

        invalidateFilterRulesCache();
        await writeAuditLog({
          adminId: admin.id,
          action: 'filter_rule_created',
          targetType: 'filter_rule',
          targetId: created.id,
          metadata: { name: created.name, ruleType: created.ruleType, action: created.action },
        });
        broadcastToAdmins('admin:filter_updated', { ruleId: created.id });
        return res.status(201).json({ rule: created });
      } catch {
        return res.status(500).json({ error: 'Failed to create filter rule' });
      }
    }
  );

  app.patch(
    '/api/admin/filters/:id',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const ruleId = Number(req.params.id);
      const schema = z.object({
        name: z.string().min(2).max(100).optional(),
        description: z.string().max(300).optional(),
        enabled: z.boolean().optional(),
        targetTypes: z.array(z.enum(['post', 'video', 'reel', 'comment'])).min(1).optional(),
        ruleType: z
          .enum(['keyword', 'regex', 'domain_link', 'spam_velocity', 'media_policy', 'ai_safety'])
          .optional(),
        pattern: z.string().max(2000).optional(),
        action: z.enum(['flag_for_review', 'auto_hide', 'auto_delete', 'block_upload']).optional(),
        severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(ruleId) || !parsed.success) {
        return res.status(400).json({ error: 'Invalid filter rule update' });
      }

      try {
        const updates: Record<string, unknown> = { updatedAt: new Date() };
        if (parsed.data.name !== undefined) updates.name = parsed.data.name.trim();
        if (parsed.data.description !== undefined) updates.description = parsed.data.description.trim();
        if (parsed.data.enabled !== undefined) updates.enabled = parsed.data.enabled;
        if (parsed.data.targetTypes !== undefined) {
          updates.targetTypesJson = JSON.stringify(parsed.data.targetTypes);
        }
        if (parsed.data.ruleType !== undefined) updates.ruleType = parsed.data.ruleType;
        if (parsed.data.pattern !== undefined) updates.pattern = parsed.data.pattern.trim();
        if (parsed.data.action !== undefined) updates.action = parsed.data.action;
        if (parsed.data.severity !== undefined) updates.severity = parsed.data.severity;

        const [updated] = await db
          .update(contentFilterRules)
          .set(updates)
          .where(eq(contentFilterRules.id, ruleId))
          .returning();
        if (!updated) return res.status(404).json({ error: 'Filter rule not found' });

        invalidateFilterRulesCache();
        await writeAuditLog({
          adminId: admin.id,
          action: 'filter_rule_updated',
          targetType: 'filter_rule',
          targetId: ruleId,
          metadata: parsed.data,
        });
        broadcastToAdmins('admin:filter_updated', { ruleId });
        return res.json({ rule: updated });
      } catch {
        return res.status(500).json({ error: 'Failed to update filter rule' });
      }
    }
  );

  app.delete(
    '/api/admin/filters/:id',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const ruleId = Number(req.params.id);
      if (!Number.isInteger(ruleId)) return res.status(400).json({ error: 'Invalid rule ID' });

      try {
        await db.delete(contentFilterRules).where(eq(contentFilterRules.id, ruleId));
        invalidateFilterRulesCache();
        await writeAuditLog({
          adminId: admin.id,
          action: 'filter_rule_deleted',
          targetType: 'filter_rule',
          targetId: ruleId,
        });
        broadcastToAdmins('admin:filter_updated', { ruleId });
        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to delete filter rule' });
      }
    }
  );

  app.post(
    '/api/admin/filters/scan',
    requireAuth,
    requirePermission('filters.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      try {
        const recentPosts = await db
          .select()
          .from(posts)
          .where(and(eq(posts.isDeleted, false), eq(posts.moderationStatus, 'approved')))
          .orderBy(desc(posts.createdAt))
          .limit(80);

        const postIds = recentPosts.map((p) => p.id);
        const mediaRows =
          postIds.length > 0
            ? await db.select().from(postMedia).where(inArray(postMedia.postId, postIds))
            : [];
        const mediaByPost = new Map<number, typeof mediaRows>();
        for (const m of mediaRows) {
          const arr = mediaByPost.get(m.postId) || [];
          arr.push(m);
          mediaByPost.set(m.postId, arr);
        }

        let flaggedCount = 0;
        for (const p of recentPosts) {
          const pMedia = mediaByPost.get(p.id) || [];
          const targetType = classifyPostTargetType(p.postType, pMedia);
          const evalRes = await evaluateContentFilters({
            targetType,
            content: p.content,
            linkUrl: p.linkUrl,
            linkTitle: p.linkTitle,
            media: pMedia.map((m) => ({
              mediaType: m.mediaType,
              durationSec: m.durationSec,
              width: m.width,
              height: m.height,
              caption: m.caption,
            })),
            authorId: p.authorId,
          });
          if (evalRes.decision !== 'allow') {
            flaggedCount += 1;
            await db
              .update(posts)
              .set({
                moderationStatus: evalRes.moderationStatus,
                moderationReason: evalRes.reason,
                isDeleted: evalRes.decision === 'auto_delete',
                updatedAt: new Date(),
              })
              .where(eq(posts.id, p.id));
            await recordModerationHits({
              targetType,
              targetId: p.id,
              authorId: p.authorId,
              evaluation: evalRes,
            });
          }
        }

        const recentComments = await db
          .select()
          .from(comments)
          .where(and(eq(comments.isDeleted, false), eq(comments.moderationStatus, 'approved')))
          .orderBy(desc(comments.createdAt))
          .limit(80);

        for (const c of recentComments) {
          const evalRes = await evaluateContentFilters({
            targetType: 'comment',
            content: c.content,
            authorId: c.authorId,
          });
          if (evalRes.decision !== 'allow') {
            flaggedCount += 1;
            await db
              .update(comments)
              .set({
                moderationStatus: evalRes.moderationStatus,
                moderationReason: evalRes.reason,
                isDeleted: evalRes.decision === 'auto_delete',
                updatedAt: new Date(),
              })
              .where(eq(comments.id, c.id));
            await recordModerationHits({
              targetType: 'comment',
              targetId: c.id,
              authorId: c.authorId,
              evaluation: evalRes,
            });
          }
        }

        await writeAuditLog({
          adminId: admin.id,
          action: 'retroactive_filter_scan',
          targetType: 'system',
          metadata: { scannedPosts: recentPosts.length, scannedComments: recentComments.length, flaggedCount },
        });

        return res.json({
          scannedPosts: recentPosts.length,
          scannedComments: recentComments.length,
          flaggedCount,
        });
      } catch (err) {
        console.error('Retroactive scan failed:', err);
        return res.status(500).json({ error: 'Retroactive scan failed' });
      }
    }
  );

  app.get(
    '/api/admin/moderation-queue',
    requireAuth,
    requirePermission('moderation.manage'),
    async (req: AuthRequest, res: Response) => {
      const status = String(req.query.status || 'pending');
      const targetType = String(req.query.targetType || 'all');

      try {
        const conditions = [];
        if (status !== 'all') {
          conditions.push(eq(moderationQueue.status, status));
        }
        if (targetType !== 'all') {
          conditions.push(eq(moderationQueue.targetType, targetType));
        }

        const rows = await db
          .select()
          .from(moderationQueue)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(moderationQueue.createdAt))
          .limit(100);

        const authorIds = Array.from(new Set(rows.map((r) => r.authorId).filter((id): id is number => Boolean(id))));
        const ruleIds = Array.from(new Set(rows.map((r) => r.ruleId).filter((id): id is number => Boolean(id))));

        const [authorRows, ruleRows] = await Promise.all([
          authorIds.length > 0 ? db.select().from(users).where(inArray(users.id, authorIds)) : Promise.resolve([]),
          ruleIds.length > 0
            ? db.select().from(contentFilterRules).where(inArray(contentFilterRules.id, ruleIds))
            : Promise.resolve([]),
        ]);

        const authorMap = new Map(authorRows.map((a) => [a.id, a]));
        const ruleMap = new Map(ruleRows.map((r) => [r.id, r]));

        return res.json({
          items: rows.map((item) => {
            const author = item.authorId ? authorMap.get(item.authorId) : undefined;
            const rule = item.ruleId ? ruleMap.get(item.ruleId) : undefined;
            return {
              ...item,
              authorUsername: author?.username || 'unknown',
              authorName: author ? `${author.firstName} ${author.lastName}`.trim() || author.username : 'Unknown',
              ruleName: rule?.name || 'Automated Rule',
              createdAt: item.createdAt.toISOString(),
              reviewedAt: item.reviewedAt ? item.reviewedAt.toISOString() : null,
            };
          }),
        });
      } catch {
        return res.status(500).json({ error: 'Failed to load moderation queue' });
      }
    }
  );

  app.patch(
    '/api/admin/moderation-queue/:id',
    requireAuth,
    requirePermission('moderation.manage'),
    async (req: AuthRequest, res: Response) => {
      const admin = req.currentUser!;
      const queueId = Number(req.params.id);
      const schema = z.object({
        action: z.enum(['approve', 'remove']),
      });
      const parsed = schema.safeParse(req.body);
      if (!Number.isInteger(queueId) || !parsed.success) {
        return res.status(400).json({ error: 'Invalid moderation action' });
      }

      try {
        const rows = await db
          .select()
          .from(moderationQueue)
          .where(eq(moderationQueue.id, queueId))
          .limit(1);
        const item = rows[0];
        if (!item) return res.status(404).json({ error: 'Queue item not found' });

        const nextQueueStatus = parsed.data.action === 'approve' ? 'approved' : 'removed';

        await db
          .update(moderationQueue)
          .set({
            status: nextQueueStatus,
            reviewedById: admin.id,
            reviewedAt: new Date(),
          })
          .where(eq(moderationQueue.id, queueId));

        if (item.targetType === 'comment') {
          await db
            .update(comments)
            .set({
              moderationStatus: parsed.data.action === 'approve' ? 'approved' : 'removed',
              isDeleted: parsed.data.action === 'remove',
              updatedAt: new Date(),
            })
            .where(eq(comments.id, item.targetId));
          if (parsed.data.action === 'remove') {
            broadcastAll('comment:deleted', { ids: [item.targetId] });
          }
        } else if (['post', 'video', 'reel'].includes(item.targetType)) {
          if (parsed.data.action === 'remove') {
            await cleanupStorageForPostIds([item.targetId]);
          }
          await db
            .update(posts)
            .set({
              moderationStatus: parsed.data.action === 'approve' ? 'approved' : 'removed',
              isDeleted: parsed.data.action === 'remove',
              updatedAt: new Date(),
            })
            .where(eq(posts.id, item.targetId));
          broadcastAll('post:moderated', {
            postId: item.targetId,
            moderationStatus: parsed.data.action === 'approve' ? 'approved' : 'removed',
          });
        }

        await writeAuditLog({
          adminId: admin.id,
          action: `moderation_queue_${parsed.data.action}`,
          targetType: item.targetType,
          targetId: item.targetId,
          metadata: { queueId },
        });

        broadcastToAdmins('admin:moderation_resolved', {
          queueId,
          action: parsed.data.action,
          targetType: item.targetType,
          targetId: item.targetId,
        });

        return res.json({ success: true });
      } catch {
        return res.status(500).json({ error: 'Failed to resolve moderation queue item' });
      }
    }
  );
}

