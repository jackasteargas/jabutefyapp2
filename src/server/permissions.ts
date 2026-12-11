export const ADMIN_PERMISSIONS = [
  'overview.view',
  'users.view',
  'users.manage',
  'users.delete',
  'content.view',
  'content.delete',
  'comments.view',
  'comments.delete',
  'moderation.manage',
  'filters.manage',
  'reports.manage',
  'communities.manage',
  'settings.manage',
  'audit.view',
  'team.manage',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface PermissionMeta {
  key: AdminPermission;
  label: string;
  group: string;
  description: string;
  mainAdminOnly?: boolean;
}

export const PERMISSION_CATALOG: PermissionMeta[] = [
  {
    key: 'overview.view',
    label: 'View Live Overview',
    group: 'Overview & Audit',
    description: 'View real-time platform KPIs, stats, and live activity stream',
  },
  {
    key: 'audit.view',
    label: 'View Audit Logs',
    group: 'Overview & Audit',
    description: 'Inspect administrator action history and automated moderation logs',
  },
  {
    key: 'users.view',
    label: 'View Users Table',
    group: 'Users',
    description: 'Search, filter, and inspect user accounts',
  },
  {
    key: 'users.manage',
    label: 'Suspend & Restore Users',
    group: 'Users',
    description: 'Suspend or reactivate user accounts',
  },
  {
    key: 'users.delete',
    label: 'Delete Users',
    group: 'Users',
    description: 'Soft-delete or permanently purge user accounts',
  },
  {
    key: 'content.view',
    label: 'View Posts, Videos & Reels',
    group: 'Content & Media',
    description: 'Browse and inspect all uploaded posts, videos, reels, and media assets',
  },
  {
    key: 'content.delete',
    label: 'Delete Posts, Videos, Reels & Media',
    group: 'Content & Media',
    description: 'Delete uploaded posts, videos, reels, and raw media files',
  },
  {
    key: 'comments.view',
    label: 'View Comments',
    group: 'Comments',
    description: 'Browse and search comments across posts, videos, and reels',
  },
  {
    key: 'comments.delete',
    label: 'Delete Comments',
    group: 'Comments',
    description: 'Remove individual or bulk comments',
  },
  {
    key: 'moderation.manage',
    label: 'Manage Moderation Queue',
    group: 'Automated Filtering',
    description: 'Approve or remove auto-flagged/hidden posts, videos, reels, and comments',
  },
  {
    key: 'filters.manage',
    label: 'Configure Automated Filters',
    group: 'Automated Filtering',
    description: 'Create, toggle, edit, and run automated content filter rules',
  },
  {
    key: 'reports.manage',
    label: 'Manage User Reports',
    group: 'Trust & Safety',
    description: 'Review, resolve, or dismiss user-submitted reports',
  },
  {
    key: 'communities.manage',
    label: 'Manage Groups, Pages & Listings',
    group: 'Communities',
    description: 'Moderate and delete groups, pages, and marketplace listings',
  },
  {
    key: 'settings.manage',
    label: 'Manage Settings & Sponsored',
    group: 'System',
    description: 'Update site notices, platform settings, and sponsored items',
  },
  {
    key: 'team.manage',
    label: 'Manage Admin Team & Controls',
    group: 'System',
    description: 'Main Admin only: add/remove admins and assign granular permissions',
    mainAdminOnly: true,
  },
];

export const ROLE_PRESETS: Record<
  string,
  { label: string; description: string; permissions: AdminPermission[] }
> = {
  full_admin: {
    label: 'Full Admin',
    description: 'All operational controls except adding/removing other admins',
    permissions: ADMIN_PERMISSIONS.filter((p) => p !== 'team.manage'),
  },
  content_moderator: {
    label: 'Content Moderator',
    description: 'Moderate posts, videos, reels, comments, media, and reports',
    permissions: [
      'overview.view',
      'content.view',
      'content.delete',
      'comments.view',
      'comments.delete',
      'moderation.manage',
      'reports.manage',
    ],
  },
  user_manager: {
    label: 'User Manager',
    description: 'View, suspend, restore, and delete user accounts',
    permissions: ['overview.view', 'users.view', 'users.manage', 'users.delete', 'reports.manage'],
  },
  filter_operator: {
    label: 'Auto-Filter Operator',
    description: 'Configure automated filter rules and review flagged content',
    permissions: [
      'overview.view',
      'content.view',
      'content.delete',
      'comments.view',
      'comments.delete',
      'moderation.manage',
      'filters.manage',
    ],
  },
};

export function sanitizePermissionList(input: unknown): AdminPermission[] {
  if (!Array.isArray(input)) return [];
  const valid = new Set<string>(ADMIN_PERMISSIONS);
  return Array.from(new Set(input.filter((p): p is AdminPermission => typeof p === 'string' && valid.has(p))));
}

export function isMainAdminRole(role: string): boolean {
  return role === 'super_admin';
}

export function isAdminPanelRole(role: string): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'moderator';
}

