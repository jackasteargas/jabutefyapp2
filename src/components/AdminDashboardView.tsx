import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Bot,
  Crown,
  FileText,
  Film,
  Flag,
  FolderKanban,
  HardDrive,
  Image as ImageIcon,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Moon,
  Radio,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { VerifiedBadge, formatCompactCount, formatRelativeTime } from './ui/Primitives';
import { AdminDataTable, type TableColumn } from './admin/AdminDataTable';
import { AdminTeamManager } from './admin/AdminTeamManager';
import { AdminAutoFilterPanel } from './admin/AdminAutoFilterPanel';

type AdminSection =
  | 'overview'
  | 'content'
  | 'comments'
  | 'media'
  | 'filters'
  | 'users'
  | 'reports'
  | 'team'
  | 'communities'
  | 'settings'
  | 'audit';

interface AdminPostRow {
  id: number;
  authorId: number;
  authorUsername: string;
  authorName: string;
  postType: string;
  contentKind: 'post' | 'video' | 'reel';
  content: string;
  audience: string;
  moderationStatus: string;
  moderationReason: string;
  viewCount: number;
  createdAt: string;
  media: Array<{
    id: number;
    url: string;
    thumbnailUrl: string;
    mediaType: string;
    caption: string;
    durationSec: number;
  }>;
}

interface AdminCommentRow {
  id: number;
  postId: number;
  authorId: number;
  authorUsername: string;
  authorName: string;
  content: string;
  moderationStatus: string;
  moderationReason: string;
  createdAt: string;
}

interface AdminUserRow {
  id: number;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
  online: boolean;
  emailVerified: boolean;
  isVerified: boolean;
  lastSeenAt: string;
  createdAt: string;
}

