import React, { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { normalizeHashtag } from '../lib/routePrefetch';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Card, ListRowsSkeleton, PostSkeleton, VerifiedBadge } from './ui/Primitives';
import { QuickSearchPanel } from './ui/QuickSearchPanel';
import { PostCard, type PostItem } from './PostCard';

interface SearchResponse {
  users: Array<{
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    bio: string;
    isVerified?: boolean;
  }>;
  posts: PostItem[];
  hashtags?: Array<{ tag: string; count: number }>;
  groups: Array<{ id: number; name: string; description: string }>;
  pages: Array<{ id: number; name: string; category: string }>;
  marketplace: Array<{ id: number; title: string; priceCents: number }>;
  events: Array<{ id: number; title: string; startTime: string }>;
}

export function SearchResultsView() {
  const searchQuery = useAppStore((s) => s.searchQuery);
  const navigate = useAppStore((s) => s.navigate);
  const [draft, setDraft] = useState(searchQuery);
  const [filter, setFilter] = useState<'all' | 'users' | 'posts' | 'groups' | 'pages' | 'events'>('all');

  useEffect(() => {
    setDraft(searchQuery);
    setFilter('all');
  }, [searchQuery]);

  const activeQuery = searchQuery.trim();
  const hasActiveQuery = activeQuery.length > 0;

  const query = useQuery({
    queryKey: ['search', activeQuery],
    queryFn: () => apiFetch<SearchResponse>(`/api/search?q=${encodeURIComponent(activeQuery)}`),
    enabled: hasActiveQuery,
    placeholderData: keepPreviousData,
  });

  const data = hasActiveQuery ? query.data : undefined;
  const isHashtag = activeQuery.startsWith('#');

  const runSearch = (next: string) => {
    const trimmed = next.trim();
    setDraft(trimmed);
    navigate('search', { searchQuery: trimmed });
  };

  const tabCounts: Record<'all' | 'users' | 'posts' | 'groups' | 'pages' | 'events', number | null> = data
    ? {
        all:
          data.users.length +
          data.posts.length +
          data.groups.length +
          data.pages.length +
          data.events.length,
        users: data.users.length,
        posts: data.posts.length,
        groups: data.groups.length,
        pages: data.pages.length,
        events: data.events.length,
      }
    : { all: null, users: null, posts: null, groups: null, pages: null, events: null };

  return (
    <div className="space-y-3 sm:space-y-4">
      <Card flushMobile className="p-3.5 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(draft);
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B] dark:text-[#B0B3B8]" />
            <input
              type="search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Search people, posts, #hashtags, groups"
              aria-label="Search jabutefy"
              className="h-10 w-full rounded-full bg-[#F0F2F5] pl-9 pr-9 text-[14.5px] text-[#050505] placeholder:text-[#65676B] focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:placeholder:text-[#B0B3B8]"
            />
            {draft.length > 0 && (
              <button
                type="button"
                onClick={() => runSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[#CED0D4] text-[#050505] dark:bg-[#4E4F50] dark:text-[#E4E6EB]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex h-10 shrink-0 items-center px-1.5 text-[13.5px] font-semibold text-[#0866FF] whitespace-nowrap hover:underline dark:text-[#5AA7FF]"
          >
            Back
          </button>
        </form>

        {hasActiveQuery && (
          <h1
            className={`mt-3 text-[17px] font-bold tracking-[-0.015em] ${
              isHashtag
                ? 'text-[#0866FF] dark:text-[#5AA7FF]'
                : 'text-[#050505] dark:text-[#E4E6EB]'
            }`}
          >
            {isHashtag ? normalizeHashtag(activeQuery) : `Results for "${activeQuery}"`}
          </h1>
        )}

        {data?.hashtags && data.hashtags.length > 0 && (
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto no-scrollbar">
            {data.hashtags.map((h) => {
              const normalized = normalizeHashtag(h.tag);
              if (!normalized) return null;
              return (
                <button
                  key={normalized}
                  type="button"
                  onClick={() => runSearch(normalized)}
                  className="shrink-0 whitespace-nowrap rounded-lg bg-[#EBF5FF] px-2.5 py-1 text-[12.5px] font-semibold text-[#0866FF] transition-colors active:scale-95 hover:bg-[#DCEBFF] dark:bg-[#263951] dark:text-[#5AA7FF]"
                >
                  {normalized}{' '}
                  <span className="font-mono-tabular font-normal opacity-75">{h.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {hasActiveQuery && !isHashtag && (
          <div className="mt-3 flex gap-1.5 overflow-x-auto no-scrollbar">
            {(['all', 'users', 'posts', 'groups', 'pages', 'events'] as const).map((tab) => {
              const count = tabCounts[tab];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold capitalize transition-colors active:scale-95 ${
                    filter === tab
                      ? 'bg-[#0866FF] text-white'
                      : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]'
                  }`}
                >
                  <span>{tab === 'users' ? 'People' : tab}</span>
                  {count !== null && count > 0 && (
                    <span
                      className={`font-mono-tabular text-[11px] font-medium ${
                        filter === tab ? 'text-white/80' : 'text-[#65676B] dark:text-[#B0B3B8]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {!hasActiveQuery ? (
        <Card flushMobile className="overflow-hidden">
          <QuickSearchPanel
            query={draft}
            active={!hasActiveQuery}
            variant="page"
            onSubmitQuery={runSearch}
            onSelectUser={(username) => navigate('profile', { username })}
            onSelectGroup={(groupId) => navigate('groups', { groupId })}
          />
        </Card>
      ) : query.isLoading && !data ? (
        <div className="space-y-3">
          <Card flushMobile className="overflow-hidden">
            <ListRowsSkeleton rows={3} />
          </Card>
          <PostSkeleton />
        </div>
      ) : data ? (
        <div
          className={`space-y-3 transition-opacity duration-150 sm:space-y-4 ${
            query.isFetching && query.isPlaceholderData ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {(filter === 'all' || filter === 'users') && data.users.length > 0 && (
            <Card flushMobile className="p-3.5 sm:p-4 space-y-1">
              <h2 className="px-1.5 pb-1 text-[14px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                People
              </h2>
              {data.users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => navigate('profile', { username: u.username })}
                  className="flex min-h-[54px] w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors active:scale-[0.99] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  <Avatar src={u.avatarUrl} name={u.fullName} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="inline-flex max-w-full items-center gap-1 truncate text-[14.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                      <span className="truncate">{u.fullName}</span>
                      {u.isVerified && <VerifiedBadge size="xs" />}
                    </p>
                    <p className="truncate text-[12.5px] text-[#65676B] dark:text-[#B0B3B8]">
                      @{u.username}
                    </p>
                  </div>
                </button>
              ))}
            </Card>
          )}

          {(filter === 'all' || filter === 'groups') && data.groups.length > 0 && (
            <Card flushMobile className="p-3.5 sm:p-4 space-y-1">
              <h2 className="px-1.5 pb-1 text-[14px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                Groups
              </h2>
              {data.groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => navigate('groups', { groupId: g.id })}
                  className="block min-h-[50px] w-full rounded-xl px-2 py-2 text-left transition-colors active:scale-[0.99] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  <p className="text-[14.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    {g.name}
                  </p>
                  {g.description && (
                    <p className="truncate text-[12.5px] text-[#65676B] dark:text-[#B0B3B8]">
                      {g.description}
                    </p>
                  )}
                </button>
              ))}
            </Card>
          )}

          {(filter === 'all' || filter === 'pages') && data.pages.length > 0 && (
            <Card flushMobile className="p-3.5 sm:p-4 space-y-1">
              <h2 className="px-1.5 pb-1 text-[14px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                Pages
              </h2>
              {data.pages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate('pages', { pageId: p.id })}
                  className="block min-h-[50px] w-full rounded-xl px-2 py-2 text-left transition-colors active:scale-[0.99] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  <p className="text-[14.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    {p.name}
                  </p>
                  <p className="text-[12.5px] capitalize text-[#65676B] dark:text-[#B0B3B8]">
                    {p.category}
                  </p>
                </button>
              ))}
            </Card>
          )}

          {(filter === 'all' || filter === 'events') && data.events.length > 0 && (
            <Card flushMobile className="p-3.5 sm:p-4 space-y-1">
              <h2 className="px-1.5 pb-1 text-[14px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                Events
              </h2>
              {data.events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => navigate('events', { eventId: ev.id })}
                  className="block min-h-[50px] w-full rounded-xl px-2 py-2 text-left transition-colors active:scale-[0.99] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  <p className="text-[14.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    {ev.title}
                  </p>
                  <p className="text-[12.5px] text-[#65676B] dark:text-[#B0B3B8]">
                    {new Date(ev.startTime).toLocaleString()}
                  </p>
                </button>
              ))}
            </Card>
          )}

          {(filter === 'all' || filter === 'posts') &&
            data.posts.map((post) => <PostCard key={post.id} post={post} />)}

          {data.users.length === 0 &&
            data.posts.length === 0 &&
            data.groups.length === 0 &&
            data.pages.length === 0 &&
            data.events.length === 0 && (
              <Card flushMobile className="p-8 text-center text-[14px] text-[#65676B] dark:text-[#B0B3B8]">
                No matching results for &ldquo;{activeQuery}&rdquo;.
              </Card>
            )}
        </div>
      ) : null}
    </div>
  );
}
