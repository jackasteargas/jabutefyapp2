import { eq, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, pool } from '../db/index.ts';
import { users } from '../db/schema.ts';

let bootstrapped = false;

export async function ensureAdminSchema(): Promise<void> {
  if (bootstrapped) return;
  bootstrapped = true;
  if (!isDatabaseConfigured) return;
  try {
    await pool.query(`
      ALTER TABLE posts
        ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved',
        ADD COLUMN IF NOT EXISTS moderation_reason text NOT NULL DEFAULT '';

      ALTER TABLE comments
        ADD COLUMN IF NOT EXISTS media_url text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved',
        ADD COLUMN IF NOT EXISTS moderation_reason text NOT NULL DEFAULT '';

      CREATE TABLE IF NOT EXISTS admin_permissions (
        id serial PRIMARY KEY,
        user_id integer NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        role_label text NOT NULL DEFAULT 'Moderator',
        permissions_json text NOT NULL DEFAULT '[]',
        granted_by_id integer REFERENCES users(id) ON DELETE SET NULL,
        notes text NOT NULL DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS admin_permissions_user_idx ON admin_permissions(user_id);

      CREATE TABLE IF NOT EXISTS content_filter_rules (
        id serial PRIMARY KEY,
        name text NOT NULL,
        description text NOT NULL DEFAULT '',
        enabled boolean NOT NULL DEFAULT true,
        target_types_json text NOT NULL DEFAULT '["post","video","reel","comment"]',
        rule_type text NOT NULL DEFAULT 'keyword',
        pattern text NOT NULL DEFAULT '',
        action text NOT NULL DEFAULT 'flag_for_review',
        severity text NOT NULL DEFAULT 'medium',
        hit_count integer NOT NULL DEFAULT 0,
        last_triggered_at timestamp,
        created_by_id integer REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS content_filter_rules_enabled_idx ON content_filter_rules(enabled);

      CREATE TABLE IF NOT EXISTS moderation_queue (
        id serial PRIMARY KEY,
        target_type text NOT NULL,
        target_id integer NOT NULL,
        author_id integer REFERENCES users(id) ON DELETE CASCADE,
        rule_id integer REFERENCES content_filter_rules(id) ON DELETE SET NULL,
        reason text NOT NULL DEFAULT '',
        matched_snippet text NOT NULL DEFAULT '',
        severity text NOT NULL DEFAULT 'medium',
        status text NOT NULL DEFAULT 'pending',
        reviewed_by_id integer REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS moderation_queue_status_idx ON moderation_queue(status, created_at);
      CREATE INDEX IF NOT EXISTS moderation_queue_target_idx ON moderation_queue(target_type, target_id);
    `);

    // Ensure at least one super_admin exists if there is already an admin user
    const superAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'super_admin'))
      .limit(1);

    if (superAdmins.length === 0) {
      const existingAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, 'admin'))
        .orderBy(sql`${users.id} ASC`)
        .limit(1);

      if (existingAdmins.length > 0) {
        await db
          .update(users)
          .set({ role: 'super_admin', updatedAt: new Date() })
          .where(eq(users.id, existingAdmins[0].id));
      }
    }
  } catch (err) {
    console.warn('Admin schema bootstrap warning:', (err as Error)?.message || err);
  }
}

