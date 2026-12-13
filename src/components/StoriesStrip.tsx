import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Eye, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Modal } from './ui/Primitives';

export interface StoryItem {
  id: number;
  authorId: number;
  author: {
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
  };
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'text';
  caption: string;
  textOverlay: string;
  bgColor: string;
  privacy: 'public' | 'friends';
  expiresAt: string;
  createdAt: string;
  viewCount: number;
  viewedByMe: boolean;
}

const STORY_COLORS = ['#0866FF', '#0F766E', '#B45309', '#4338CA', '#E41E3F', '#1C1D1E'];

export function StoriesStrip() {
  const user = useAppStore((s) => s.user);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const [textOverlay, setTextOverlay] = useState('');
  const [caption, setCaption] = useState('');
  const [bgColor, setBgColor] = useState('#0866FF');
  const [privacy, setPrivacy] = useState<'friends' | 'public'>('friends');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'text' | 'image' | 'video'>('text');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [showViewers, setShowViewers] = useState(false);

  const { data } = useQuery({
    queryKey: ['stories'],
    queryFn: () => apiFetch<{ stories: StoryItem[] }>('/api/stories'),
  });

  const stories = data?.stories || [];
  const activeStory = activeIdx !== null ? stories[activeIdx] || null : null;

  const railRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollEdges = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(maxScroll - el.scrollLeft > 8);
  }, []);

  useEffect(() => {
    updateScrollEdges();
    const el = railRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stories.length, updateScrollEdges]);

  const scrollRail = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(220, Math.round(el.clientWidth * 0.75));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const viewersQuery = useQuery({
    queryKey: ['story-viewers', activeStory?.id],
    queryFn: () =>
      apiFetch<{ viewers: Array<{ user: { id: number; fullName: string; avatarUrl: string }; viewedAt: string }> }>(
        `/api/stories/${activeStory!.id}/viewers`
      ),
    enabled: Boolean(activeStory && user && activeStory.authorId === user.id && showViewers),
  });

  useEffect(() => {
    if (activeStory && user && activeStory.authorId !== user.id && !activeStory.viewedByMe) {
      apiFetch(`/api/stories/${activeStory.id}/view`, { method: 'POST' })
        .then(() => queryClient.invalidateQueries({ queryKey: ['stories'] }))
        .catch(() => {});
    }
  }, [activeStory?.id, user?.id]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaUrl,
          mediaType,
          textOverlay,
          caption,
          bgColor,
          privacy,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] });
      setCreateOpen(false);
      setTextOverlay('');
      setCaption('');
      setMediaUrl('');
      setMediaType('text');
      setFormErr(null);
    },
    onError: (err: any) => setFormErr(err.message || 'Could not publish story'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/stories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] });
      setActiveIdx(null);
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormErr(null);
    setUploadPct(0);
    try {
      const uploaded = await uploadMediaWithProgress(file, setUploadPct);
      setMediaUrl(uploaded.url);
      setMediaType(uploaded.kind === 'video' ? 'video' : 'image');
    } catch (err: any) {
      setFormErr(err.message || 'Upload failed');
    } finally {
      setUploadPct(null);
    }
  };

  return (
    <>
      <div className="relative">
        <div
          ref={railRef}
          onScroll={updateScrollEdges}
          className="flex gap-2 overflow-x-auto scroll-smooth no-scrollbar sm:pb-0.5"
        >
        {/* Create a story split card — exact match for Screenshot 3 */}
        <button
          type="button"
          onClick={() => {
            if (!user) {
              openAuthModal('Sign in to create a story');
              return;
            }
            setCreateOpen(true);
          }}
          className="group relative flex h-[188px] w-[108px] shrink-0 flex-col overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] text-center fb-card-shadow sm:h-[200px] sm:w-[116px]"
        >
          <div className="h-[68%] w-full overflow-hidden bg-[var(--fb-button)]">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#0A66FF] to-[#0052E0] text-2xl font-bold text-white">
                {user?.firstName?.[0]?.toUpperCase() || '+'}
              </div>
            )}
          </div>
          <div className="relative flex flex-1 flex-col items-center justify-end bg-[var(--fb-surface)] px-1.5 pb-2">
            <span className="absolute -top-[18px] flex h-9 w-9 items-center justify-center rounded-full border-[3.5px] border-[var(--fb-surface)] bg-[var(--fb-blue)] text-white shadow-sm">
              <Plus className="h-5 w-5 stroke-[2.8]" />
            </span>
            <span className="text-[12px] font-semibold leading-tight text-[var(--fb-ink)]">
              Create a story
            </span>
          </div>
        </button>

        {/* Active Stories */}
        {stories.map((story, idx) => (
          <button
            key={story.id}
            type="button"
            onClick={() => {
              setActiveIdx(idx);
              setShowViewers(false);
            }}
            className="group relative h-[188px] w-[108px] shrink-0 overflow-hidden rounded-xl border border-[#DADDE1]/70 fb-card-shadow dark:border-[#3E4042] sm:h-[200px] sm:w-[116px]"
            style={{ backgroundColor: story.bgColor || '#0866FF' }}
          >
            {story.mediaUrl && story.mediaType === 'image' && (
              <img
                src={story.mediaUrl}
                alt={story.caption || story.author?.fullName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            )}
            {story.mediaUrl && story.mediaType === 'video' && (
              <video src={story.mediaUrl} className="h-full w-full object-cover" muted />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/25" />
            <div
              className={`absolute left-2.5 top-2.5 rounded-full p-[2px] ${
                story.viewedByMe ? 'bg-white/60' : 'bg-[#0866FF]'
              }`}
            >
              <Avatar
                src={story.author?.avatarUrl}
                name={story.author?.fullName || 'Member'}
                size="sm"
                className="h-8 w-8 border-[1.5px] border-black/20"
              />
            </div>
            {story.textOverlay && !story.mediaUrl && (
              <div className="absolute inset-0 flex items-center justify-center p-2.5 text-center">
                <span className="line-clamp-4 text-[12px] font-bold leading-snug text-white drop-shadow">
                  {story.textOverlay}
                </span>
              </div>
            )}
            <span className="absolute bottom-2 left-2.5 right-2 line-clamp-2 text-left text-[12px] font-semibold leading-tight text-white drop-shadow">
              {story.author?.fullName}
            </span>
          </button>
        ))}
        </div>

        {/* Desktop < > scroll buttons for Stories strip */}
        <button
          type="button"
          aria-label="Scroll stories left"
          tabIndex={canScrollLeft ? 0 : -1}
          onClick={() => scrollRail(-1)}
          className={`absolute left-2 top-1/2 z-20 hidden h-10 w-10 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#65676B] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-[#F5F6F7] hover:text-[#050505] active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:border-white/[0.12] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3E4042] sm:flex ${
            canScrollLeft
              ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
              : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
          }`}
        >
          <ChevronLeft className="h-5 w-5 stroke-[2.2]" />
        </button>

        <button
          type="button"
          aria-label="Scroll stories right"
          tabIndex={canScrollRight ? 0 : -1}
          onClick={() => scrollRail(1)}
          className={`absolute right-2 top-1/2 z-20 hidden h-10 w-10 items-center justify-center rounded-full border border-black/[0.08] bg-white text-[#65676B] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-[#F5F6F7] hover:text-[#050505] active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:border-white/[0.12] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3E4042] sm:flex ${
            canScrollRight
              ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
              : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
          }`}
        >
          <ChevronRight className="h-5 w-5 stroke-[2.2]" />
        </button>
      </div>

      {/* Create Story Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create story">
        <div className="space-y-4">
          {formErr && (
            <div className="rounded-lg bg-[#FFF0F2] p-3 text-sm text-[#C41230] dark:bg-red-950/40 dark:text-red-300">
              {formErr}
            </div>
          )}

          <div
            className="relative flex h-64 w-full items-center justify-center overflow-hidden rounded-xl border border-[#CED0D4] dark:border-[#3E4042]"
            style={{ backgroundColor: bgColor }}
          >
            {mediaUrl && mediaType === 'image' && (
              <img src={mediaUrl} alt="Story preview" className="h-full w-full object-cover" />
            )}
            {mediaUrl && mediaType === 'video' && (
              <video src={mediaUrl} controls className="h-full w-full object-cover" />
            )}
            {textOverlay && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 p-4 text-center">
                <p className="text-lg font-bold text-white drop-shadow">{textOverlay}</p>
              </div>
            )}
            {mediaUrl && (
              <button
                type="button"
                onClick={() => {
                  setMediaUrl('');
                  setMediaType('text');
                }}
                className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#E4E6EB] px-3.5 py-2 text-sm font-semibold text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]">
              <Upload className="h-4 w-4" />
              <span>{uploadPct !== null ? `Uploading ${uploadPct}%` : 'Upload photo or video'}</span>
              <input
                type="file"
                accept="image/*,video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.ogv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <div className="ml-auto flex items-center gap-1.5">
              {STORY_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBgColor(c)}
                  aria-label={`Select color ${c}`}
                  className={`h-6 w-6 rounded-full border-2 transition-transform ${
                    bgColor === c ? 'scale-110 border-[#050505] dark:border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <input
            type="text"
            placeholder="Text overlay (optional)"
            value={textOverlay}
            onChange={(e) => setTextOverlay(e.target.value)}
            maxLength={200}
            className="w-full rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          />

          <div className="flex gap-2.5">
            <input
              type="text"
              placeholder="Caption (optional)"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={250}
              className="flex-1 rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
            <select
              value={privacy}
              onChange={(e) => setPrivacy(e.target.value as 'friends' | 'public')}
              className="rounded-md border border-[#CED0D4] bg-white px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="friends">Friends</option>
              <option value="public">Public</option>
            </select>
          </div>

          <button
            type="button"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
            className="w-full rounded-md bg-[#0866FF] py-2.5 text-sm font-semibold text-white hover:bg-[#075CE6] disabled:opacity-60"
          >
            {createMutation.isPending ? 'Sharing...' : 'Share to story'}
          </button>
        </div>
      </Modal>

      {/* Fullscreen Story Viewer */}
      {activeStory && activeIdx !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-0 sm:p-4">
          <button
            type="button"
            onClick={() => setActiveIdx(null)}
            aria-label="Close story viewer"
            className="absolute right-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>

          {activeIdx > 0 && (
            <button
              type="button"
              onClick={() => setActiveIdx(activeIdx - 1)}
              aria-label="Previous story"
              className="mr-3 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 sm:flex"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          <div
            className="relative flex h-full w-full flex-col justify-between overflow-hidden sm:h-[86vh] sm:max-w-sm sm:rounded-2xl sm:border sm:border-white/15"
            style={{ backgroundColor: activeStory.bgColor || '#0866FF' }}
          >
            <div className="relative z-10 bg-gradient-to-b from-black/60 to-transparent p-3.5">
              <div className="mb-3 flex gap-1">
                {stories.map((s, i) => (
                  <div key={s.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
                    <div
                      className={`h-full rounded-full bg-white ${
                        i <= activeIdx ? 'w-full' : 'w-0'
                      }`}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pr-10 sm:pr-0">
                <div className="flex items-center gap-2.5">
                  <Avatar
                    src={activeStory.author?.avatarUrl}
                    name={activeStory.author?.fullName || 'Member'}
                    size="sm"
                  />
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {activeStory.author?.fullName}
                    </p>
                    <p className="text-xs text-white/80">
                      {activeStory.privacy === 'public' ? 'Public' : 'Friends'}
                    </p>
                  </div>
                </div>
                {user && activeStory.authorId === user.id && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowViewers((v) => !v)}
                      className="flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-xs font-medium text-white"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span className="font-mono-tabular">{activeStory.viewCount}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(activeStory.id)}
                      aria-label="Delete story"
                      className="rounded-full bg-black/45 p-1.5 text-white hover:bg-[#E41E3F]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {activeStory.mediaUrl && activeStory.mediaType === 'image' && (
              <img
                src={activeStory.mediaUrl}
                alt={activeStory.caption || 'Story'}
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            {activeStory.mediaUrl && activeStory.mediaType === 'video' && (
              <video
                src={activeStory.mediaUrl}
                controls
                autoPlay
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}

            {activeStory.textOverlay && (
              <div className="relative z-10 px-6 text-center">
                <p className="text-xl font-bold text-white drop-shadow-md">
                  {activeStory.textOverlay}
                </p>
              </div>
            )}

            <div className="relative z-10 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-4">
              {activeStory.caption && (
                <p className="text-sm text-white">{activeStory.caption}</p>
              )}

              {showViewers && viewersQuery.data && (
                <div className="mt-3 max-h-36 overflow-y-auto rounded-lg bg-black/70 p-2.5 text-white">
                  <p className="mb-1.5 text-xs font-semibold text-white/80">Viewers</p>
                  {viewersQuery.data.viewers.length === 0 ? (
                    <p className="text-xs text-white/60">No views yet.</p>
                  ) : (
                    viewersQuery.data.viewers.map((v) => (
                      <div key={v.user.id} className="flex items-center gap-2 py-1 text-xs">
                        <Avatar src={v.user.avatarUrl} name={v.user.fullName} size="xs" />
                        <span>{v.user.fullName}</span>
                      </div>
                    ))
                  )}
                </div>
              )}

              <div className="mt-2 flex justify-between sm:hidden">
                <button
                  type="button"
                  disabled={activeIdx === 0}
                  onClick={() => setActiveIdx(activeIdx - 1)}
                  className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-30"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={activeIdx >= stories.length - 1}
                  onClick={() => setActiveIdx(activeIdx + 1)}
                  className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-30"
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          {activeIdx < stories.length - 1 && (
            <button
              type="button"
              onClick={() => setActiveIdx(activeIdx + 1)}
              aria-label="Next story"
              className="ml-3 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 sm:flex"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>
      )}
    </>
  );
}
