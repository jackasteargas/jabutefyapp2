import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Hash, Search, TrendingUp, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { normalizeHashtag, prefetchRoute } from '../../lib/routePrefetch';
import { useDebouncedValue } from '../../hooks/useMediaQuery';
import { useAppStore } from '../../store/useAppStore';
import { Avatar } from './Primitives';

export interface QuickSearchHandle {
  moveSelection: (delta: number) => void;
  selectActive: () => boolean;
}

type SearchActionItem =
  | {
      key: string;
      kind: 'user';
      username: string;
      fullName: string;
      avatarUrl: string;
      subtitle: string;
    }
  | {
      key: string;
      kind: 'hashtag';
      tag: string;
      count: number;
    }
  | {
      key: string;
      kind: 'group';
      id: number;
      name: string;
    }
  | {
      key: string;
      kind: 'recent';
      query: string;
    }
  | {
      key: string;
      kind: 'submit';
      query: string;
    };

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const needle = query.trim().replace(/^#+/, '');
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  const idx = lower.indexOf(target);
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="font-bold text-[#050505] dark:text-white">
        {text.slice(idx, idx + needle.length)}
      </span>
      {text.slice(idx + needle.length)}
    </>
  );
}

function SuggestionRowsSkeleton() {
  return (
    <div className="space-y-1 p-1.5 animate-pulse" aria-hidden="true">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3 rounded-xl px-2.5 py-2">
          <div className="h-9 w-9 shrink-0 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-32 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
            <div className="h-2.5 w-20 rounded bg-[#E4E6EB] dark:bg-[#3A3B3C]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export const QuickSearchPanel = forwardRef<
  QuickSearchHandle,
  {
    query: string;
    active: boolean;
    variant?: 'popover' | 'sheet' | 'page';
    onSubmitQuery: (query: string) => void;
    onSelectUser: (username: string) => void;
    onSelectGroup: (groupId: number) => void;
    useMouseDown?: boolean;
  }
>(function QuickSearchPanel(
  {
    query,
    active,
    variant = 'sheet',
    onSubmitQuery,
    onSelectUser,
    onSelectGroup,
    useMouseDown = false,
  },
  ref
) {
  const user = useAppStore((s) => s.user);
  const queryClient = useQueryClient();
  const trimmed = query.trim();
  const debounced = useDebouncedValue(trimmed, 180);
  const isLiveMode = trimmed.length >= 2;
  const [activeIdx, setActiveIdx] = useState(-1);

  useEffect(() => {
    setActiveIdx(-1);
  }, [trimmed, active]);

  const recentSearchQuery = useQuery({
    queryKey: ['recent-searches'],
    queryFn: () => apiFetch<{ queries: string[] }>('/api/search/recent'),
    enabled: Boolean(user && active && !isLiveMode),
    staleTime: 60_000,
  });

  const trendingQuery = useQuery({
    queryKey: ['trending-hashtags'],
    queryFn: () =>
      apiFetch<{ hashtags: Array<{ tag: string; count: number }> }>('/api/hashtags/trending'),
    enabled: Boolean(active && !isLiveMode),
    staleTime: 60_000,
  });

  const suggestionsQuery = useQuery({
    queryKey: ['friend-suggestions'],
    queryFn: () =>
      apiFetch<{
        suggestions: Array<{
          id: number;
          username: string;
          fullName: string;
          avatarUrl: string;
          mutualCount: number;
        }>;
      }>('/api/users/suggestions'),
    enabled: Boolean(user && active && !isLiveMode),
    staleTime: 2 * 60_000,
  });

  const liveSearchQuery = useQuery({
    queryKey: ['live-search', debounced],
    queryFn: () =>
      apiFetch<{
        users: Array<{ id: number; username: string; fullName: string; avatarUrl: string }>;
        groups: Array<{ id: number; name: string }>;
        hashtags?: Array<{ tag: string; count: number }>;
      }>(`/api/search?q=${encodeURIComponent(debounced)}`),
    enabled: Boolean(active && debounced.length >= 2),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const clearRecentMutation = useMutation({
    mutationFn: () => apiFetch('/api/search/recent', { method: 'DELETE' }),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['recent-searches'] });
      const prev = queryClient.getQueryData<{ queries: string[] }>(['recent-searches']);
      queryClient.setQueryData(['recent-searches'], { queries: [] });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(['recent-searches'], ctx.prev);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['recent-searches'] });
    },
  });

  const recentQueries = recentSearchQuery.data?.queries || [];
  const trendingTags = (trendingQuery.data?.hashtags || []).slice(0, variant === 'popover' ? 5 : 8);
  const peopleSuggestions = (suggestionsQuery.data?.suggestions || []).slice(
    0,
    variant === 'popover' ? 3 : 6
  );

  const liveUsers = (liveSearchQuery.data?.users || []).slice(0, variant === 'popover' ? 4 : 6);
  const liveHashtags = (liveSearchQuery.data?.hashtags || []).slice(
    0,
    variant === 'popover' ? 4 : 6
  );
  const liveGroups = (liveSearchQuery.data?.groups || []).slice(0, variant === 'popover' ? 3 : 5);

  const items = useMemo<SearchActionItem[]>(() => {
    if (isLiveMode) {
      const list: SearchActionItem[] = [];
      for (const u of liveUsers) {
        list.push({
          key: `u-${u.id}`,
          kind: 'user',
          username: u.username,
          fullName: u.fullName,
          avatarUrl: u.avatarUrl,
          subtitle: `@${u.username}`,
        });
      }
      for (const h of liveHashtags) {
        const normalized = normalizeHashtag(h.tag);
        if (!normalized) continue;
        list.push({
          key: `h-${normalized}`,
          kind: 'hashtag',
          tag: normalized,
          count: h.count,
        });
      }
      for (const g of liveGroups) {
        list.push({
          key: `g-${g.id}`,
          kind: 'group',
          id: g.id,
          name: g.name,
        });
      }
      list.push({
        key: `submit-${trimmed}`,
        kind: 'submit',
        query: trimmed,
      });
      return list;
    }

    const list: SearchActionItem[] = [];
    for (const q of recentQueries) {
      list.push({ key: `r-${q}`, kind: 'recent', query: q });
    }
    for (const h of trendingTags) {
      const normalized = normalizeHashtag(h.tag);
      if (!normalized) continue;
      list.push({ key: `t-${normalized}`, kind: 'hashtag', tag: normalized, count: h.count });
    }
    for (const u of peopleSuggestions) {
      list.push({
        key: `s-${u.id}`,
        kind: 'user',
        username: u.username,
        fullName: u.fullName,
        avatarUrl: u.avatarUrl,
        subtitle:
          u.mutualCount > 0
            ? `@${u.username} · ${u.mutualCount} mutual`
            : `@${u.username}`,
      });
    }
    return list;
  }, [isLiveMode, liveUsers, liveHashtags, liveGroups, trimmed, recentQueries, trendingTags, peopleSuggestions]);

  const executeItem = (item: SearchActionItem) => {
    if (item.kind === 'user') {
      onSelectUser(item.username);
    } else if (item.kind === 'group') {
      onSelectGroup(item.id);
    } else if (item.kind === 'hashtag') {
      onSubmitQuery(item.tag);
    } else {
      onSubmitQuery(item.query);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      moveSelection: (delta: number) => {
        if (items.length === 0) return;
        setActiveIdx((prev) => {
          const next = prev + delta;
          if (next < 0) return items.length - 1;
          if (next >= items.length) return 0;
          return next;
        });
      },
      selectActive: () => {
        if (activeIdx < 0 || activeIdx >= items.length) return false;
        executeItem(items[activeIdx]);
        return true;
      },
    }),
    [items, activeIdx]
  );

  const rowTriggerProps = (item: SearchActionItem) => {
    const handleHover = () => {
      if (item.kind === 'user') {
        prefetchRoute('profile', queryClient, { username: item.username, isAuthenticated: Boolean(user) });
      } else if (item.kind === 'group') {
        prefetchRoute('groups', queryClient, { isAuthenticated: Boolean(user) });
      } else {
        prefetchRoute('search', queryClient, { isAuthenticated: Boolean(user) });
      }
    };
    if (useMouseDown) {
      return {
        onPointerEnter: handleHover,
        onMouseDown: (e: React.MouseEvent) => {
          e.preventDefault();
          executeItem(item);
        },
      };
    }
    return {
      onPointerEnter: handleHover,
      onTouchStart: handleHover,
      onClick: () => executeItem(item),
    };
  };

  const rowPad = variant === 'popover' ? 'min-h-[42px] px-2.5 py-2' : 'min-h-[52px] px-3 py-2.5';
  const isStaleTyping =
    isLiveMode && (trimmed !== debounced || (liveSearchQuery.isFetching && liveSearchQuery.isPlaceholderData));

  let runningIndex = -1;
  const nextIndex = () => {
    runningIndex += 1;
    return runningIndex;
  };

  if (isLiveMode) {
    if (liveSearchQuery.isLoading && !liveSearchQuery.data) {
      return <SuggestionRowsSkeleton />;
    }

    const hasDirectMatches = liveUsers.length > 0 || liveHashtags.length > 0 || liveGroups.length > 0;

    return (
      <div
        role="listbox"
        aria-label="Search suggestions"
        className={`space-y-0.5 transition-opacity duration-150 ${
          variant === 'popover' ? 'p-1.5' : 'px-2 py-2'
        } ${isStaleTyping ? 'opacity-65' : 'opacity-100'}`}
      >
        {liveUsers.map((u) => {
          const idx = nextIndex();
          const item = items[idx];
          if (!item) return null;
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={activeIdx === idx}
              {...rowTriggerProps(item)}
              className={`flex w-full items-center gap-3 rounded-xl text-left transition-colors active:scale-[0.99] ${rowPad} ${
                activeIdx === idx
                  ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                  : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <Avatar src={u.avatarUrl} name={u.fullName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-medium text-[#050505] dark:text-[#E4E6EB]">
                  <HighlightMatch text={u.fullName} query={trimmed} />
                </p>
                <p className="truncate text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
                  @<HighlightMatch text={u.username} query={trimmed} />
                </p>
              </div>
            </button>
          );
        })}

        {liveHashtags.map((h) => {
          const normalized = normalizeHashtag(h.tag);
          if (!normalized) return null;
          const idx = nextIndex();
          const item = items[idx];
          if (!item) return null;
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={activeIdx === idx}
              {...rowTriggerProps(item)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl text-left transition-colors active:scale-[0.99] ${rowPad} ${
                activeIdx === idx
                  ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                  : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]">
                  <Hash className="h-4 w-4" />
                </span>
                <span className="truncate text-[14.5px] font-semibold text-[#0866FF] dark:text-[#5AA7FF]">
                  <HighlightMatch text={normalized} query={trimmed} />
                </span>
              </span>
              <span className="shrink-0 text-[12px] text-[#65676B] font-mono-tabular dark:text-[#B0B3B8]">
                {h.count} {h.count === 1 ? 'post' : 'posts'}
              </span>
            </button>
          );
        })}

        {liveGroups.map((g) => {
          const idx = nextIndex();
          const item = items[idx];
          if (!item) return null;
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={activeIdx === idx}
              {...rowTriggerProps(item)}
              className={`flex w-full items-center gap-3 rounded-xl text-left transition-colors active:scale-[0.99] ${rowPad} ${
                activeIdx === idx
                  ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                  : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E4E6EB] text-[#0866FF] dark:bg-[#3A3B3C] dark:text-[#5AA7FF]">
                <Users className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-medium text-[#050505] dark:text-[#E4E6EB]">
                  <HighlightMatch text={g.name} query={trimmed} />
                </p>
                <p className="text-[12px] text-[#65676B] dark:text-[#B0B3B8]">Group</p>
              </div>
            </button>
          );
        })}

        {!hasDirectMatches && !isStaleTyping && (
          <p className="px-3 py-3 text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
            No quick matches for &ldquo;{trimmed}&rdquo;
          </p>
        )}

        {(() => {
          const idx = nextIndex();
          const submitItem = items[idx];
          if (!submitItem) return null;
          return (
            <button
              key={submitItem.key}
              type="button"
              role="option"
              aria-selected={activeIdx === idx}
              {...rowTriggerProps(submitItem)}
              className={`flex w-full items-center gap-3 rounded-xl text-left text-[14px] font-semibold text-[#0866FF] transition-colors active:scale-[0.99] dark:text-[#5AA7FF] ${rowPad} ${
                activeIdx === idx
                  ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                  : 'hover:bg-[#EBF5FF]/70 dark:hover:bg-[#263951]/60'
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0866FF] text-white">
                <Search className="h-4 w-4" />
              </span>
              <span className="truncate">Search all for &ldquo;{trimmed}&rdquo;</span>
            </button>
          );
        })()}
      </div>
    );
  }

  // Zero-query discovery view: Recent searches (+ Clear all), Trending hashtags, Suggested people
  const isInitialLoading =
    recentQueries.length === 0 &&
    trendingTags.length === 0 &&
    peopleSuggestions.length === 0 &&
    (recentSearchQuery.isLoading || trendingQuery.isLoading);

  if (isInitialLoading) {
    return <SuggestionRowsSkeleton />;
  }

  const isEmptyEverywhere =
    recentQueries.length === 0 && trendingTags.length === 0 && peopleSuggestions.length === 0;

  return (
    <div
      role="listbox"
      aria-label="Recent and suggested searches"
      className={variant === 'popover' ? 'max-h-[420px] space-y-2.5 overflow-y-auto p-1.5' : 'space-y-4 px-2 py-3'}
    >
      {recentQueries.length > 0 && (
        <section>
          <div className="mb-1 flex items-center justify-between px-2.5">
            <h2 className="text-[13px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
              Recent
            </h2>
            <button
              type="button"
              disabled={clearRecentMutation.isPending}
              onMouseDown={
                useMouseDown
                  ? (e) => {
                      e.preventDefault();
                      clearRecentMutation.mutate();
                    }
                  : undefined
              }
              onClick={useMouseDown ? undefined : () => clearRecentMutation.mutate()}
              className="rounded-md px-1.5 py-0.5 text-[12.5px] font-semibold text-[#0866FF] transition-colors hover:bg-[#EBF5FF] disabled:opacity-50 dark:text-[#5AA7FF] dark:hover:bg-[#263951]"
            >
              Clear all
            </button>
          </div>
          <div className="space-y-0.5">
            {recentQueries.map((q) => {
              const idx = nextIndex();
              const item = items[idx];
              if (!item) return null;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={activeIdx === idx}
                  {...rowTriggerProps(item)}
                  className={`flex w-full items-center gap-3 rounded-xl text-left transition-colors active:scale-[0.99] ${rowPad} ${
                    activeIdx === idx
                      ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                      : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <span className="truncate text-[14.5px] text-[#050505] dark:text-[#E4E6EB]">
                    {q}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {trendingTags.length > 0 && (
        <section>
          <h2 className="mb-1 px-2.5 text-[13px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
            Trending topics
          </h2>
          <div className="space-y-0.5">
            {trendingTags.map((h) => {
              const normalized = normalizeHashtag(h.tag);
              if (!normalized) return null;
              const idx = nextIndex();
              const item = items[idx];
              if (!item) return null;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={activeIdx === idx}
                  {...rowTriggerProps(item)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl text-left transition-colors active:scale-[0.99] ${rowPad} ${
                    activeIdx === idx
                      ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                      : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]">
                      <TrendingUp className="h-4 w-4" />
                    </span>
                    <span className="truncate text-[14.5px] font-semibold text-[#0866FF] dark:text-[#5AA7FF]">
                      {normalized}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px] text-[#65676B] font-mono-tabular dark:text-[#B0B3B8]">
                    {h.count} {h.count === 1 ? 'post' : 'posts'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {peopleSuggestions.length > 0 && (
        <section>
          <h2 className="mb-1 px-2.5 text-[13px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
            People to discover
          </h2>
          <div className="space-y-0.5">
            {peopleSuggestions.map((u) => {
              const idx = nextIndex();
              const item = items[idx];
              if (!item || item.kind !== 'user') return null;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={activeIdx === idx}
                  {...rowTriggerProps(item)}
                  className={`flex w-full items-center gap-3 rounded-xl text-left transition-colors active:scale-[0.99] ${rowPad} ${
                    activeIdx === idx
                      ? 'bg-[#EBF5FF] dark:bg-[#263951]'
                      : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <Avatar src={u.avatarUrl} name={u.fullName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                      {u.fullName}
                    </p>
                    <p className="truncate text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
                      {item.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {isEmptyEverywhere && (
        <p className="px-4 py-8 text-center text-[13.5px] text-[#65676B] dark:text-[#B0B3B8]">
          Search for people, groups, posts, or #hashtags.
        </p>
      )}
    </div>
  );
});
