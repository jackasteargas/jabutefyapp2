import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Calendar,
  Check,
  Flag,
  Globe,
  Lock,
  MapPin,
  MessageCircle,
  Plus,
  ShoppingBag,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Card, Modal } from './ui/Primitives';
import { PostCard, type PostItem } from './PostCard';
import { PostComposer } from './PostComposer';

const DEFAULT_GROUP_COVER = '/src/assets/images/cover_studio_workspace_1796236544804.jpg';
const SAMPLE_CAMERA_IMG = '/src/assets/images/marketplace_camera_vintage_1796236544700.jpg';
const SAMPLE_CHAIR_IMG = '/src/assets/images/marketplace_ergonomic_chair_1796236545317.jpg';

// ==================== GROUPS VIEW ====================
export function GroupsView() {
  const me = useAppStore((s) => s.user);
  const selectedGroupId = useAppStore((s) => s.selectedGroupId);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [privacy, setPrivacy] = useState<'public' | 'private'>('public');
  const [rules, setRules] = useState('');

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: () =>
      apiFetch<{
        groups: Array<{
          id: number;
          name: string;
          description: string;
          privacy: string;
          coverUrl: string;
          memberCount: number;
          myStatus: string | null;
          myRole: string | null;
        }>;
      }>('/api/groups'),
  });

  const detailQuery = useQuery({
    queryKey: ['group', selectedGroupId],
    queryFn: () =>
      apiFetch<{
        group: {
          id: number;
          name: string;
          description: string;
          privacy: string;
          coverUrl: string;
          rules: string;
          memberCount: number;
          myStatus: string | null;
          myRole: string | null;
        };
        members: Array<{ id: number; username: string; fullName: string; avatarUrl: string; role: string }>;
        pendingRequests: Array<{ id: number; username: string; fullName: string; avatarUrl: string }>;
        posts: PostItem[];
      }>(`/api/groups/${selectedGroupId}`),
    enabled: Boolean(selectedGroupId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/groups', {
        method: 'POST',
        body: JSON.stringify({ name, description, privacy, rules }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setName('');
      setDescription('');
      setRules('');
      queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  const joinMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/groups/${id}/join`, { method: 'POST' }),
    onSuccess: (_d, id) => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      queryClient.invalidateQueries({ queryKey: ['group', id] });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/groups/${id}/leave`, { method: 'POST' }),
    onSuccess: (_d, id) => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      queryClient.invalidateQueries({ queryKey: ['group', id] });
    },
  });

  const reqActionMutation = useMutation({
    mutationFn: ({ groupId, userId, action }: { groupId: number; userId: number; action: 'approve' | 'reject' }) =>
      apiFetch(`/api/groups/${groupId}/requests/${userId}`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSuccess: (_d, vars) => queryClient.invalidateQueries({ queryKey: ['group', vars.groupId] }),
  });

  if (selectedGroupId && detailQuery.data) {
    const { group, members, pendingRequests, posts } = detailQuery.data;
    const isMod = group.myRole === 'admin' || group.myRole === 'moderator';
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('groups', { groupId: undefined })}
          className="text-sm font-semibold text-[#1877F2] hover:underline"
        >
          ← Back to all groups
        </button>

        <Card className="overflow-hidden">
          <img
            src={group.coverUrl || DEFAULT_GROUP_COVER}
            alt={group.name}
            className="h-44 w-full object-cover"
          />
          <div className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-[#E4E6EB]">
                  {group.name}
                </h1>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                  <span>{group.privacy === 'private' ? 'Private group' : 'Public group'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{group.memberCount} members</span>
                </div>
                {group.description && (
                  <p className="mt-2 text-sm text-slate-600 dark:text-[#B0B3B8]">
                    {group.description}
                  </p>
                )}
              </div>
              {me && (
                <div>
                  {group.myStatus === 'active' ? (
                    <button
                      type="button"
                      onClick={() => leaveMutation.mutate(group.id)}
                      className="rounded-lg bg-[#F0F2F5] px-4 py-2 text-sm font-semibold text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                    >
                      Joined (Leave)
                    </button>
                  ) : group.myStatus === 'pending' ? (
                    <span className="rounded-lg bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700">
                      Request pending
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => joinMutation.mutate(group.id)}
                      className="rounded-lg bg-[#1877F2] px-4 py-2 text-sm font-semibold text-white hover:bg-[#166FE5]"
                    >
                      Join Group
                    </button>
                  )}
                </div>
              )}
            </div>

            {group.rules && (
              <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-[#3A3B3C] dark:text-[#B0B3B8]">
                <span className="font-semibold text-slate-800 dark:text-[#E4E6EB]">Group rules: </span>
                {group.rules}
              </div>
            )}
          </div>
        </Card>

        {isMod && pendingRequests.length > 0 && (
          <Card className="p-4">
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-[#E4E6EB]">
              Pending Membership Requests ({pendingRequests.length})
            </h3>
            <div className="space-y-2">
              {pendingRequests.map((r) => (
                <div key={r.id} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Avatar src={r.avatarUrl} name={r.fullName} size="sm" />
                    <span className="text-sm font-medium">{r.fullName}</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        reqActionMutation.mutate({
                          groupId: group.id,
                          userId: r.id,
                          action: 'approve',
                        })
                      }
                      className="rounded-lg bg-[#1877F2] px-3 py-1 text-xs font-semibold text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        reqActionMutation.mutate({
                          groupId: group.id,
                          userId: r.id,
                          action: 'reject',
                        })
                      }
                      className="rounded-lg bg-[#F0F2F5] px-3 py-1 text-xs font-semibold text-slate-700"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {group.myStatus === 'active' && (
          <PostComposer groupId={group.id} placeholder={`Write something in ${group.name}...`} />
        )}

        {group.privacy === 'private' && group.myStatus !== 'active' ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            This group is private. Join to view discussions and members ({members.length}).
          </Card>
        ) : posts.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">
            No posts in this group yet.
          </Card>
        ) : (
          posts.map((p) => <PostCard key={p.id} post={p} />)
        )}
      </div>
    );
  }

  const allGroups = groupsQuery.data?.groups || [];

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between p-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-[#E4E6EB]">Groups</h1>
          <p className="text-sm text-slate-500">Connect with communities around shared interests.</p>
        </div>
        {me && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1877F2] px-4 py-2 text-sm font-semibold text-white hover:bg-[#166FE5]"
          >
            <Plus className="h-4 w-4" />
            <span>Create Group</span>
          </button>
        )}
      </Card>

      {allGroups.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          No groups created yet. Start the first community group.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {allGroups.map((g) => (
            <Card key={g.id} className="overflow-hidden flex flex-col">
              <img
                src={g.coverUrl || DEFAULT_GROUP_COVER}
                alt={g.name}
                className="h-32 w-full object-cover"
              />
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <button
                    type="button"
                    onClick={() => navigate('groups', { groupId: g.id })}
                    className="text-left text-base font-bold text-slate-900 hover:underline dark:text-[#E4E6EB]"
                  >
                    {g.name}
                  </button>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    <span>{g.privacy === 'private' ? 'Private' : 'Public'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{g.memberCount} members</span>
                  </div>
                  {g.description && (
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-[#B0B3B8]">
                      {g.description}
                    </p>
                  )}
                </div>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('groups', { groupId: g.id })}
                    className="flex-1 rounded-lg bg-[#F0F2F5] py-2 text-xs font-semibold text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                  >
                    Open
                  </button>
                  {me && !g.myStatus && (
                    <button
                      type="button"
                      onClick={() => joinMutation.mutate(g.id)}
                      className="flex-1 rounded-lg bg-[#E7F3FF] py-2 text-xs font-semibold text-[#1877F2] dark:bg-[#263951] dark:text-[#4599FF]"
                    >
                      Join
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Group">
        <div className="space-y-3.5">
          <input
            type="text"
            placeholder="Group name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <select
            value={privacy}
            onChange={(e) => setPrivacy(e.target.value as 'public' | 'private')}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <option value="public">Public (anyone can view posts)</option>
            <option value="private">Private (members only, approval required)</option>
          </select>
          <textarea
            rows={3}
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <textarea
            rows={2}
            placeholder="Group rules (optional)"
            value={rules}
            onChange={(e) => setRules(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="button"
            disabled={!name.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="w-full rounded-lg bg-[#1877F2] py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Create Group
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ==================== PAGES VIEW ====================
export function PagesView() {
  const me = useAppStore((s) => s.user);
  const selectedPageId = useAppStore((s) => s.selectedPageId);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<'business' | 'creator' | 'community' | 'organization'>('community');
  const [description, setDescription] = useState('');

  const pagesQuery = useQuery({
    queryKey: ['pages'],
    queryFn: () =>
      apiFetch<{
        pages: Array<{
          id: number;
          name: string;
          category: string;
          description: string;
          followerCount: number;
          isFollowing: boolean;
        }>;
      }>('/api/pages'),
  });

  const detailQuery = useQuery({
    queryKey: ['page', selectedPageId],
    queryFn: () =>
      apiFetch<{
        page: {
          id: number;
          name: string;
          category: string;
          description: string;
          followerCount: number;
          isFollowing: boolean;
          isAdmin: boolean;
        };
        insights: { followers: number; postsCount: number; totalReactions: number };
        posts: PostItem[];
      }>(`/api/pages/${selectedPageId}`),
    enabled: Boolean(selectedPageId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/pages', {
        method: 'POST',
        body: JSON.stringify({ name, category, description }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setName('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['pages'] });
    },
  });

  const followMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/pages/${id}/follow`, { method: 'POST' }),
    onSuccess: (_d, id) => {
      queryClient.invalidateQueries({ queryKey: ['pages'] });
      queryClient.invalidateQueries({ queryKey: ['page', id] });
    },
  });

  if (selectedPageId && detailQuery.data) {
    const { page, insights, posts } = detailQuery.data;
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('pages', { pageId: undefined })}
          className="text-sm font-semibold text-[#1877F2] hover:underline"
        >
          ← Back to all pages
        </button>

        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="text-xs font-semibold capitalize text-[#1877F2]">
                {page.category} Page
              </span>
              <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-[#E4E6EB]">
                {page.name}
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-[#B0B3B8]">{page.description}</p>
            </div>
            {me && (
              <button
                type="button"
                onClick={() => followMutation.mutate(page.id)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                  page.isFollowing
                    ? 'bg-[#F0F2F5] text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                    : 'bg-[#1877F2] text-white'
                }`}
              >
                {page.isFollowing ? 'Following' : 'Follow'}
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 dark:border-[#3A3B3C]">
            <div>
              <p className="text-xs text-slate-500">Followers</p>
              <p className="text-lg font-bold font-mono-tabular text-slate-900 dark:text-[#E4E6EB]">
                {insights.followers}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Posts</p>
              <p className="text-lg font-bold font-mono-tabular text-slate-900 dark:text-[#E4E6EB]">
                {insights.postsCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Reactions</p>
              <p className="text-lg font-bold font-mono-tabular text-slate-900 dark:text-[#E4E6EB]">
                {insights.totalReactions}
              </p>
            </div>
          </div>
        </Card>

        {page.isAdmin && (
          <PostComposer pageId={page.id} placeholder={`Publish an update on ${page.name}...`} />
        )}

        {posts.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-500">No page posts yet.</Card>
        ) : (
          posts.map((p) => <PostCard key={p.id} post={p} />)
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between p-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-[#E4E6EB]">Pages</h1>
          <p className="text-sm text-slate-500">Public pages for businesses, creators, and organizations.</p>
        </div>
        {me && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1877F2] px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create Page</span>
          </button>
        )}
      </Card>

      {(pagesQuery.data?.pages || []).length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No pages created yet.</Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(pagesQuery.data?.pages || []).map((p) => (
            <Card key={p.id} className="p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="capitalize font-semibold text-[#1877F2]">{p.category}</span>
                  <span className="font-mono-tabular">{p.followerCount} followers</span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('pages', { pageId: p.id })}
                  className="mt-1 text-left text-base font-bold text-slate-900 hover:underline dark:text-[#E4E6EB]"
                >
                  {p.name}
                </button>
                <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-[#B0B3B8]">
                  {p.description}
                </p>
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => navigate('pages', { pageId: p.id })}
                  className="flex-1 rounded-lg bg-[#F0F2F5] py-2 text-xs font-semibold text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                >
                  View Page
                </button>
                {me && (
                  <button
                    type="button"
                    onClick={() => followMutation.mutate(p.id)}
                    className={`flex-1 rounded-lg py-2 text-xs font-semibold ${
                      p.isFollowing
                        ? 'bg-slate-200 text-slate-800 dark:bg-[#4E4F50] dark:text-white'
                        : 'bg-[#1877F2] text-white'
                    }`}
                  >
                    {p.isFollowing ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Page">
        <div className="space-y-3.5">
          <input
            type="text"
            placeholder="Page name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as any)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <option value="community">Community</option>
            <option value="business">Business</option>
            <option value="creator">Creator</option>
            <option value="organization">Organization</option>
          </select>
          <textarea
            rows={3}
            placeholder="Describe your page"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="button"
            disabled={!name.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="w-full rounded-lg bg-[#1877F2] py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Create Page
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ==================== MARKETPLACE VIEW ====================
export function MarketplaceView() {
  const me = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [itemCat, setItemCat] = useState('Electronics');
  const [condition, setCondition] = useState<'new' | 'like_new' | 'good' | 'fair'>('good');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [images, setImages] = useState<string[]>([]);

  const marketQuery = useQuery({
    queryKey: ['marketplace', q, category],
    queryFn: () =>
      apiFetch<{
        listings: Array<{
          id: number;
          sellerId: number;
          title: string;
          description: string;
          priceCents: number;
          category: string;
          condition: string;
          location: string;
          images: string[];
          seller?: { id: number; username: string; fullName: string; avatarUrl: string };
        }>;
      }>(`/api/marketplace?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/marketplace', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          priceCents: Math.max(0, Math.round(Number(price || 0) * 100)),
          category: itemCat,
          condition,
          location,
          images,
        }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setTitle('');
      setPrice('');
      setDescription('');
      setLocation('');
      setImages([]);
      queryClient.invalidateQueries({ queryKey: ['marketplace'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/marketplace/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['marketplace'] }),
  });

  const messageSellerMutation = useMutation({
    mutationFn: (sellerId: number) =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [sellerId] }),
      }),
    onSuccess: (d) => navigate('messages', { conversationId: d.conversationId }),
  });

  const handleUploadImg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await uploadMediaWithProgress(file);
    setImages((prev) => [...prev, res.url]);
  };

  const listings = marketQuery.data?.listings || [];

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-[#E4E6EB]">Marketplace</h1>
            <p className="text-sm text-slate-500">
              Browse local listings and message sellers directly. Inquiry-based transactions only.
            </p>
          </div>
          {me && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1877F2] px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              <span>Create Listing</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search listings..."
            className="flex-1 min-w-[180px] rounded-lg bg-[#F0F2F5] px-3 py-2 text-sm focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg bg-[#F0F2F5] px-3 py-2 text-sm dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <option value="All">All Categories</option>
            <option value="Electronics">Electronics</option>
            <option value="Furniture">Furniture</option>
            <option value="Vehicles">Vehicles</option>
            <option value="Apparel">Apparel</option>
            <option value="Home Goods">Home Goods</option>
          </select>
        </div>
      </Card>

      {listings.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          No marketplace listings match your filter yet.
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {listings.map((item) => (
            <Card key={item.id} className="overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 dark:bg-[#3A3B3C]">
                <img
                  src={item.images[0] || SAMPLE_CAMERA_IMG}
                  alt={item.title}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-bold font-mono-tabular text-slate-900 dark:text-[#E4E6EB]">
                      ${(item.priceCents / 100).toFixed(2)}
                    </span>
                    <span className="text-xs text-slate-500 capitalize">
                      {item.condition.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-[#E4E6EB]">
                    {item.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {item.category}
                    {item.location ? ` · ${item.location}` : ''}
                  </p>
                  {item.description && (
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-[#B0B3B8]">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-[#3A3B3C]">
                  {item.seller && (
                    <button
                      type="button"
                      onClick={() => navigate('profile', { username: item.seller!.username })}
                      className="flex items-center gap-2 text-xs font-medium text-slate-700 hover:underline dark:text-[#B0B3B8]"
                    >
                      <Avatar src={item.seller.avatarUrl} name={item.seller.fullName} size="xs" />
                      <span>{item.seller.fullName}</span>
                    </button>
                  )}

                  {me?.id === item.sellerId ? (
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  ) : (
                    me && (
                      <button
                        type="button"
                        onClick={() => messageSellerMutation.mutate(item.sellerId)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1877F2] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Inquire</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Marketplace Listing">
        <div className="space-y-3.5">
          <input
            type="text"
            placeholder="Item title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Price (USD)"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as any)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="new">New</option>
              <option value="like_new">Like New</option>
              <option value="good">Good</option>
              <option value="fair">Fair</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={itemCat}
              onChange={(e) => setItemCat(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="Electronics">Electronics</option>
              <option value="Furniture">Furniture</option>
              <option value="Vehicles">Vehicles</option>
              <option value="Apparel">Apparel</option>
              <option value="Home Goods">Home Goods</option>
            </select>
            <input
              type="text"
              placeholder="Location (optional)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          </div>
          <textarea
            rows={3}
            placeholder="Describe condition, measurements, pickup details..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#F0F2F5] px-3 py-2 text-xs font-semibold text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]">
              <Upload className="h-4 w-4" />
              <span>Upload Photo</span>
              <input type="file" accept="image/*" onChange={handleUploadImg} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setImages([SAMPLE_CAMERA_IMG])}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 dark:border-[#3A3B3C] dark:text-[#B0B3B8]"
            >
              Use Camera Photo
            </button>
            <button
              type="button"
              onClick={() => setImages([SAMPLE_CHAIR_IMG])}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 dark:border-[#3A3B3C] dark:text-[#B0B3B8]"
            >
              Use Chair Photo
            </button>
          </div>

          {images.length > 0 && (
            <div className="flex gap-2">
              {images.map((url, idx) => (
                <img key={idx} src={url} alt="Listing preview" className="h-16 w-20 rounded-lg object-cover" />
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={!title.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="w-full rounded-lg bg-[#1877F2] py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Publish Listing
          </button>
        </div>
      </Modal>
    </div>
  );
}

// ==================== EVENTS VIEW ====================
export function EventsView() {
  const me = useAppStore((s) => s.user);
  const selectedEventId = useAppStore((s) => s.selectedEventId);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('');
  const [venue, setVenue] = useState('');
  const [isOnline, setIsOnline] = useState(false);
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [description, setDescription] = useState('');

  const eventsQuery = useQuery({
    queryKey: ['events'],
    queryFn: () =>
      apiFetch<{
        events: Array<{
          id: number;
          title: string;
          description: string;
          startTime: string;
          venue: string;
          isOnline: boolean;
          visibility: string;
          goingCount: number;
          interestedCount: number;
          myRsvp: string | null;
        }>;
      }>('/api/events'),
  });

  const detailQuery = useQuery({
    queryKey: ['event', selectedEventId],
    queryFn: () =>
      apiFetch<{
        event: {
          id: number;
          title: string;
          description: string;
          startTime: string;
          venue: string;
          isOnline: boolean;
          visibility: string;
          goingCount: number;
          interestedCount: number;
          myRsvp: string | null;
        };
        posts: PostItem[];
      }>(`/api/events/${selectedEventId}`),
    enabled: Boolean(selectedEventId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify({ title, startTime, venue, isOnline, visibility, description }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setTitle('');
      setStartTime('');
      setVenue('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const rsvpMutation = useMutation({
    mutationFn: ({ id, rsvpStatus }: { id: number; rsvpStatus: 'going' | 'interested' | 'not_going' }) =>
      apiFetch(`/api/events/${id}/rsvp`, {
        method: 'POST',
        body: JSON.stringify({ rsvpStatus }),
      }),
    onSuccess: (_d, vars) => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['event', vars.id] });
    },
  });

  if (selectedEventId && detailQuery.data) {
    const { event, posts } = detailQuery.data;
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('events', { eventId: undefined })}
          className="text-sm font-semibold text-[#1877F2] hover:underline"
        >
          ← Back to events
        </button>

        <Card className="p-5 space-y-3">
          <div className="text-xs font-semibold text-rose-600">
            {new Date(event.startTime).toLocaleString()}
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#E4E6EB]">{event.title}</h1>
          <p className="text-sm text-slate-600 dark:text-[#B0B3B8]">
            {event.isOnline ? 'Online Event' : event.venue || 'Location TBA'} ·{' '}
            <span className="font-mono-tabular">{event.goingCount} going</span> ·{' '}
            <span className="font-mono-tabular">{event.interestedCount} interested</span>
          </p>
          {event.description && (
            <p className="text-sm text-slate-700 dark:text-[#E4E6EB]">{event.description}</p>
          )}
          {me && (
            <div className="flex gap-2 pt-2">
              {(['going', 'interested', 'not_going'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => rsvpMutation.mutate({ id: event.id, rsvpStatus: status })}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold capitalize ${
                    event.myRsvp === status
                      ? 'bg-[#1877F2] text-white'
                      : 'bg-[#F0F2F5] text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                  }`}
                >
                  {status.replace('_', ' ')}
                </button>
              ))}
            </div>
          )}
        </Card>

        <PostComposer eventId={event.id} placeholder="Post in event discussion..." />

        {posts.map((p) => (
          <PostCard key={p.id} post={p} />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between p-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-[#E4E6EB]">Events</h1>
          <p className="text-sm text-slate-500">Coordinate local meetups and online sessions.</p>
        </div>
        {me && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1877F2] px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create Event</span>
          </button>
        )}
      </Card>

      {(eventsQuery.data?.events || []).length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No upcoming events yet.</Card>
      ) : (
        <div className="space-y-3">
          {(eventsQuery.data?.events || []).map((ev) => (
            <Card key={ev.id} className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-rose-600">
                  {new Date(ev.startTime).toLocaleString()}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('events', { eventId: ev.id })}
                  className="mt-0.5 text-left text-base font-bold text-slate-900 hover:underline dark:text-[#E4E6EB]"
                >
                  {ev.title}
                </button>
                <p className="text-xs text-slate-500">
                  {ev.isOnline ? 'Online' : ev.venue || 'Venue TBA'} · {ev.goingCount} going
                </p>
              </div>
              {me && (
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => rsvpMutation.mutate({ id: ev.id, rsvpStatus: 'going' })}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      ev.myRsvp === 'going'
                        ? 'bg-[#1877F2] text-white'
                        : 'bg-[#F0F2F5] text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                    }`}
                  >
                    Going
                  </button>
                  <button
                    type="button"
                    onClick={() => rsvpMutation.mutate({ id: ev.id, rsvpStatus: 'interested' })}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      ev.myRsvp === 'interested'
                        ? 'bg-[#1877F2] text-white'
                        : 'bg-[#F0F2F5] text-slate-800 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                    }`}
                  >
                    Interested
                  </button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Event">
        <div className="space-y-3.5">
          <input
            type="text"
            placeholder="Event title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <input
            type="datetime-local"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isOnline}
                onChange={(e) => setIsOnline(e.target.checked)}
              />
              <span>Online event</span>
            </label>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="public">Public</option>
              <option value="private">Private</option>
            </select>
          </div>
          {!isOnline && (
            <input
              type="text"
              placeholder="Venue address"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          )}
          <textarea
            rows={3}
            placeholder="Event details"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />
          <button
            type="button"
            disabled={!title.trim() || !startTime || createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="w-full rounded-lg bg-[#1877F2] py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Create Event
          </button>
        </div>
      </Modal>
    </div>
  );
}