interface AdminMediaRow {
  id: number;
  ownerId: number;
  ownerUsername: string;
  kind: string;
  storageProvider: string;
  url: string;
  thumbnailUrl: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface AdminReportRow {
  id: number;
  reporterId: number;
  targetType: string;
  targetId: number;
  reason: string;
  details: string;
  status: string;
  createdAt: string;
}

export function AdminDashboardView() {
  const user = useAppStore((s) => s.user);
  const darkMode = useAppStore((s) => s.darkMode);
  const toggleDarkMode = useAppStore((s) => s.toggleDarkMode);
  const navigate = useAppStore((s) => s.navigate);
  const wsConnected = useAppStore((s) => s.wsConnected);
  const adminEvents = useAppStore((s) => s.adminEvents);
  const queryClient = useQueryClient();

  const isMainAdmin = Boolean(user?.isMainAdmin || user?.role === 'super_admin');
  const isAdminPanelUser =
    isMainAdmin || user?.role === 'admin' || user?.role === 'moderator';

  const hasPerm = (perm: string) => {
    if (!isAdminPanelUser) return false;
    if (isMainAdmin) return true;
    return (user?.permissions || []).includes(perm);
  };

  const navItems = useMemo(
    () =>
      [
        { id: 'overview' as const, label: 'Live Overview', icon: LayoutDashboard, perm: 'overview.view' },
        { id: 'content' as const, label: 'Posts, Videos & Reels', icon: Film, perm: 'content.view' },
        { id: 'comments' as const, label: 'Comments', icon: MessageSquare, perm: 'comments.view' },
        { id: 'media' as const, label: 'Uploaded Media', icon: HardDrive, perm: 'content.view' },
        {
          id: 'filters' as const,
          label: 'Auto-Filter & Queue',
          icon: Bot,
          perm: hasPerm('filters.manage') ? 'filters.manage' : 'moderation.manage',
        },
        { id: 'users' as const, label: 'Users', icon: Users, perm: 'users.view' },
        { id: 'reports' as const, label: 'Reports', icon: Flag, perm: 'reports.manage' },
        { id: 'team' as const, label: 'Admin Team & Controls', icon: Crown, perm: 'team.manage' },
        { id: 'communities' as const, label: 'Groups, Pages & Market', icon: FolderKanban, perm: 'communities.manage' },
        { id: 'settings' as const, label: 'Settings & Sponsored', icon: Settings, perm: 'settings.manage' },
        { id: 'audit' as const, label: 'Audit Logs', icon: Activity, perm: 'audit.view' },
      ].filter((item) => hasPerm(item.perm)),
    [user, isMainAdmin]
  );

  const [section, setSection] = useState<AdminSection>(() => navItems[0]?.id || 'overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Content filters & selection
  const [contentTypeFilter, setContentTypeFilter] = useState<'all' | 'post' | 'video' | 'reel'>('all');
  const [contentModFilter, setContentModFilter] = useState('all');
  const [contentSearch, setContentSearch] = useState('');
  const [contentPage, setContentPage] = useState(1);
  const [selectedPostIds, setSelectedPostIds] = useState<Array<number | string>>([]);
  const [inspectPost, setInspectPost] = useState<AdminPostRow | null>(null);

  // Comments filters & selection
  const [commentSearch, setCommentSearch] = useState('');
  const [commentModFilter, setCommentModFilter] = useState('all');
  const [commentPage, setCommentPage] = useState(1);
  const [selectedCommentIds, setSelectedCommentIds] = useState<Array<number | string>>([]);

  // Media filters
  const [mediaKind, setMediaKind] = useState('all');
  const [mediaSearch, setMediaSearch] = useState('');

  // Users filters & selection
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [userStatusFilter, setUserStatusFilter] = useState('all');
  const [userVerifiedFilter, setUserVerifiedFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [userPage, setUserPage] = useState(1);
  const [selectedUserIds, setSelectedUserIds] = useState<Array<number | string>>([]);

  // Settings & Sponsored state
  const [spTitle, setSpTitle] = useState('');
  const [spSub, setSpSub] = useState('');
  const [spUrl, setSpUrl] = useState('');
  const [spImg, setSpImg] = useState('');
  const [siteNotice, setSiteNotice] = useState('');
  const [mainAdminLabel, setMainAdminLabel] = useState('Founder');
  const [settingsSavedBanner, setSettingsSavedBanner] = useState('');

  // Queries
  const overviewQuery = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => apiFetch<{ stats: Record<string, number> }>('/api/admin/overview'),
    enabled: isAdminPanelUser && hasPerm('overview.view'),
  });

  const postsQuery = useQuery({
    queryKey: ['admin', 'posts', contentTypeFilter, contentModFilter, contentSearch, contentPage],
    queryFn: () =>
      apiFetch<{ posts: AdminPostRow[] }>(
        `/api/admin/posts?contentType=${contentTypeFilter}&moderationStatus=${contentModFilter}&q=${encodeURIComponent(
          contentSearch
        )}&page=${contentPage}&limit=50`
      ),
    enabled: isAdminPanelUser && section === 'content' && hasPerm('content.view'),
  });

  const commentsQuery = useQuery({
    queryKey: ['admin', 'comments', commentSearch, commentModFilter, commentPage],
    queryFn: () =>
      apiFetch<{ comments: AdminCommentRow[] }>(
        `/api/admin/comments?q=${encodeURIComponent(commentSearch)}&moderationStatus=${commentModFilter}&page=${commentPage}&limit=50`
      ),
    enabled: isAdminPanelUser && section === 'comments' && hasPerm('comments.view'),
  });

  const mediaQuery = useQuery({
    queryKey: ['admin', 'media', mediaKind],
    queryFn: () => apiFetch<{ media: AdminMediaRow[] }>(`/api/admin/media?kind=${mediaKind}`),
    enabled: isAdminPanelUser && section === 'media' && hasPerm('content.view'),
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', userSearch, userRoleFilter, userStatusFilter, userVerifiedFilter, userPage],
    queryFn: () =>
      apiFetch<{ users: AdminUserRow[]; total: number }>(
        `/api/admin/users?q=${encodeURIComponent(userSearch)}&role=${userRoleFilter}&status=${userStatusFilter}&verified=${userVerifiedFilter}&page=${userPage}&limit=50`
      ),
    enabled: isAdminPanelUser && section === 'users' && hasPerm('users.view'),
  });

  const reportsQuery = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: () => apiFetch<{ reports: AdminReportRow[] }>('/api/admin/reports'),
    enabled: isAdminPanelUser && section === 'reports' && hasPerm('reports.manage'),
  });

  const groupsQuery = useQuery({
    queryKey: ['admin', 'groups'],
    queryFn: () => apiFetch<{ groups: Array<{ id: number; name: string; privacy: string; createdAt: string }> }>('/api/admin/groups'),
    enabled: isAdminPanelUser && section === 'communities' && hasPerm('communities.manage'),
  });

  const pagesQuery = useQuery({
    queryKey: ['admin', 'pages'],
    queryFn: () => apiFetch<{ pages: Array<{ id: number; name: string; category: string; createdAt: string }> }>('/api/admin/pages'),
    enabled: isAdminPanelUser && section === 'communities' && hasPerm('communities.manage'),
  });

  const listingsQuery = useQuery({
    queryKey: ['admin', 'marketplace'],
    queryFn: () =>
      apiFetch<{ listings: Array<{ id: number; title: string; price: string; status: string }> }>(
        '/api/admin/marketplace'
      ),
    enabled: isAdminPanelUser && section === 'communities' && hasPerm('communities.manage'),
  });

  const sponsoredQuery = useQuery({
    queryKey: ['sponsored'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: number; title: string; subtitle: string; targetUrl: string }> }>(
        '/api/sponsored'
      ),
    enabled: isAdminPanelUser && section === 'settings' && hasPerm('settings.manage'),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => apiFetch<{ settings: Record<string, string> }>('/api/admin/settings'),
    enabled: isAdminPanelUser && section === 'settings' && hasPerm('settings.manage'),
  });

  useEffect(() => {
    const s = settingsQuery.data?.settings;
    if (!s) return;
    if (typeof s.site_notice === 'string') setSiteNotice(s.site_notice);
    if (typeof s.main_admin_label === 'string') {
      setMainAdminLabel(s.main_admin_label || 'Founder');
    }
  }, [settingsQuery.data?.settings]);

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: () =>
      apiFetch<{
        logs: Array<{
          id: number;
          actorId: number | null;
          actorUsername: string;
          action: string;
          targetType: string;
          targetId: number | null;
          createdAt: string;
        }>;
      }>('/api/admin/audit-logs'),
    enabled: isAdminPanelUser && section === 'audit' && hasPerm('audit.view'),
  });

  // Mutations
  const deletePostMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/posts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
      setInspectPost(null);
    },
  });

  const bulkDeletePostsMutation = useMutation({
    mutationFn: (ids: number[]) =>
      apiFetch('/api/admin/posts/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    onSuccess: () => {
      setSelectedPostIds([]);
      queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const modPostMutation = useMutation({
    mutationFn: ({ id, moderationStatus }: { id: number; moderationStatus: string }) =>
      apiFetch(`/api/admin/posts/${id}/moderation`, {
        method: 'PATCH',
        body: JSON.stringify({ moderationStatus }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
      setInspectPost(null);
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/comments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const bulkDeleteCommentsMutation = useMutation({
    mutationFn: (ids: number[]) =>
      apiFetch('/api/admin/comments/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    onSuccess: () => {
      setSelectedCommentIds([]);
      queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const deleteMediaMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/media/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'media'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({
      id,
      status,
      role,
      isVerified,
    }: {
      id: number;
      status?: string;
      role?: string;
      isVerified?: boolean;
    }) =>
      apiFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, role, isVerified }),
      }),
    onSuccess: (_res, vars) => {
      if (typeof vars.isVerified === 'boolean' && user && vars.id === user.id) {
        useAppStore.getState().setUser({ ...user, isVerified: vars.isVerified });
      }
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['user-posts'] });
      queryClient.invalidateQueries({ queryKey: ['search'] });
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: ({ id, permanent }: { id: number; permanent?: boolean }) =>
      apiFetch(`/api/admin/users/${id}${permanent ? '?permanent=true' : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const bulkUsersMutation = useMutation({
    mutationFn: ({ ids, action }: { ids: number[]; action: 'suspend' | 'activate' | 'delete' }) =>
      apiFetch('/api/admin/users/bulk', {
        method: 'POST',
        body: JSON.stringify({ ids, action }),
      }),
    onSuccess: () => {
      setSelectedUserIds([]);
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const resolveReportMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'resolved' | 'dismissed' }) =>
      apiFetch(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const deleteGroupMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/groups/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'groups'] }),
  });

  const deletePageMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/pages/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'pages'] }),
  });

  const deleteListingMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/marketplace/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'marketplace'] }),
  });

  const createSponsoredMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/sponsored', {
        method: 'POST',
        body: JSON.stringify({
          title: spTitle,
          subtitle: spSub,
          targetUrl: spUrl,
          imageUrl: spImg,
        }),
      }),
    onSuccess: () => {
      setSpTitle('');
      setSpSub('');
      setSpUrl('');
      setSpImg('');
      queryClient.invalidateQueries({ queryKey: ['sponsored'] });
    },
  });

  const deleteSponsoredMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/sponsored/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sponsored'] }),
  });

  const saveSettingMutation = useMutation({
    mutationFn: (payload: Record<string, string>) =>
      apiFetch<{ success: boolean; settings?: Record<string, string> }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      queryClient.invalidateQueries({ queryKey: ['public-settings'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      if ('main_admin_label' in vars) {
        setSettingsSavedBanner('Main Admin profile label updated.');
      } else {
        setSettingsSavedBanner('Settings saved.');
      }
      setTimeout(() => setSettingsSavedBanner(''), 2500);
    },
  });

  if (!isAdminPanelUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F0F2F5] p-6 dark:bg-[#18191A]">
        <div className="max-w-md rounded-2xl border border-[#E4E6EB] bg-white p-8 text-center shadow-lg dark:border-[#3E4042] dark:bg-[#242526]">
          <ShieldCheck className="mx-auto mb-3 h-12 w-12 text-[#E41E3F]" />
          <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB]">
            Admin Access Required
          </h1>
          <p className="mt-2 text-sm text-[#65676B] dark:text-[#B0B3B8]">
            You need an Administrator or Moderator role assigned by the Main Admin to open the Control Center.
          </p>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#0866FF] px-5 py-2.5 text-sm font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4" /> Back to App
          </button>
        </div>
      </div>
    );
  }

  const stats = overviewQuery.data?.stats || {};

  // Table Columns
  const postColumns: TableColumn<AdminPostRow>[] = [
    {
      key: 'id',
      label: 'ID',
      sortable: true,
      sortValue: (p) => p.id,
      render: (p) => <span className="font-mono-tabular text-xs font-semibold">#{p.id}</span>,
    },
    {
      key: 'kind',
      label: 'Type',
      sortable: true,
      sortValue: (p) => p.contentKind,
      render: (p) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${
            p.contentKind === 'reel'
              ? 'bg-pink-100 text-pink-700 dark:bg-pink-950/40 dark:text-pink-300'
              : p.contentKind === 'video'
                ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          {p.contentKind === 'reel' ? (
            <Film className="h-3 w-3" />
          ) : p.contentKind === 'video' ? (
            <Video className="h-3 w-3" />
          ) : (
            <FileText className="h-3 w-3" />
          )}
          {p.contentKind}
        </span>
      ),
    },
    {
      key: 'content',
      label: 'Content Preview',
      render: (p) => (
        <div className="flex max-w-sm items-center gap-2.5">
          {p.media[0]?.thumbnailUrl || p.media[0]?.url ? (
            <img
              src={p.media[0].thumbnailUrl || p.media[0].url}
              alt=""
              className="h-10 w-10 shrink-0 rounded-lg object-cover bg-[#F0F2F5]"
            />
          ) : null}
          <div className="min-w-0">
            <p className="truncate font-medium text-[#050505] dark:text-[#E4E6EB]">
              {p.content || '(media upload)'}
            </p>
            <p className="text-xs text-[#65676B]">
              @{p.authorUsername} · {p.audience}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'moderationStatus',
      label: 'Moderation',
      render: (p) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold capitalize ${
            p.moderationStatus === 'approved'
              ? 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300'
              : p.moderationStatus === 'hidden'
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-red-100 text-[#E41E3F] dark:bg-red-950/40'
          }`}
        >
          {p.moderationStatus}
        </span>
      ),
    },
    {
      key: 'views',
      label: 'Views',
      align: 'right',
      sortable: true,
      sortValue: (p) => p.viewCount,
      render: (p) => <span className="font-mono-tabular text-xs">{formatCompactCount(p.viewCount)}</span>,
    },
    {
      key: 'createdAt',
      label: 'Uploaded',
      sortable: true,
      sortValue: (p) => p.createdAt,
      render: (p) => <span className="text-xs text-[#65676B]">{formatRelativeTime(p.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {hasPerm('content.delete') && (
            <button
              type="button"
              onClick={() => deletePostMutation.mutate(p.id)}
              className="rounded-lg p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
              title="Delete content"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const commentColumns: TableColumn<AdminCommentRow>[] = [
    {
      key: 'id',
      label: 'ID',
      sortable: true,
      sortValue: (c) => c.id,
      render: (c) => <span className="font-mono-tabular text-xs font-semibold">#{c.id}</span>,
    },
    {
      key: 'author',
      label: 'Author',
      render: (c) => (
        <div>
          <p className="font-semibold text-[#050505] dark:text-[#E4E6EB]">{c.authorName}</p>
          <p className="text-xs text-[#65676B]">@{c.authorUsername}</p>
        </div>
      ),
    },
    {
      key: 'content',
      label: 'Comment',
      render: (c) => (
        <p className="max-w-md truncate text-sm text-[#050505] dark:text-[#E4E6EB]">{c.content}</p>
      ),
    },
    {
      key: 'postId',
      label: 'Post',
      render: (c) => <span className="font-mono-tabular text-xs">Post #{c.postId}</span>,
    },
    {
      key: 'moderationStatus',
      label: 'Status',
      render: (c) => (
        <span className="rounded-full bg-[#F0F2F5] px-2 py-0.5 text-[11px] font-semibold capitalize dark:bg-[#3A3B3C]">
          {c.moderationStatus}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Posted',
      sortable: true,
      sortValue: (c) => c.createdAt,
      render: (c) => <span className="text-xs text-[#65676B]">{formatRelativeTime(c.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Delete',
      align: 'right',
      render: (c) =>
        hasPerm('comments.delete') ? (
          <button
            type="button"
            onClick={() => deleteCommentMutation.mutate(c.id)}
            className="rounded-lg p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null,
    },
  ];

  const userColumns: TableColumn<AdminUserRow>[] = [
    {
      key: 'user',
      label: 'User',
      sortable: true,
      sortValue: (u) => u.username,
      render: (u) => (
        <div className="flex items-center gap-2.5">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[#E4E6EB] text-xs font-bold dark:bg-[#3A3B3C]">
            {(u.firstName?.[0] || u.username[0] || 'U').toUpperCase()}
            {u.online && (
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#31A24C]" />
            )}
          </div>
          <div>
            <p className="flex items-center gap-1.5 font-semibold text-[#050505] dark:text-[#E4E6EB]">
              <span>{`${u.firstName} ${u.lastName}`.trim() || u.username}</span>
              {u.isVerified && <VerifiedBadge size="xs" />}
            </p>
            <p className="text-xs text-[#65676B]">
              @{u.username} · {u.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      sortable: true,
      sortValue: (u) => u.role,
      render: (u) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
            u.role === 'super_admin'
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
              : u.role === 'admin' || u.role === 'moderator'
                ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
          }`}
        >
          {u.role === 'super_admin' ? 'Main Admin' : u.role}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      sortValue: (u) => u.status,
      render: (u) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold capitalize ${
            u.status === 'active'
              ? 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300'
              : u.status === 'suspended'
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-red-100 text-[#E41E3F] dark:bg-red-950/40'
          }`}
        >
          {u.status}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Joined',
      sortable: true,
      sortValue: (u) => u.createdAt,
      render: (u) => <span className="text-xs text-[#65676B]">{formatRelativeTime(u.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Controls',
      align: 'right',
      render: (u) => {
        const canToggleBadge =
          u.status !== 'deleted' &&
          (u.role === 'super_admin' ? isMainAdmin : hasPerm('users.manage'));
        return (
          <div className="flex items-center justify-end gap-1.5">
            {canToggleBadge && (
              <button
                type="button"
                disabled={updateUserMutation.isPending}
                onClick={() =>
                  updateUserMutation.mutate({ id: u.id, isVerified: !u.isVerified })
                }
                title={
                  u.isVerified
                    ? 'Remove blue verification badge'
                    : 'Grant blue verification badge'
                }
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  u.isVerified
                    ? 'bg-[#E7F3FF] text-[#1D9BF0] hover:bg-[#D8EBFF] dark:bg-[#1D9BF0]/20 dark:text-[#60A5FA]'
                    : 'border border-[#CED0D4] bg-white text-[#65676B] hover:border-[#1D9BF0] hover:text-[#1D9BF0] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
                }`}
              >
                <BadgeCheck className="h-3.5 w-3.5" />
                <span>{u.isVerified ? 'Verified' : 'Verify'}</span>
              </button>
            )}
            {u.role === 'super_admin' ? (
              <span className="text-xs font-medium text-[#65676B]">Protected</span>
            ) : (
              <>
                {hasPerm('users.manage') && u.status !== 'deleted' && (
                  <select
                    value={u.status}
                    onChange={(e) =>
                      updateUserMutation.mutate({ id: u.id, status: e.target.value })
                    }
                    className="rounded-lg border border-[#CED0D4] px-2 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                )}
                {hasPerm('users.delete') && u.id !== user?.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const msg =
                        u.status === 'deleted' && isMainAdmin
                          ? `Permanently purge @${u.username} from database?`
                          : `Delete user @${u.username}?`;
                      if (confirm(msg)) {
                        deleteUserMutation.mutate({
                          id: u.id,
                          permanent: u.status === 'deleted' && isMainAdmin,
                        });
                      }
                    }}
                    className="rounded-lg p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
                    title={
                      u.status === 'deleted' && isMainAdmin
                        ? 'Permanently purge user'
                        : 'Delete user'
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
          </div>
        );
      },
    },
  ];

  const filteredMedia = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    const list = mediaQuery.data?.media || [];
    if (!q) return list;
    return list.filter(
      (m) =>
        m.ownerUsername.toLowerCase().includes(q) ||
        m.mimeType.toLowerCase().includes(q) ||
        m.kind.toLowerCase().includes(q)
    );
  }, [mediaQuery.data?.media, mediaSearch]);

  const mediaColumns: TableColumn<AdminMediaRow>[] = [
    {
      key: 'preview',
      label: 'Upload',
      render: (m) => (
        <div className="flex items-center gap-2.5">
          {m.kind === 'image' ? (
            <img src={m.url} alt="" className="h-10 w-10 rounded-lg object-cover bg-[#F0F2F5]" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]">
              {m.kind === 'video' ? <Video className="h-5 w-5 text-[#0866FF]" /> : <ImageIcon className="h-5 w-5" />}
            </div>
          )}
          <div>
            <p className="font-mono text-xs font-semibold">#{m.id} · {m.kind}</p>
            <p className="text-xs text-[#65676B]">by @{m.ownerUsername}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'mimeType',
      label: 'MIME / Provider',
      render: (m) => (
        <span className="font-mono text-xs">
          {m.mimeType} ({m.storageProvider})
        </span>
      ),
    },
    {
      key: 'sizeBytes',
      label: 'Size',
      align: 'right',
      sortable: true,
      sortValue: (m) => m.sizeBytes,
      render: (m) => (
        <span className="font-mono-tabular text-xs">{(m.sizeBytes / 1024).toFixed(1)} KB</span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Uploaded',
      sortable: true,
      sortValue: (m) => m.createdAt,
      render: (m) => <span className="text-xs text-[#65676B]">{formatRelativeTime(m.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Delete',
      align: 'right',
      render: (m) =>
        hasPerm('content.delete') ? (
          <button
            type="button"
            onClick={() => {
              if (confirm(`Delete uploaded media #${m.id}?`)) {
                deleteMediaMutation.mutate(m.id);
              }
            }}
            className="rounded-lg p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null,
    },
  ];

  const reportColumns: TableColumn<AdminReportRow>[] = [
    {
      key: 'target',
      label: 'Reported Target',
      render: (r) => (
        <div>
          <p className="font-semibold text-[#050505] dark:text-[#E4E6EB]">
            {r.targetType.toUpperCase()} #{r.targetId}
          </p>
          <p className="text-xs text-[#65676B]">{r.reason}</p>
          {r.details && <p className="mt-0.5 text-xs text-[#65676B]">{r.details}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${
            r.status === 'open'
              ? 'bg-red-100 text-[#E41E3F]'
              : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C]'
          }`}
        >
          {r.status}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Submitted',
      sortable: true,
      sortValue: (r) => r.createdAt,
      render: (r) => <span className="text-xs text-[#65676B]">{formatRelativeTime(r.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) =>
        r.status === 'open' ? (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => resolveReportMutation.mutate({ id: r.id, status: 'resolved' })}
              className="rounded-lg bg-[#0866FF] px-3 py-1 text-xs font-semibold text-white"
            >
              Resolve
            </button>
            <button
              type="button"
              onClick={() => resolveReportMutation.mutate({ id: r.id, status: 'dismissed' })}
              className="rounded-lg bg-[#E4E6EB] px-3 py-1 text-xs font-semibold text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              Dismiss
            </button>
          </div>
        ) : (
          <span className="text-xs text-[#65676B]">Closed</span>
        ),
    },
  ];

  const activeNavMeta = navItems.find((n) => n.id === section);

  return (
    <div className="flex min-h-screen bg-[#F0F2F5] text-[#050505] dark:bg-[#18191A] dark:text-[#E4E6EB]">
      {/* Mobile Sidebar Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Dedicated Admin Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#E4E6EB] bg-white transition-transform lg:static lg:translate-x-0 dark:border-[#3E4042] dark:bg-[#242526] ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#E4E6EB] px-4 dark:border-[#3E4042]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0866FF] text-white">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold leading-tight">Jabutefy Admin</p>
              <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8]">
                {isMainAdmin ? 'Main Admin' : user?.roleLabel || user?.role}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            className="rounded-lg p-1 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileSidebarOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                  active
                    ? 'bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20 dark:text-[#66A3FF]'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C] dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#E4E6EB] p-3 dark:border-[#3E4042]">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#CED0D4] bg-[#F7F8FA] py-2 text-sm font-semibold text-[#050505] hover:bg-[#E4E6EB] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to App
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#E4E6EB] bg-white/95 px-4 backdrop-blur-sm sm:px-6 dark:border-[#3E4042] dark:bg-[#242526]/95">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-lg p-2 hover:bg-[#F0F2F5] lg:hidden dark:hover:bg-[#3A3B3C]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-lg font-bold">{activeNavMeta?.label || 'Admin Console'}</h1>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                wsConnected
                  ? 'bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              <Radio className={`h-3.5 w-3.5 ${wsConnected ? 'animate-pulse' : ''}`} />
              <span>{wsConnected ? 'Real-Time Live' : 'Reconnecting'}</span>
            </div>
            <button
              type="button"
              onClick={toggleDarkMode}
              className="rounded-lg border border-[#CED0D4] p-2 hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:hover:bg-[#3A3B3C]"
              aria-label="Toggle dark mode"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  { label: 'Total Users', value: stats.totalUsers ?? 0 },
                  { label: 'Online Now', value: stats.onlineUsersCount ?? 0 },
                  { label: 'Posts / Videos / Reels', value: stats.totalPosts ?? 0 },
                  { label: 'Pending Auto-Filter', value: stats.pendingModeration ?? 0 },
                  { label: 'Open Reports', value: stats.openReports ?? 0 },
                  { label: 'Active Filter Rules', value: stats.activeFilterRules ?? 0 },
                  { label: 'Comments', value: stats.totalComments ?? 0 },
                  { label: 'Media Assets', value: stats.mediaAssetsCount ?? 0 },
                  { label: 'Admin Team', value: stats.adminTeamCount ?? 0 },
                  { label: 'Suspended Users', value: stats.suspendedUsers ?? 0 },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]"
                  >
                    <p className="text-xs font-medium text-[#65676B] dark:text-[#B0B3B8]">
                      {kpi.label}
                    </p>
                    <p className="mt-1 text-2xl font-bold font-mono-tabular">
                      {formatCompactCount(kpi.value)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wide text-[#65676B]">
                    Real-Time Event Stream
                  </h2>
                  <span className="text-xs text-[#65676B]">Auto-updates via WebSocket</span>
                </div>
                {adminEvents.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[#65676B]">
                    Listening for live activity (new posts, reels, comments, auto-filter triggers, reports)...
                  </p>
                ) : (
                  <div className="divide-y divide-[#E4E6EB] dark:divide-[#3E4042]">
                    {adminEvents.map((ev) => (
                      <div key={ev.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              ev.severity === 'danger'
                                ? 'bg-[#E41E3F]'
                                : ev.severity === 'warning'
                                  ? 'bg-amber-500'
                                  : 'bg-[#0866FF]'
                            }`}
                          />
                          <span className="font-mono text-xs font-semibold text-[#65676B]">
                            {ev.event}
                          </span>
                          <span>{ev.summary}</span>
                        </div>
                        <span className="text-xs text-[#65676B]">
                          {new Date(ev.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'content' && (
            <AdminDataTable
              rows={postsQuery.data?.posts || []}
              columns={postColumns}
              isLoading={postsQuery.isLoading}
              searchValue={contentSearch}
              onSearchChange={(q) => {
                setContentSearch(q);
                setContentPage(1);
              }}
              searchPlaceholder="Search posts, videos, reels..."
              selectable={hasPerm('content.delete')}
              selectedIds={selectedPostIds}
              onSelectionChange={setSelectedPostIds}
              onRowClick={(row) => setInspectPost(row)}
              page={contentPage}
              onPageChange={setContentPage}
              hasMore={(postsQuery.data?.posts.length || 0) >= 50}
              filters={
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'post', 'video', 'reel'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setContentTypeFilter(t);
                        setContentPage(1);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold uppercase ${
                        contentTypeFilter === t
                          ? 'bg-[#0866FF] text-white'
                          : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C]'
                      }`}
                    >
                      {t === 'all' ? 'All Content' : `${t}s`}
                    </button>
                  ))}
                  <select
                    value={contentModFilter}
                    onChange={(e) => setContentModFilter(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="all">All Moderation</option>
                    <option value="approved">Approved</option>
                    <option value="flagged">Flagged</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>
              }
              bulkActions={
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Delete ${selectedPostIds.length} selected items?`)) {
                      bulkDeletePostsMutation.mutate(selectedPostIds.map(Number));
                    }
                  }}
                  className="rounded-md bg-[#E41E3F] px-2.5 py-1 text-xs font-bold text-white"
                >
                  Delete Selected
                </button>
              }
            />
          )}

          {section === 'comments' && (
            <AdminDataTable
              rows={commentsQuery.data?.comments || []}
              columns={commentColumns}
              isLoading={commentsQuery.isLoading}
              searchValue={commentSearch}
              onSearchChange={(q) => {
                setCommentSearch(q);
                setCommentPage(1);
              }}
              searchPlaceholder="Search comments..."
              selectable={hasPerm('comments.delete')}
              selectedIds={selectedCommentIds}
              onSelectionChange={setSelectedCommentIds}
              page={commentPage}
              onPageChange={setCommentPage}
              hasMore={(commentsQuery.data?.comments.length || 0) >= 50}
              filters={
                <select
                  value={commentModFilter}
                  onChange={(e) => setCommentModFilter(e.target.value)}
                  className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                >
                  <option value="all">All Statuses</option>
                  <option value="approved">Approved</option>
                  <option value="flagged">Flagged</option>
                  <option value="hidden">Hidden</option>
                </select>
              }
              bulkActions={
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Delete ${selectedCommentIds.length} selected comments?`)) {
                      bulkDeleteCommentsMutation.mutate(selectedCommentIds.map(Number));
                    }
                  }}
                  className="rounded-md bg-[#E41E3F] px-2.5 py-1 text-xs font-bold text-white"
                >
                  Delete Selected
                </button>
              }
            />
          )}

          {section === 'media' && (
            <AdminDataTable
              rows={filteredMedia}
              columns={mediaColumns}
              isLoading={mediaQuery.isLoading}
              searchValue={mediaSearch}
              onSearchChange={setMediaSearch}
              searchPlaceholder="Search media by owner or MIME..."
              filters={
                <select
                  value={mediaKind}
                  onChange={(e) => setMediaKind(e.target.value)}
                  className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                >
                  <option value="all">All Uploads</option>
                  <option value="image">Images</option>
                  <option value="video">Videos</option>
                  <option value="file">Files</option>
                </select>
              }
            />
          )}

          {section === 'filters' && (
            <AdminAutoFilterPanel
              canManageFilters={hasPerm('filters.manage')}
              canManageQueue={hasPerm('moderation.manage')}
            />
          )}

          {section === 'users' && (
            <AdminDataTable
              rows={usersQuery.data?.users || []}
              columns={userColumns}
              isLoading={usersQuery.isLoading}
              searchValue={userSearch}
              onSearchChange={(q) => {
                setUserSearch(q);
                setUserPage(1);
              }}
              searchPlaceholder="Search name, username, email..."
              selectable={hasPerm('users.manage') || hasPerm('users.delete')}
              selectedIds={selectedUserIds}
              onSelectionChange={setSelectedUserIds}
              page={userPage}
              onPageChange={setUserPage}
              hasMore={(usersQuery.data?.users.length || 0) >= 50}
              filters={
                <div className="flex flex-wrap gap-2">
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="all">All Roles</option>
                    <option value="user">User</option>
                    <option value="moderator">Moderator</option>
                    <option value="admin">Admin</option>
                    <option value="super_admin">Main Admin</option>
                  </select>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="deleted">Deleted</option>
                  </select>
                  <select
                    value={userVerifiedFilter}
                    onChange={(e) => {
                      setUserVerifiedFilter(e.target.value as 'all' | 'verified' | 'unverified');
                      setUserPage(1);
                    }}
                    className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="all">All Badges</option>
                    <option value="verified">Blue Badge Only</option>
                    <option value="unverified">Unverified</option>
                  </select>
                </div>
              }
              bulkActions={
                <div className="flex gap-1.5">
                  {hasPerm('users.manage') && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          bulkUsersMutation.mutate({
                            ids: selectedUserIds.map(Number),
                            action: 'suspend',
                          })
                        }
                        className="rounded-md bg-amber-600 px-2.5 py-1 text-xs font-bold text-white"
                      >
                        Suspend
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          bulkUsersMutation.mutate({
                            ids: selectedUserIds.map(Number),
                            action: 'activate',
                          })
                        }
                        className="rounded-md bg-[#31A24C] px-2.5 py-1 text-xs font-bold text-white"
                      >
                        Activate
                      </button>
                    </>
                  )}
                  {hasPerm('users.delete') && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Delete ${selectedUserIds.length} selected users?`)) {
                          bulkUsersMutation.mutate({
                            ids: selectedUserIds.map(Number),
                            action: 'delete',
                          });
                        }
                      }}
                      className="rounded-md bg-[#E41E3F] px-2.5 py-1 text-xs font-bold text-white"
                    >
                      Delete
                    </button>
                  )}
                </div>
              }
            />
          )}

          {section === 'reports' && (
            <AdminDataTable
              rows={reportsQuery.data?.reports || []}
              columns={reportColumns}
              isLoading={reportsQuery.isLoading}
              emptyMessage="No user reports queued."
            />
          )}

          {section === 'team' && hasPerm('team.manage') && <AdminTeamManager />}

          {section === 'communities' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="space-y-2">
                <h3 className="text-sm font-bold uppercase text-[#65676B]">Groups</h3>
                <AdminDataTable
                  rows={groupsQuery.data?.groups || []}
                  columns={[
                    { key: 'name', label: 'Name', render: (g) => <span className="font-semibold">{g.name}</span> },
                    { key: 'privacy', label: 'Privacy', render: (g) => <span className="text-xs">{g.privacy}</span> },
                    {
                      key: 'del',
                      label: '',
                      align: 'right',
                      render: (g) => (
                        <button
                          type="button"
                          onClick={() => deleteGroupMutation.mutate(g.id)}
                          className="text-xs font-semibold text-[#E41E3F]"
                        >
                          Delete
                        </button>
                      ),
                    },
                  ]}
                />
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-bold uppercase text-[#65676B]">Pages</h3>
                <AdminDataTable
                  rows={pagesQuery.data?.pages || []}
                  columns={[
                    { key: 'name', label: 'Name', render: (p) => <span className="font-semibold">{p.name}</span> },
                    { key: 'cat', label: 'Category', render: (p) => <span className="text-xs">{p.category}</span> },
                    {
                      key: 'del',
                      label: '',
                      align: 'right',
                      render: (p) => (
                        <button
                          type="button"
                          onClick={() => deletePageMutation.mutate(p.id)}
                          className="text-xs font-semibold text-[#E41E3F]"
                        >
                          Delete
                        </button>
                      ),
                    },
                  ]}
                />
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-bold uppercase text-[#65676B]">Marketplace</h3>
                <AdminDataTable
                  rows={listingsQuery.data?.listings || []}
                  columns={[
                    { key: 'title', label: 'Title', render: (l) => <span className="font-semibold">{l.title}</span> },
                    { key: 'price', label: 'Price', render: (l) => <span className="text-xs">{l.price}</span> },
                    {
                      key: 'del',
                      label: '',
                      align: 'right',
                      render: (l) => (
                        <button
                          type="button"
                          onClick={() => deleteListingMutation.mutate(l.id)}
                          className="text-xs font-semibold text-[#E41E3F]"
                        >
                          Delete
                        </button>
                      ),
                    },
                  ]}
                />
              </div>
            </div>
          )}

          {section === 'settings' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
                <h3 className="text-sm font-bold uppercase text-[#65676B]">
                  Profile Labels &amp; Site Settings
                </h3>

                {settingsSavedBanner && (
                  <div className="rounded-lg border border-green-500/30 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 dark:bg-green-950/30 dark:text-green-300">
                    {settingsSavedBanner}
                  </div>
                )}

                <div className="space-y-1.5 rounded-xl border border-[#E4E6EB] bg-[#F8FAFC] p-3 dark:border-[#3E4042] dark:bg-[#1C1D1E]">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                      Main Admin Profile Label
                    </label>
                    <span className="inline-flex items-center rounded-md border border-[#0866FF]/25 bg-[#EBF5FF] px-2 py-0.5 text-[11px] font-bold tracking-wide text-[#0866FF] dark:border-[#1D9BF0]/30 dark:bg-[#1D9BF0]/15 dark:text-[#60A5FA]">
                      {mainAdminLabel.trim() || 'Founder'}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#65676B] dark:text-[#B0B3B8]">
                    Shown directly next to the Main Admin&apos;s name on their profile page.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      maxLength={32}
                      value={mainAdminLabel}
                      onChange={(e) => setMainAdminLabel(e.target.value)}
                      placeholder="e.g. Founder, CEO, Creator"
                      className="flex-1 rounded-lg border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                    />
                    <button
                      type="button"
                      disabled={saveSettingMutation.isPending}
                      onClick={() =>
                        saveSettingMutation.mutate({
                          main_admin_label: mainAdminLabel.trim() || 'Founder',
                        })
                      }
                      className="rounded-lg bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB]">
                    Site Notice
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={siteNotice}
                      onChange={(e) => setSiteNotice(e.target.value)}
                      placeholder="Update site notice..."
                      className="flex-1 rounded-lg border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                    />
                    <button
                      type="button"
                      disabled={saveSettingMutation.isPending}
                      onClick={() => saveSettingMutation.mutate({ site_notice: siteNotice })}
                      className="rounded-lg bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[#E4E6EB] rounded-lg border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
                  {Object.entries(settingsQuery.data?.settings || {}).map(([k, v]) => (
                    <div key={k} className="flex justify-between p-2.5 text-xs">
                      <span className="font-mono font-semibold">{k}</span>
                      <span>{v}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
                <h3 className="text-sm font-bold uppercase text-[#65676B]">Sponsored Items</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Title"
                    value={spTitle}
                    onChange={(e) => setSpTitle(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                  <input
                    type="text"
                    placeholder="Subtitle"
                    value={spSub}
                    onChange={(e) => setSpSub(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                  <input
                    type="url"
                    placeholder="Target URL"
                    value={spUrl}
                    onChange={(e) => setSpUrl(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                  <input
                    type="url"
                    placeholder="Image URL"
                    value={spImg}
                    onChange={(e) => setSpImg(e.target.value)}
                    className="rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                  <button
                    type="button"
                    disabled={!spTitle.trim() || createSponsoredMutation.isPending}
                    onClick={() => createSponsoredMutation.mutate()}
                    className="sm:col-span-2 rounded-lg bg-[#0866FF] py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Add Sponsored Item
                  </button>
                </div>
                <div className="divide-y divide-[#E4E6EB] rounded-lg border border-[#E4E6EB] dark:divide-[#3E4042] dark:border-[#3E4042]">
                  {(sponsoredQuery.data?.items || []).map((sp) => (
                    <div key={sp.id} className="flex items-center justify-between p-2.5 text-sm">
                      <span>
                        <strong>{sp.title}</strong> — {sp.subtitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteSponsoredMutation.mutate(sp.id)}
                        className="text-xs font-semibold text-[#E41E3F]"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'audit' && (
            <AdminDataTable
              rows={auditQuery.data?.logs || []}
              columns={[
                { key: 'id', label: 'ID', render: (l) => <span className="font-mono text-xs">#{l.id}</span> },
                { key: 'actor', label: 'Actor', render: (l) => <span className="font-semibold">@{l.actorUsername}</span> },
                { key: 'action', label: 'Action', render: (l) => <span className="font-mono text-xs">{l.action}</span> },
                {
                  key: 'target',
                  label: 'Target',
                  render: (l) => (
                    <span className="text-xs text-[#65676B]">
                      {l.targetType} {l.targetId ? `#${l.targetId}` : ''}
                    </span>
                  ),
                },
                {
                  key: 'time',
                  label: 'Time',
                  sortable: true,
                  sortValue: (l) => l.createdAt,
                  render: (l) => <span className="text-xs text-[#65676B]">{formatRelativeTime(l.createdAt)}</span>,
                },
              ]}
              isLoading={auditQuery.isLoading}
            />
          )}
        </main>
      </div>

      {/* Content Inspection Slide-Over Drawer */}
      {inspectPost && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setInspectPost(null)}>
          <div
            className="flex h-full w-full max-w-md flex-col bg-white p-5 shadow-2xl dark:bg-[#242526]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4E6EB] pb-3 dark:border-[#3E4042]">
              <div>
                <p className="text-xs font-bold uppercase text-[#0866FF]">{inspectPost.contentKind}</p>
                <h3 className="text-base font-bold">Inspect Content #{inspectPost.id}</h3>
              </div>
              <button type="button" onClick={() => setInspectPost(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto py-4">
              <div className="text-xs text-[#65676B]">
                Author: <strong>{inspectPost.authorName}</strong> (@{inspectPost.authorUsername}) ·{' '}
                {formatRelativeTime(inspectPost.createdAt)}
              </div>
              {inspectPost.content && (
                <p className="whitespace-pre-wrap rounded-xl bg-[#F0F2F5] p-3 text-sm dark:bg-[#3A3B3C]">
                  {inspectPost.content}
                </p>
              )}
              {inspectPost.media.map((m) => (
                <div key={m.id} className="overflow-hidden rounded-xl border border-[#E4E6EB] dark:border-[#3E4042]">
                  {m.mediaType === 'video' ? (
                    <video src={m.url} controls className="max-h-72 w-full bg-black" />
                  ) : (
                    <img src={m.url} alt="" className="max-h-72 w-full object-contain bg-black/5" />
                  )}
                </div>
              ))}
              {inspectPost.moderationReason && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  <strong>Moderation Reason:</strong> {inspectPost.moderationReason}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 border-t border-[#E4E6EB] pt-3 dark:border-[#3E4042]">
              {hasPerm('moderation.manage') && (
                <>
                  <button
                    type="button"
                    onClick={() => modPostMutation.mutate({ id: inspectPost.id, moderationStatus: 'approved' })}
                    className="flex-1 rounded-lg bg-[#31A24C] py-2 text-xs font-bold text-white"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => modPostMutation.mutate({ id: inspectPost.id, moderationStatus: 'hidden' })}
                    className="flex-1 rounded-lg bg-amber-600 py-2 text-xs font-bold text-white"
                  >
                    Hide
                  </button>
                </>
              )}
              {hasPerm('content.delete') && (
                <button
                  type="button"
                  onClick={() => deletePostMutation.mutate(inspectPost.id)}
                  className="flex-1 rounded-lg bg-[#E41E3F] py-2 text-xs font-bold text-white"
                >
                  Delete Permanently
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDashboardView;
