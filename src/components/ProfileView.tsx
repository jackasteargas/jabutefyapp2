import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Briefcase,
  Camera,
  ChevronDown,
  Globe,
  GraduationCap,
  Home as HomeIcon,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldBan,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { useAppStore, type SelfUser } from '../store/useAppStore';
import { Avatar, Card, Modal, formatCompactCount } from './ui/Primitives';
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
    location: string;
    workplace: string;
    education: string;
    website: string;
    joinedAt: string;
    friendsCount: number;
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

  const profileQuery = useQuery({
    queryKey: ['profile', username],
    queryFn: () => apiFetch<ProfileResponse>(`/api/users/${encodeURIComponent(username)}`),
  });

  const profile = profileQuery.data?.profile;
  const friends = profileQuery.data?.friends || [];

  const postsQuery = useQuery({
    queryKey: ['user-posts', profile?.id],
    queryFn: () => apiFetch<{ posts: PostItem[] }>(`/api/posts/user/${profile!.id}`),
    enabled: Boolean(profile?.id),
  });

  const [editFirst, setEditFirst] = useState('');
  const [editLast, setEditLast] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editWork, setEditWork] = useState('');
  const [editEdu, setEditEdu] = useState('');
  const [editWeb, setEditWeb] = useState('');

  const openEditModal = () => {
    if (!profile) return;
    setEditFirst(profile.firstName);
    setEditLast(profile.lastName);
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
      setEditOpen(false);
      queryClient.invalidateQueries({ queryKey: ['profile', username] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
    },
  });

  const friendReqMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: profile!.id }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['profile', username] }),
  });

  const respondReqMutation = useMutation({
    mutationFn: (action: 'accept' | 'reject') =>
      apiFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requesterId: profile!.id, action }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile', username] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
  });

  const unfriendMutation = useMutation({
    mutationFn: () => apiFetch(`/api/friends/${profile!.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['profile', username] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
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
    const uploaded = await uploadMediaWithProgress(file);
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
    <div className="sm:space-y-4">
      {/* Main Profile Header Card — Exact match for Screenshot 2 in dark & light mode */}
      <Card flushMobile className="overflow-hidden dark:bg-[#1C1D1E]">
        {/* Cover Image with top overlay icons (Screenshot 2) */}
        <div className="relative h-44 w-full bg-[#242526] sm:h-68">
          <img
            src={profile.coverUrl || DEFAULT_COVER}
            alt={`${profile.fullName} cover`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/55 to-transparent" />

          {/* Top-right overlay controls matching Screenshot 2 */}
          <div className="absolute right-3 top-3 flex items-center gap-2 text-white">
            {isOwner && (
              <button
                type="button"
                onClick={openEditModal}
                aria-label="Edit profile"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 hover:bg-black/60"
              >
                <Pencil className="h-[18px] w-[18px]" />
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('search', { searchQuery: profile.fullName })}
              aria-label="Search profile"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 hover:bg-black/60"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => navigate(isOwner ? 'settings' : 'menu')}
              aria-label="More options"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 hover:bg-black/60"
            >
              <MoreHorizontal className="h-[18px] w-[18px]" />
            </button>
          </div>

          {isOwner && (
            <label
              title="Edit cover photo"
              className="absolute bottom-3 right-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/95 p-2.5 text-[#050505] shadow-md hover:bg-white sm:rounded-lg sm:px-3.5 sm:py-2 sm:text-[13px] sm:font-semibold dark:bg-[#242526]/95 dark:text-[#E4E6EB]"
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline">Edit cover photo</span>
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
        </div>

        {/* Identity Row matching Screenshot 2 */}
        <div className="px-4 pb-4 sm:px-5">
          <div className="relative flex items-end gap-3.5 sm:gap-5">
            {/* Avatar with floating "What's on your mind?" note bubble + thick #0866FF story ring */}
            <div className="relative -mt-12 shrink-0 sm:-mt-16">
              {isOwner && (
                <button
                  type="button"
                  onClick={() => document.getElementById('profile-open-composer')?.click()}
                  className="absolute -top-9 left-8 z-10 whitespace-nowrap rounded-2xl bg-white/95 px-3 py-1 text-[12px] font-medium text-[#65676B] shadow-md backdrop-blur-sm transition-transform hover:scale-[1.02] dark:bg-[#3A3B3C]/95 dark:text-[#E4E6EB]"
                >
                  What&apos;s on your mind?
                </button>
              )}

              <div className="relative rounded-full ring-4 ring-white dark:ring-[#1C1D1E]">
                <Avatar
                  src={profile.avatarUrl}
                  name={profile.fullName}
                  size="profile"
                  storyRing
                />
                {isOwner && (
                  <label
                    title="Update profile picture"
                    className="absolute bottom-0 right-0 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-[#E4E6EB] text-[#050505] shadow hover:bg-[#D8DADF] sm:h-9 sm:w-9 dark:border-[#1C1D1E] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    <Camera className="h-4 w-4" />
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
            </div>

            {/* Name + inline stats row beside avatar (exact Screenshot 2 layout!) */}
            <div className="min-w-0 flex-1 pb-1 pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <h1 className="truncate text-[20px] font-bold tracking-[-0.02em] text-[#050505] dark:text-[#E4E6EB] sm:text-[24px]">
                  {profile.fullName}
                </h1>
                {isOwner && (
                  <button
                    type="button"
                    onClick={openEditModal}
                    aria-label="Account options"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E4E6EB] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                )}
              </div>

              <p className="mt-0.5 text-[14px] text-[#65676B] dark:text-[#B0B3B8]">
                <strong className="font-bold text-[#050505] dark:text-[#E4E6EB] font-mono-tabular">
                  {formatCompactCount(profile.friendsCount)}
                </strong>{' '}
                {profile.friendsCount === 1 ? 'follower' : 'followers'}
                <span className="mx-1.5" aria-hidden="true">·</span>
                <strong className="font-bold text-[#050505] dark:text-[#E4E6EB] font-mono-tabular">
                  {formatCompactCount(posts.length)}
                </strong>{' '}
                {posts.length === 1 ? 'post' : 'posts'}
                {!isOwner && profile.mutualCount > 0 && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{profile.mutualCount} mutual</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Bio */}
          {profile.bio && (
            <p className="mt-3 whitespace-pre-wrap text-[15px] leading-snug text-[#050505] dark:text-[#E4E6EB]">
              {profile.bio}
            </p>
          )}

          {/* Compact Inline Details Strip with monochrome icons (Screenshot 2!) */}
          {inlineDetails.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] leading-relaxed text-[#050505] dark:text-[#E4E6EB]">
              {inlineDetails.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <React.Fragment key={`${item.text}-${idx}`}>
                    {idx > 0 && (
                      <span className="text-[#65676B] dark:text-[#B0B3B8]" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <Icon className="h-4 w-4 shrink-0 text-[#050505] dark:text-[#E4E6EB]" />
                      {item.href ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium hover:underline"
                        >
                          {item.text}
                        </a>
                      ) : (
                        <span>{item.text}</span>
                      )}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          )}

          {/* Overlapping Follower Avatars Preview Row */}
          {friends.length > 0 && (
            <button
              type="button"
              onClick={() => setTab('followers')}
              className="mt-3 flex items-center gap-2.5 text-left"
            >
              <div className="flex -space-x-2">
                {friends.slice(0, 4).map((f) => (
                  <span
                    key={f.id}
                    className="rounded-full ring-2 ring-white dark:ring-[#1C1D1E]"
                  >
                    <Avatar src={f.avatarUrl} name={f.fullName} size="xs" />
                  </span>
                ))}
              </div>
              <span className="text-[13px] text-[#65676B] hover:underline dark:text-[#B0B3B8]">
                {friends.length === 1
                  ? `Followed by ${friends[0].fullName}`
                  : `${friends.length} followers`}
              </span>
            </button>
          )}

          {/* Dual Full-Width Action Buttons Side-by-Side (Exact Screenshot 2!) */}
          <div className="mt-4 flex items-center gap-2">
            {isOwner ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate('admin')}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#0866FF] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#075CE6]"
                >
                  <BarChart3 className="h-4 w-4" />
                  <span>Dashboard</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E4E6EB] px-4 py-2.5 text-[14px] font-semibold text-[#050505] transition-colors hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
                >
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                  <span>Add to story</span>
                </button>
                <button
                  type="button"
                  onClick={openEditModal}
                  aria-label="Edit profile"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </>
            ) : (
              me && (
                <>
                  {profile.friendshipStatus === 'none' && profile.canSendFriendRequest && (
                    <button
                      type="button"
                      onClick={() => friendReqMutation.mutate()}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0866FF] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[#075CE6]"
                    >
                      <UserPlus className="h-4 w-4" />
                      <span>Follow</span>
                    </button>
                  )}
                  {profile.friendshipStatus === 'outgoing' && (
                    <button
                      type="button"
                      onClick={() => unfriendMutation.mutate()}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E4E6EB] px-4 py-2.5 text-[14px] font-semibold text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                    >
                      <UserMinus className="h-4 w-4" />
                      <span>Following</span>
                    </button>
                  )}
                  {profile.friendshipStatus === 'incoming' && (
                    <>
                      <button
                        type="button"
                        onClick={() => respondReqMutation.mutate('accept')}
                        className="flex-1 rounded-lg bg-[#0866FF] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[#075CE6]"
                      >
                        Follow back
                      </button>
                      <button
                        type="button"
                        onClick={() => respondReqMutation.mutate('reject')}
                        className="rounded-lg bg-[#E4E6EB] px-4 py-2.5 text-[14px] font-semibold text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                      >
                        Remove
                      </button>
                    </>
                  )}
                  {profile.friendshipStatus === 'friends' && (
                    <button
                      type="button"
                      onClick={() => unfriendMutation.mutate()}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E4E6EB] px-4 py-2.5 text-[14px] font-semibold text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                    >
                      <UserCheck className="h-4 w-4" />
                      <span>Following</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => messageMutation.mutate()}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-[14px] font-semibold transition-colors ${
                      profile.friendshipStatus === 'friends'
                        ? 'bg-[#0866FF] text-white hover:bg-[#075CE6]'
                        : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                    }`}
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>Message</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => blockMutation.mutate()}
                    title="Block user"
                    aria-label="Block user"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E4E6EB] text-[#65676B] hover:text-[#E41E3F] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]"
                  >
                    <ShieldBan className="h-4 w-4" />
                  </button>
                </>
              )
            )}
          </div>

          {/* Rounded Filter Tabs — Exact match for Screenshot 2 ("All  Reels  Photos  Friends  About") */}
          <div className="mt-4 flex items-center gap-1 overflow-x-auto pt-1 no-scrollbar">
            {(
              [
                ['all', 'All'],
                ['reels', 'Reels'],
                ['photos', 'Photos'],
                ['followers', 'Followers'],
                ['about', 'About'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-full px-4 py-2 text-[14px] font-semibold whitespace-nowrap transition-colors ${
                  tab === key
                    ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <div className="h-[6px] w-full bg-[#C9CCD1] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />

      {/* Tab Content */}
      {tab === 'all' && (
        <div className="sm:space-y-4">
          {/* Personal details card directly under tabs — matches Screenshot 2! */}
          <Card flushMobile className="px-4 py-4 dark:bg-[#1C1D1E] sm:px-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                Personal details
              </h2>
              {isOwner && (
                <button
                  type="button"
                  onClick={openEditModal}
                  aria-label="Edit personal details"
                  className="rounded-full p-2 text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="mt-3 space-y-3 text-[15px] text-[#050505] dark:text-[#E4E6EB]">
              {profile.location && (
                <div className="flex items-center gap-3">
                  <MapPin className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                  <span>{profile.location}</span>
                </div>
              )}
              {profile.location && (
                <div className="flex items-center gap-3">
                  <HomeIcon className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                  <span>Lives in {profile.location}</span>
                </div>
              )}
              {profile.workplace && (
                <div className="flex items-center gap-3">
                  <Briefcase className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                  <span>Works at {profile.workplace}</span>
                </div>
              )}
              {profile.education && (
                <div className="flex items-center gap-3">
                  <GraduationCap className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
                  <span>Studied at {profile.education}</span>
                </div>
              )}
              {profile.website && (
                <div className="flex items-center gap-3">
                  <Globe className="h-5 w-5 shrink-0 text-[#65676B] dark:text-[#B0B3B8]" />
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
                <p className="text-[14px] text-[#65676B] dark:text-[#B0B3B8]">
                  {isOwner
                    ? 'Add your city, workplace, or education to personalize your profile.'
                    : 'No personal details shared yet.'}
                </p>
              )}
            </div>
          </Card>

          <div className="h-[6px] w-full bg-[#C9CCD1] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />

          {isOwner && (
            <>
              <PostComposer triggerId="profile-open-composer" />
              <div className="h-[6px] w-full bg-[#C9CCD1] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />
            </>
          )}

          {posts.length === 0 ? (
            <Card flushMobile className="p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
              No posts visible yet.
            </Card>
          ) : (
            posts.map((p, idx) => (
              <React.Fragment key={p.id}>
                <PostCard post={p} />
                {idx < posts.length - 1 && (
                  <div className="h-[6px] w-full bg-[#C9CCD1] dark:bg-[#0D0E0E] sm:hidden" aria-hidden="true" />
                )}
              </React.Fragment>
            ))
          )}
        </div>
      )}

      {tab === 'about' && (
        <Card flushMobile className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-bold text-[#050505] dark:text-[#E4E6EB]">About</h2>
            {isOwner && (
              <button
                type="button"
                onClick={openEditModal}
                className="text-[14px] font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
              >
                Edit
              </button>
            )}
          </div>
          <div className="space-y-3 text-[15px] text-[#050505] dark:text-[#E4E6EB]">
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
          <h2 className="mb-3 text-[18px] font-bold text-[#050505] dark:text-[#E4E6EB]">Followers</h2>
          {!profile.canViewFriends ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
              This user&apos;s followers list is restricted by their privacy settings.
            </p>
          ) : friends.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No followers yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {friends.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => navigate('profile', { username: f.username })}
                  className="flex items-center gap-3 rounded-lg border border-[#E4E6EB] p-2.5 text-left hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:hover:bg-[#3A3B3C]"
                >
                  <Avatar src={f.avatarUrl} name={f.fullName} size="lg" isOnline={f.isOnline} />
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                      {f.fullName}
                    </p>
                    <p className="truncate text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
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
          <h2 className="mb-3 text-[18px] font-bold text-[#050505] dark:text-[#E4E6EB]">Photos</h2>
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
          <h2 className="mb-3 text-[18px] font-bold text-[#050505] dark:text-[#E4E6EB]">Reels &amp; videos</h2>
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                First name
              </label>
              <input
                type="text"
                value={editFirst}
                onChange={(e) => setEditFirst(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                Last name
              </label>
              <input
                type="text"
                value={editLast}
                onChange={(e) => setEditLast(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">Bio</label>
            <textarea
              rows={3}
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          </div>
          <input
            type="text"
            placeholder="Location (e.g. San Jose del Monte, Bulacan)"
            value={editLocation}
            onChange={(e) => setEditLocation(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="text"
            placeholder="Workplace"
            value={editWork}
            onChange={(e) => setEditWork(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="text"
            placeholder="Education"
            value={editEdu}
            onChange={(e) => setEditEdu(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="url"
            placeholder="Website (https://...)"
            value={editWeb}
            onChange={(e) => setEditWeb(e.target.value)}
            className="w-full rounded-md border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="button"
            disabled={updateProfileMutation.isPending}
            onClick={() =>
              updateProfileMutation.mutate({
                firstName: editFirst,
                lastName: editLast,
                bio: editBio,
                location: editLocation,
                workplace: editWork,
                education: editEdu,
                website: editWeb,
              })
            }
            className="w-full rounded-md bg-[#0866FF] py-2.5 text-sm font-semibold text-white hover:bg-[#075CE6]"
          >
            Save changes
          </button>
        </div>
      </Modal>
    </div>
  );
}
