import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Briefcase,
  Camera,
  Check,
  ChevronDown,
  Globe,
  GraduationCap,
  Home as HomeIcon,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Share2,
  ShieldBan,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { buildShareProfileUrl } from '../lib/appRoutes';
import { shareContentNativeOrWeb } from '../lib/nativeShare';
import { PERSON_NAME_RULE_MESSAGE, validatePersonName } from '../lib/nameValidation';
import { useAppStore, type SelfUser } from '../store/useAppStore';
import {
  patchAuthorFollowInCaches,
  patchUserCountsInCaches,
  type FollowStatusValue,
  type UserFollowCountsPatch,
} from '../lib/realtimeCache';
import { Avatar, Card, Modal, VerifiedBadge, formatCompactCount } from './ui/Primitives';
import { PostCard, type PostItem } from './PostCard';
import { PostComposer } from './PostComposer';

const DEFAULT_COVER = '/src/assets/images/cover_landscape_horizon_1796236544688.jpg';

interface ProfileResponse {
  profile: {
    id: number;
    username: string;
    firstName: string;
    lastName: string;
    fullName: string;
    avatarUrl: string;
    coverUrl: string;
    bio: string;
    role?: string;
    isVerified?: boolean;
    adminProfileLabel?: string;
    location: string;
    workplace: string;
    education: string;
    website: string;
    joinedAt: string;
    friendsCount: number;
    followerCount: number;
    followingCount: number;
    mutualCount: number;
    friendshipStatus: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';
    canViewFriends: boolean;
    canSendFriendRequest: boolean;
  };
  friends: Array<{
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    isVerified?: boolean;
    isOnline: boolean;
  }>;
  followers?: Array<{
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    isVerified?: boolean;
    isOnline: boolean;
  }>;
}

