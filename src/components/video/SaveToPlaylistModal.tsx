import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Check, FolderPlus, Globe, Lock, Plus, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

export interface UserPlaylistSummary {
  id: number;
  name: string;
  description: string;
  isPrivate: boolean;
  itemCount: number;
  postIds: number[];
  coverUrl: string;
}

export function SaveToPlaylistModal({
  open,
  postId,
  isBookmarked,
  onToggleBookmark,
  onClose,
}: {
  open: boolean;
  postId: number;
  isBookmarked: boolean;
  onToggleBookmark: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [isPrivate, setIsPrivate] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const playlistsQuery = useQuery({
    queryKey: ['video-playlists'],
    queryFn: () => apiFetch<{ playlists: UserPlaylistSummary[] }>('/api/playlists'),
    enabled: open,
  });

  const createPlaylistMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ playlist: UserPlaylistSummary }>('/api/playlists', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          isPrivate,
          initialPostId: postId,
        }),
      }),
    onSuccess: () => {
      setName('');
      setCreating(false);
      setErrorMsg(null);
      queryClient.invalidateQueries({ queryKey: ['video-playlists'] });
    },
    onError: (err: any) => setErrorMsg(err?.message || 'Could not create playlist'),
  });

  const toggleItemMutation = useMutation({
    mutationFn: async ({ playlistId, inPlaylist }: { playlistId: number; inPlaylist: boolean }) => {
      if (inPlaylist) {
        return apiFetch(`/api/playlists/${playlistId}/items/${postId}`, { method: 'DELETE' });
      }
      return apiFetch(`/api/playlists/${playlistId}/items`, {
        method: 'POST',
        body: JSON.stringify({ postId }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['video-playlists'] });
    },
  });

  if (!open) return null;

  const playlists = playlistsQuery.data?.playlists || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Save video to playlist"
        className="flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white text-[#0F0F0F] shadow-2xl dark:bg-[#1C1D1E] dark:text-[#F1F1F1] sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E5E5E5] px-4 py-3 dark:border-[#2F3336]">
          <h3 className="text-[1rem] font-bold">Save video to...</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#2F3336] dark:hover:bg-[#3A3B3C]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {/* Quick Saved Bookmarks collection */}
          <button
            type="button"
            onClick={onToggleBookmark}
            className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[#F2F2F2] dark:hover:bg-[#272727]"
          >
            <div className="flex items-center gap-3">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                  isBookmarked
                    ? 'border-[#0866FF] bg-[#0866FF] text-white'
                    : 'border-[#909090] dark:border-[#71767B]'
                }`}
              >
                {isBookmarked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
              </span>
              <Bookmark className="h-4 w-4 text-[#0866FF]" />
              <div>
                <p className="text-[0.875rem] font-semibold">Saved videos</p>
                <p className="text-[0.75rem] text-[#606060] dark:text-[#AAAAAA]">
                  Quick personal collection
                </p>
              </div>
            </div>
            <Lock className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
          </button>

          {playlistsQuery.isLoading ? (
            <p className="py-4 text-center text-xs text-[#606060] dark:text-[#AAAAAA]">
              Loading playlists...
            </p>
          ) : (
            playlists.map((pl) => {
              const checked = pl.postIds.includes(postId);
              return (
                <button
                  key={pl.id}
                  type="button"
                  disabled={toggleItemMutation.isPending}
                  onClick={() => toggleItemMutation.mutate({ playlistId: pl.id, inPlaylist: checked })}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[#F2F2F2] dark:hover:bg-[#272727]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                        checked
                          ? 'border-[#0866FF] bg-[#0866FF] text-white'
                          : 'border-[#909090] dark:border-[#71767B]'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[0.875rem] font-semibold">{pl.name}</p>
                      <p className="text-[0.75rem] text-[#606060] dark:text-[#AAAAAA]">
                        {pl.itemCount} {pl.itemCount === 1 ? 'video' : 'videos'}
                      </p>
                    </div>
                  </div>
                  {pl.isPrivate ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                  ) : (
                    <Globe className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Create new playlist inline form */}
        <div className="border-t border-[#E5E5E5] p-3 dark:border-[#2F3336]">
          {!creating ? (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F2F2F2] py-2.5 text-[0.875rem] font-bold text-[#0F0F0F] transition-colors hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3A3B3C]"
            >
              <FolderPlus className="h-4 w-4 text-[#0866FF]" />
              <span>New playlist</span>
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                createPlaylistMutation.mutate();
              }}
              className="space-y-2.5"
            >
              {errorMsg && (
                <p className="text-[0.75rem] font-medium text-[#E41E3F]">{errorMsg}</p>
              )}
              <input
                type="text"
                autoFocus
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Playlist name..."
                className="w-full rounded-xl border border-[#CED0D4] bg-white px-3 py-2 text-[0.875rem] text-[#050505] focus:border-[#0866FF] focus:outline-none dark:border-[#3E4042] dark:bg-[#242526] dark:text-[#E4E6EB]"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setIsPrivate((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F2F2F2] px-2.5 py-1.5 text-[0.75rem] font-semibold dark:bg-[#2F3336]"
                >
                  {isPrivate ? <Lock className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                  <span>{isPrivate ? 'Private' : 'Public'}</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCreating(false);
                      setErrorMsg(null);
                    }}
                    className="rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold text-[#606060] hover:bg-[#F2F2F2] dark:text-[#AAAAAA] dark:hover:bg-[#2F3336]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!name.trim() || createPlaylistMutation.isPending}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0866FF] px-3.5 py-1.5 text-[0.8125rem] font-bold text-white hover:bg-[#075CE6] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{createPlaylistMutation.isPending ? 'Creating...' : 'Create'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