export function ProfileView({ username }: { username: string }) {
  const me = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'all' | 'reels' | 'photos' | 'followers' | 'about'>('all');
  const [editOpen, setEditOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<{
    kind: 'avatar' | 'cover';
    url: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    if (!mediaPreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMediaPreview(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mediaPreview]);

  const profileQuery = useQuery({
    queryKey: ['profile', username],
    queryFn: () => apiFetch<ProfileResponse>(`/api/users/${encodeURIComponent(username)}`),
  });

  const profile = profileQuery.data?.profile;
  const friends = profileQuery.data?.friends || [];
  const followersList = profileQuery.data?.followers || friends;
  const displayFollowerCount = profile?.followerCount ?? followersList.length;
  const displayFollowingCount = profile?.followingCount ?? 0;

  const postsQuery = useQuery({
    queryKey: ['user-posts', profile?.id],
    queryFn: () => apiFetch<{ posts: PostItem[] }>(`/api/posts/user/${profile!.id}`),
    enabled: Boolean(profile?.id),
  });

  const [editFirst, setEditFirst] = useState('');
  const [editLast, setEditLast] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'current' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameHint, setUsernameHint] = useState('');
  const [editFormError, setEditFormError] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editWork, setEditWork] = useState('');
  const [editEdu, setEditEdu] = useState('');
  const [editWeb, setEditWeb] = useState('');

  const publicSettingsQuery = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => apiFetch<{ mainAdminLabel: string }>('/api/settings/public'),
    enabled: profile?.role === 'super_admin',
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!editOpen || !profile) return;
    const cleaned = editUsername.trim().toLowerCase().replace(/^@+/, '');
    if (cleaned === profile.username) {
      setUsernameStatus('current');
      setUsernameHint('');
      return;
    }
    if (!/^[a-z0-9_]{3,30}$/.test(cleaned)) {
      setUsernameStatus('invalid');
      setUsernameHint('Use 3–30 lowercase letters, numbers, or underscores');
      return;
    }
    setUsernameHint('');
    setUsernameStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{ available: boolean; isCurrent?: boolean; reason?: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(cleaned)}`
        );
        if (res.isCurrent) {
          setUsernameStatus('current');
          setUsernameHint('');
        } else if (res.available) {
          setUsernameStatus('available');
          setUsernameHint('');
        } else {
          setUsernameStatus('taken');
          setUsernameHint(res.reason || 'That username is already taken');
        }
      } catch {
        setUsernameStatus('idle');
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [editOpen, editUsername, profile]);

  const openEditModal = () => {
    if (!profile) return;
    setEditFirst(profile.firstName);
    setEditLast(profile.lastName);
    setEditUsername(profile.username);
    setUsernameStatus('current');
    setUsernameHint('');
    setEditFormError('');
    setEditBio(profile.bio);
    setEditLocation(profile.location);
    setEditWork(profile.workplace);
    setEditEdu(profile.education);
    setEditWeb(profile.website);
    setEditOpen(true);
  };

  const updateProfileMutation = useMutation({
    mutationFn: (payload: Record<string, string>) =>
      apiFetch<{ user: SelfUser }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      setUser(data.user);
      setEditFormError('');
      setEditOpen(false);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['user-posts'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      if (data.user.username && data.user.username !== username) {
        navigate('profile', { username: data.user.username });
      }
    },
    onError: (err: unknown) => {
      setEditFormError((err as Error)?.message || 'Failed to save profile changes');
    },
  });

  const syncFollowCaches = (
    targetId: number,
    nextStatus: FollowStatusValue,
    counts?: UserFollowCountsPatch[]
  ) => {
    patchAuthorFollowInCaches(queryClient, targetId, nextStatus);
    if (counts && counts.length > 0) {
      patchUserCountsInCaches(queryClient, counts, me?.id);
    }
    queryClient.invalidateQueries({ queryKey: ['profile', username] });
    queryClient.invalidateQueries({ queryKey: ['profile-follow-status', username] });
    queryClient.invalidateQueries({ queryKey: ['friends'] });
    queryClient.invalidateQueries({ queryKey: ['creator-suggestions'] });
    queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
    queryClient.invalidateQueries({ queryKey: ['creator-insights'] });
  };

  const friendReqMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ status?: string; counts?: UserFollowCountsPatch[] }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: profile!.id }),
      }),
    onMutate: async () => {
      if (!profile) return {};
      const targetId = profile.id;
      const prevStatus = profile.friendshipStatus;
      const prevCount = profile.followerCount;
      patchAuthorFollowInCaches(queryClient, targetId, 'outgoing');
      queryClient.setQueryData<ProfileResponse>(['profile', username], (old) =>
        old
          ? {
              ...old,
              profile: {
                ...old.profile,
                friendshipStatus: 'outgoing',
                followerCount: old.profile.followerCount + 1,
              },
            }
          : old
      );
      return { targetId, prevStatus, prevCount };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.targetId) {
        patchAuthorFollowInCaches(queryClient, ctx.targetId, (ctx.prevStatus as FollowStatusValue) || 'none');
        queryClient.setQueryData<ProfileResponse>(['profile', username], (old) =>
          old
            ? {
                ...old,
                profile: {
                  ...old.profile,
                  friendshipStatus: (ctx.prevStatus as FollowStatusValue) || 'none',
                  followerCount: ctx.prevCount ?? old.profile.followerCount,
                },
              }
            : old
        );
      }
    },
    onSuccess: (res, _vars, ctx) => {
      const targetId = ctx?.targetId || profile?.id;
      if (!targetId) return;
      const nextStatus: FollowStatusValue =
        res.status === 'accepted' ? 'friends' : res.status === 'pending' ? 'outgoing' : 'outgoing';
      syncFollowCaches(targetId, nextStatus, res.counts);
    },
  });

  const respondReqMutation = useMutation({
    mutationFn: (action: 'accept' | 'reject') =>
      apiFetch<{ status?: string; counts?: UserFollowCountsPatch[] }>('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requesterId: profile!.id, action }),
      }),
    onSuccess: (res, action) => {
      if (!profile) return;
      const nextStatus: FollowStatusValue = action === 'accept' ? 'friends' : 'none';
      syncFollowCaches(profile.id, nextStatus, res.counts);
    },
  });

  const unfriendMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ status?: string; counts?: UserFollowCountsPatch[] }>(`/api/friends/${profile!.id}`, {
        method: 'DELETE',
      }),
    onMutate: async () => {
      if (!profile) return {};
      const targetId = profile.id;
      const prevStatus = profile.friendshipStatus;
      const prevCount = profile.followerCount;
      const optimisticStatus: FollowStatusValue = prevStatus === 'friends' ? 'incoming' : 'none';
      patchAuthorFollowInCaches(queryClient, targetId, optimisticStatus);
      queryClient.setQueryData<ProfileResponse>(['profile', username], (old) =>
        old
          ? {
              ...old,
              profile: {
                ...old.profile,
                friendshipStatus: optimisticStatus,
                followerCount: Math.max(0, old.profile.followerCount - 1),
              },
            }
          : old
      );
      return { targetId, prevStatus, prevCount };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.targetId) {
        patchAuthorFollowInCaches(queryClient, ctx.targetId, (ctx.prevStatus as FollowStatusValue) || 'none');
        queryClient.setQueryData<ProfileResponse>(['profile', username], (old) =>
          old
            ? {
                ...old,
                profile: {
                  ...old.profile,
                  friendshipStatus: (ctx.prevStatus as FollowStatusValue) || 'none',
                  followerCount: ctx.prevCount ?? old.profile.followerCount,
                },
              }
            : old
        );
      }
    },
    onSuccess: (res, _vars, ctx) => {
      const targetId = ctx?.targetId || profile?.id;
      if (!targetId) return;
      const nextStatus: FollowStatusValue =
        res.status === 'incoming' ? 'incoming' : 'none';
      syncFollowCaches(targetId, nextStatus, res.counts);
    },
  });

  const blockMutation = useMutation({
    mutationFn: () => apiFetch(`/api/blocks/${profile!.id}`, { method: 'POST' }),
    onSuccess: () => {
      navigate('home');
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const messageMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [profile!.id] }),
      }),
    onSuccess: (d) => navigate('messages', { conversationId: d.conversationId }),
  });

  const uploadPhoto = async (field: 'avatarUrl' | 'coverUrl', file: File) => {
    const uploaded = await uploadMediaWithProgress(file, undefined, undefined, {
      purpose: field === 'coverUrl' ? 'cover' : 'avatar',
    });
    updateProfileMutation.mutate({ [field]: uploaded.url });
  };

  if (profileQuery.isLoading) {
    return (
      <Card flushMobile className="p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
        Loading profile...
      </Card>
    );
  }

  if (!profile) {
    return (
      <Card flushMobile className="p-8 text-center">
        <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
          Profile unavailable
        </h2>
        <p className="mt-1 text-sm text-[#65676B] dark:text-[#B0B3B8]">
          This account may not exist or privacy settings restrict access.
        </p>
      </Card>
    );
  }

  const posts = postsQuery.data?.posts || [];
  const photos = posts.flatMap((p) => p.media.filter((m) => m.mediaType === 'image'));
  const videos = posts.flatMap((p) => p.media.filter((m) => m.mediaType === 'video'));
  const isOwner = me?.id === profile.id;
  const isAdmin = me?.role === 'admin' || me?.role === 'moderator';

  const inlineDetails = [
    profile.location ? { icon: MapPin, text: profile.location } : null,
    profile.workplace ? { icon: Briefcase, text: profile.workplace } : null,
    profile.education ? { icon: GraduationCap, text: profile.education } : null,
    profile.website ? { icon: Globe, text: profile.website.replace(/^https?:\/\//i, ''), href: profile.website } : null,
  ].filter(Boolean) as Array<{
    icon: React.ComponentType<{ className?: string }>;
    text: string;
    href?: string;
  }>;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Jabutefy Signature Centered Aurora Bento Profile Card */}
      <div className="relative overflow-hidden bg-[var(--fb-surface)] text-[var(--fb-ink)] fb-card-shadow sm:rounded-3xl">
        {/* Atmospheric Full-Bleed Cover with Soft Bottom Fade into Canvas */}
        <div className="relative h-44 w-full overflow-hidden bg-[#0D0D14] sm:h-56">
          <button
            type="button"
            onClick={() =>
              setMediaPreview({
                kind: 'cover',
                url: profile.coverUrl || DEFAULT_COVER,
                title: `${profile.fullName}'s cover banner`,
              })
            }
            aria-label="View cover banner"
            className="group block h-full w-full cursor-pointer focus-visible:outline-none"
          >
            <img
              src={profile.coverUrl || DEFAULT_COVER}
              alt={`${profile.fullName} cover`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover opacity-85 transition-transform duration-500 group-hover:scale-[1.03]"
            />
          </button>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-[var(--fb-surface)]" />

          {/* Floating Glassmorphic Top-Right Controls */}
          <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
            {isOwner && (
              <label
                title="Change cover"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
              >
                <Camera className="h-3.5 w-3.5" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadPhoto('coverUrl', f);
                  }}
                  className="hidden"
                />
              </label>
            )}
            <button
              type="button"
              onClick={() =>
                void shareContentNativeOrWeb({
                  title: `${profile.fullName} (@${profile.username}) on jabutefy`,
                  url: buildShareProfileUrl(profile.username),
                })
              }
              aria-label="Share profile"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => navigate(isOwner ? 'settings' : 'menu')}
              aria-label="More options"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Centered Squircle Portrait Avatar + Identity */}
        <div className="relative px-4 pb-5 sm:px-6">
          <div className="-mt-14 flex flex-col items-center text-center sm:-mt-16">
            <div className="relative">
              <div className="rounded-[26px] bg-gradient-to-br from-[#8B5CF6] via-[#6366F1] to-[#3B82F6] p-[2.5px] shadow-[0_10px_28px_rgba(139,92,246,0.3)] sm:rounded-[30px]">
                <button
                  type="button"
                  onClick={() =>
                    setMediaPreview({
                      kind: 'avatar',
                      url: profile.avatarUrl,
                      title: `${profile.fullName}'s profile photo`,
                    })
                  }
                  aria-label="View profile picture"
                  className="block h-[96px] w-[96px] overflow-hidden rounded-[23px] bg-[var(--fb-surface)] ring-2 ring-[var(--fb-surface)] transition-transform active:scale-95 sm:h-[112px] sm:w-[112px] sm:rounded-[27px]"
                >
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.fullName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#8B5CF6] to-[#3B82F6] text-3xl font-bold text-white">
                      {(profile.fullName || 'J').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </button>
              </div>
              {isOwner && (
                <label
                  title="Update profile picture"
                  className="absolute -bottom-1 -right-1 z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border-2 border-[var(--fb-surface)] bg-[#8B5CF6] text-white shadow-md transition-transform hover:scale-105"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadPhoto('avatarUrl', f);
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Name + Badges */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              <h1 className="text-[1.35rem] font-extrabold tracking-[-0.025em] text-[var(--fb-ink)] sm:text-[1.6rem]">
                {profile.fullName}
              </h1>
              {profile.isVerified && <VerifiedBadge size="md" />}
              {profile.role === 'super_admin' && (
                <span className="inline-flex shrink-0 items-center rounded-full border border-[#8B5CF6]/30 bg-[#8B5CF6]/12 px-2 py-0.5 text-[0.68rem] font-bold uppercase tracking-wider text-[#A78BFA]">
                  {(
                    publicSettingsQuery.data?.mainAdminLabel ||
                    profile.adminProfileLabel ||
                    'Founder'
                  ).trim() || 'Founder'}
                </span>
              )}
            </div>

            <p className="font-display-script mt-0.5 text-[0.9rem] text-[var(--fb-ink-muted)]">
              @{profile.username}
            </p>

            {/* Centered Bio */}
            {profile.bio && (
              <p className="mt-2.5 max-w-md whitespace-pre-wrap text-[0.875rem] leading-relaxed text-[var(--fb-ink)]/90">
                {profile.bio}
              </p>
            )}

            {/* Compact Metadata Pills */}
            {inlineDetails.length > 0 && (
              <div className="mt-3 flex max-w-lg flex-wrap items-center justify-center gap-1.5">
                {inlineDetails.map((item, idx) => {
                  const Icon = item.icon;
                  const chip = (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--fb-border)]/70 bg-black/[0.025] px-2.5 py-1 text-[0.73rem] font-medium text-[var(--fb-ink-muted)] dark:border-white/[0.08] dark:bg-white/[0.04]">
                      <Icon className="h-3 w-3 shrink-0" />
                      <span className="max-w-[160px] truncate">{item.text}</span>
                    </span>
                  );
                  return item.href ? (
                    <a
                      key={`${item.text}-${idx}`}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="transition-opacity hover:opacity-80"
                    >
                      {chip}
                    </a>
                  ) : (
                    <React.Fragment key={`${item.text}-${idx}`}>{chip}</React.Fragment>
                  );
                })}
              </div>
            )}

            {/* Sleek 3-Column Bento Stats Strip */}
            <div className="mt-4 grid w-full max-w-sm grid-cols-3 divide-x divide-[var(--fb-border)]/60 rounded-2xl border border-[var(--fb-border)]/70 bg-black/[0.02] py-2.5 dark:divide-white/[0.07] dark:border-white/[0.08] dark:bg-white/[0.03]">
              <button
                type="button"
                onClick={() => setTab('all')}
                className="flex flex-col items-center px-2 transition-opacity hover:opacity-80"
              >
                <span className="text-[1.05rem] font-extrabold leading-tight font-mono-tabular text-[var(--fb-ink)]">
                  {formatCompactCount(posts.length)}
                </span>
                <span className="mt-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-[var(--fb-ink-muted)]">
                  Posts
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab('followers')}
                className="flex flex-col items-center px-2 transition-opacity hover:opacity-80"
              >
                <span className="text-[1.05rem] font-extrabold leading-tight font-mono-tabular text-[var(--fb-ink)]">
                  {formatCompactCount(displayFollowerCount)}
                </span>
                <span className="mt-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-[var(--fb-ink-muted)]">
                  Followers
                </span>
              </button>
              <div className="flex flex-col items-center px-2">
                <span className="text-[1.05rem] font-extrabold leading-tight font-mono-tabular text-[var(--fb-ink)]">
                  {formatCompactCount(displayFollowingCount)}
                </span>
                <span className="mt-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-[var(--fb-ink-muted)]">
                  Following
                </span>
              </div>
            </div>

            {/* Primary Pill Actions */}
            <div className="mt-4 flex w-full max-w-sm items-center justify-center gap-2">
              {isOwner ? (
                <>
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#3B82F6] px-4 text-[0.84rem] font-bold text-white shadow-[0_6px_18px_rgba(139,92,246,0.28)] transition-all hover:brightness-110 active:scale-[0.98]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(isAdmin ? 'admin' : 'dashboard')}
                    className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--fb-border)] bg-transparent px-4 text-[0.84rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)] dark:border-white/[0.12]"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Dashboard</span>
                  </button>
                </>
              ) : (
                me && (
                  <>
                    {profile.friendshipStatus === 'none' && profile.canSendFriendRequest && (
                      <button
                        type="button"
                        onClick={() => friendReqMutation.mutate()}
                        className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#3B82F6] px-4 text-[0.84rem] font-bold text-white shadow-[0_6px_18px_rgba(139,92,246,0.28)] transition-all hover:brightness-110 active:scale-[0.98]"
                      >
                        <UserPlus className="h-4 w-4" />
                        <span>Follow</span>
                      </button>
                    )}
                    {(profile.friendshipStatus === 'outgoing' || profile.friendshipStatus === 'friends') && (
                      <button
                        type="button"
                        onClick={() => unfriendMutation.mutate()}
                        className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--fb-border)] bg-transparent px-4 text-[0.84rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)] dark:border-white/[0.12]"
                      >
                        {profile.friendshipStatus === 'friends' ? (
                          <UserCheck className="h-4 w-4 text-[#22C55E]" />
                        ) : (
                          <UserMinus className="h-4 w-4" />
                        )}
                        <span>Following</span>
                      </button>
                    )}
                    {profile.friendshipStatus === 'incoming' && (
                      <button
                        type="button"
                        onClick={() => respondReqMutation.mutate('accept')}
                        className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#3B82F6] px-4 text-[0.84rem] font-bold text-white"
                      >
                        <span>Follow back</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => messageMutation.mutate()}
                      className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--fb-border)] bg-transparent px-4 text-[0.84rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)] dark:border-white/[0.12]"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>Message</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => blockMutation.mutate()}
                      title="Block user"
                      aria-label="Block user"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--fb-border)] text-[var(--fb-ink-muted)] transition-colors hover:border-red-500/40 hover:text-red-500 dark:border-white/[0.12]"
                    >
                      <ShieldBan className="h-4 w-4" />
                    </button>
                  </>
                )
              )}
            </div>

            {/* Segmented Pill Tab Control */}
            <div className="mt-5 flex w-full max-w-md items-center justify-between gap-1 rounded-2xl border border-[var(--fb-border)]/70 bg-black/[0.03] p-1 dark:border-white/[0.07] dark:bg-white/[0.04]">
              {(
                [
                  ['all', 'Posts'],
                  ['photos', 'Photos'],
                  ['reels', 'Reels'],
                  ['followers', 'Followers'],
                  ['about', 'About'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`flex-1 rounded-xl py-1.5 text-[0.76rem] font-semibold whitespace-nowrap transition-all ${
                    tab === key
                      ? 'bg-[var(--fb-surface)] text-[var(--fb-ink)] shadow-sm dark:bg-[#1C1C28] dark:text-white'
                      : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'all' && (
        <div className="space-y-3 sm:space-y-4">
          {isOwner && <PostComposer triggerId="profile-open-composer" />}

          {posts.length === 0 ? (
            <Card flushMobile className="p-8 text-center text-sm text-[var(--fb-ink-muted)]">
              No posts yet.
            </Card>
          ) : (
            posts.map((p) => <PostCard key={p.id} post={p} />)
          )}
        </div>
      )}

      {tab === 'about' && (
        <Card flushMobile className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[1.125rem] font-bold text-[#050505] dark:text-[#E4E6EB]">About</h2>
            {isOwner && (
              <button
                type="button"
                onClick={openEditModal}
                className="text-[0.875rem] font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
              >
                Edit
              </button>
            )}
          </div>
          <div className="space-y-3 text-[0.9375rem] text-[#050505] dark:text-[#E4E6EB]">
            {profile.workplace && (
              <div className="flex items-center gap-3">
                <Briefcase className="h-5 w-5 text-[#65676B]" />
                <span>Works at {profile.workplace}</span>
              </div>
            )}
            {profile.education && (
              <div className="flex items-center gap-3">
                <GraduationCap className="h-5 w-5 text-[#65676B]" />
                <span>Studied at {profile.education}</span>
              </div>
            )}
            {profile.location && (
              <div className="flex items-center gap-3">
                <MapPin className="h-5 w-5 text-[#65676B]" />
                <span>Lives in {profile.location}</span>
              </div>
            )}
            {profile.website && (
              <div className="flex items-center gap-3">
                <Globe className="h-5 w-5 text-[#65676B]" />
                <a
                  href={profile.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
                >
                  {profile.website}
                </a>
              </div>
            )}
            {inlineDetails.length === 0 && (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
                No additional details shared.
              </p>
            )}
          </div>
        </Card>
      )}

      {tab === 'followers' && (
        <Card flushMobile className="p-5">
          <h2 className="mb-3 text-[1.125rem] font-bold text-[#050505] dark:text-[#E4E6EB]">Followers</h2>
          {!profile.canViewFriends ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
              This user&apos;s followers list is restricted by their privacy settings.
            </p>
          ) : followersList.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No followers yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {followersList.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => navigate('profile', { username: f.username })}
                  className="flex items-center gap-3 rounded-lg border border-[#E4E6EB] p-2.5 text-left hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:hover:bg-[#3A3B3C]"
                >
                  <Avatar src={f.avatarUrl} name={f.fullName} size="lg" isOnline={f.isOnline} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 truncate text-[0.9375rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
                      <span className="truncate">{f.fullName}</span>
                      {f.isVerified && <VerifiedBadge size="xs" />}
                    </p>
                    <p className="truncate text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                      @{f.username}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'photos' && (
        <Card flushMobile className="p-4 sm:p-5">
          <h2 className="mb-3 text-[1.125rem] font-bold text-[#050505] dark:text-[#E4E6EB]">Photos</h2>
          {photos.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No photos shared yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {photos.map((m) => (
                <img
                  key={m.id}
                  src={m.url}
                  alt={m.caption || 'Photo'}
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full rounded-md object-cover"
                />
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'reels' && (
        <Card flushMobile className="p-4 sm:p-5">
          <h2 className="mb-3 text-[1.125rem] font-bold text-[#050505] dark:text-[#E4E6EB]">Reels &amp; videos</h2>
          {videos.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No videos shared yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {videos.map((m) => (
                <video key={m.id} src={m.url} controls className="w-full rounded-lg bg-black" />
              ))}
            </div>
          )}
        </Card>
      )}

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit profile">
        <div className="space-y-3.5">
          {editFormError && (
            <div
              role="alert"
              className="rounded-lg border border-[#E41E3F]/30 bg-[#FFF0F2] px-3 py-2 text-xs font-medium text-[#C41230] dark:bg-red-950/40 dark:text-red-300"
            >
              {editFormError}
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              Username
            </label>
            <div className="relative mt-1">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                @
              </span>
              <input
                type="text"
                value={editUsername}
                onChange={(e) => {
                  setEditFormError('');
                  setEditUsername(e.target.value.replace(/\s+/g, ''));
                }}
                placeholder="username"
                className="w-full rounded-md border border-[#CED0D4] bg-white pl-7 pr-9 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              />
              {usernameStatus === 'checking' && (
                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#0866FF]" />
              )}
              {(usernameStatus === 'available' || usernameStatus === 'current') && (
                <Check className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#2EAD4B]" />
              )}
              {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                <X className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#E41E3F]" />
              )}
            </div>
            {usernameStatus === 'available' && (
              <p className="mt-1 text-xs font-medium text-[#2EAD4B]">Username is available</p>
            )}
            {usernameStatus === 'current' && (
              <p className="mt-1 text-xs text-[#65676B] dark:text-[#B0B3B8]">Current username</p>
            )}
            {(usernameStatus === 'taken' || usernameStatus === 'invalid') && usernameHint && (
              <p className="mt-1 text-xs font-medium text-[#E41E3F]">{usernameHint}</p>
            )}
          </div>

          <div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  First name
                </label>
                <input
                  type="text"
                  value={editFirst}
                  onChange={(e) => {
                    setEditFormError('');
                    setEditFirst(e.target.value);
                  }}
                  className="mt-1 w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  Last name
                </label>
                <input
                  type="text"
                  value={editLast}
                  onChange={(e) => {
                    setEditFormError('');
                    setEditLast(e.target.value);
                  }}
                  className="mt-1 w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                />
              </div>
            </div>
            <p className="mt-1 text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
              {PERSON_NAME_RULE_MESSAGE}
            </p>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">Bio</label>
            <textarea
              rows={3}
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          </div>
          <input
            type="text"
            placeholder="Location (e.g. San Jose del Monte, Bulacan)"
            value={editLocation}
            onChange={(e) => setEditLocation(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="text"
            placeholder="Workplace"
            value={editWork}
            onChange={(e) => setEditWork(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="text"
            placeholder="Education"
            value={editEdu}
            onChange={(e) => setEditEdu(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="url"
            placeholder="Website (https://...)"
            value={editWeb}
            onChange={(e) => setEditWeb(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm text-[#050505] dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="button"
            disabled={
              updateProfileMutation.isPending ||
              usernameStatus === 'checking' ||
              usernameStatus === 'taken' ||
              usernameStatus === 'invalid'
            }
            onClick={() => {
              const firstCheck = validatePersonName(editFirst, {
                required: true,
                label: 'First name',
              });
              if (!firstCheck.valid) {
                setEditFormError(firstCheck.error || 'Enter a valid first name');
                return;
              }
              const lastCheck = validatePersonName(editLast, {
                required: false,
                label: 'Last name',
              });
              if (!lastCheck.valid) {
                setEditFormError(lastCheck.error || 'Enter a valid last name');
                return;
              }
              const cleanedUsername = editUsername.trim().toLowerCase().replace(/^@+/, '');
              if (!/^[a-z0-9_]{3,30}$/.test(cleanedUsername)) {
                setEditFormError('Username must be 3–30 lowercase letters, numbers, or underscores.');
                return;
              }
              setEditFormError('');
              updateProfileMutation.mutate({
                username: cleanedUsername,
                firstName: firstCheck.value,
                lastName: lastCheck.value,
                bio: editBio,
                location: editLocation,
                workplace: editWork,
                education: editEdu,
                website: editWeb,
              });
            }}
            className="w-full rounded-md bg-[#0866FF] py-2.5 text-sm font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
          >
            {updateProfileMutation.isPending ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </Modal>

      {/* Fullscreen Profile Photo & Cover Banner Viewer */}
      {mediaPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mediaPreview.title}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMediaPreview(null);
          }}
          className="fixed inset-0 z-50 flex flex-col bg-black/92 text-white backdrop-blur-sm"
        >
          <div className="flex shrink-0 items-center justify-between px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-[0.9375rem] font-bold text-white">{profile.fullName}</p>
              <p className="truncate text-[0.8125rem] text-white/70">
                {mediaPreview.kind === 'cover' ? 'Cover banner' : 'Profile photo'} · @
                {profile.username}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMediaPreview(null)}
              aria-label="Close photo viewer"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/22"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setMediaPreview(null);
            }}
            className="flex min-h-0 flex-1 items-center justify-center p-4 sm:p-8"
          >
            {mediaPreview.url ? (
              <img
                src={mediaPreview.url}
                alt={mediaPreview.title}
                referrerPolicy="no-referrer"
                className={
                  mediaPreview.kind === 'avatar'
                    ? 'max-h-[80dvh] max-w-[92vw] rounded-2xl object-contain shadow-2xl'
                    : 'max-h-[82dvh] max-w-[95vw] rounded-2xl object-contain shadow-2xl'
                }
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center rounded-full bg-gradient-to-br from-[#0866FF] to-[#1D4ED8] text-6xl font-bold text-white shadow-2xl ring-4 ring-white/15">
                {(profile.fullName || 'U')
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || '')
                  .join('')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
