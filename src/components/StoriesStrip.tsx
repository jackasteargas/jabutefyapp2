import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  MessageSquarePlus,
  Palette,
  Play,
  Plus,
  Send,
  Settings,
  Trash2,
  Type,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Card, formatRelativeTime } from './ui/Primitives';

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

interface StoryGroup {
  authorId: number;
  author: StoryItem['author'];
  stories: StoryItem[];
  hasUnviewed: boolean;
  latestCreatedAt: string;
}

type CreatorMode = 'text' | 'photo' | 'video';

const STORY_COLORS = [
  '#1F9FAF',
  '#0A66FF',
  '#0F766E',
  '#833AB4',
  '#E1306C',
  '#B45309',
  '#1C1D1E',
];

const DEFAULT_IMAGE_TEXT_DURATION_MS = 5500;
const DEFAULT_VIDEO_DURATION_MS = 15000;

export function StoriesStrip() {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [creatorMode, setCreatorMode] = useState<CreatorMode>('photo');
  const [textOverlay, setTextOverlay] = useState('');
  const [caption, setCaption] = useState('');
  const [bgColor, setBgColor] = useState(STORY_COLORS[0]);
  const [privacy, setPrivacy] = useState<'friends' | 'public'>('friends');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'text' | 'image' | 'video'>('text');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [showTextOverlayInput, setShowTextOverlayInput] = useState(false);
  const [showCaptionInput, setShowCaptionInput] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showColorRow, setShowColorRow] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Story viewer state
  const [viewerQueue, setViewerQueue] = useState<StoryGroup[] | null>(null);
  const [groupIdx, setGroupIdx] = useState(0);
  const [storyIdx, setStoryIdx] = useState(0);
  const [progressPct, setProgressPct] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);

  const pointerDownAtRef = useRef<number>(0);
  const holdPausedRef = useRef(false);

  const { data } = useQuery({
    queryKey: ['stories'],
    queryFn: () => apiFetch<{ stories: StoryItem[] }>('/api/stories'),
  });

  const stories = data?.stories || [];

  const { myGroup, otherGroups, allGroups } = useMemo(() => {
    const map = new Map<number, StoryGroup>();
    for (const s of stories) {
      const existing = map.get(s.authorId);
      if (existing) {
        existing.stories.push(s);
        if (!s.viewedByMe) existing.hasUnviewed = true;
        if (new Date(s.createdAt).getTime() > new Date(existing.latestCreatedAt).getTime()) {
          existing.latestCreatedAt = s.createdAt;
        }
      } else {
        map.set(s.authorId, {
          authorId: s.authorId,
          author: s.author,
          stories: [s],
          hasUnviewed: !s.viewedByMe,
          latestCreatedAt: s.createdAt,
        });
      }
    }

    // Sort stories inside each group chronologically (oldest -> newest)
    for (const group of map.values()) {
      group.stories.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
    }

    const mine = user ? map.get(user.id) || null : null;
    const others = Array.from(map.values())
      .filter((g) => !user || g.authorId !== user.id)
      .sort((a, b) => {
        if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
        return new Date(b.latestCreatedAt).getTime() - new Date(a.latestCreatedAt).getTime();
      });

    const combined = mine ? [mine, ...others] : others;
    return { myGroup: mine, otherGroups: others, allGroups: combined };
  }, [stories, user]);

  // Keep open viewer queue synced with refreshed query data
  const activeGroup = useMemo(() => {
    if (!viewerQueue) return null;
    const current = viewerQueue[groupIdx];
    if (!current) return null;
    return allGroups.find((g) => g.authorId === current.authorId) || current;
  }, [viewerQueue, groupIdx, allGroups]);

  const activeStory = activeGroup ? activeGroup.stories[storyIdx] || null : null;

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
  }, [otherGroups.length, myGroup?.stories.length, updateScrollEdges]);

  const scrollRail = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const distance = Math.max(220, Math.round(el.clientWidth * 0.75));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const resetCreator = (mode: CreatorMode = 'photo') => {
    setCreatorMode(mode);
    setTextOverlay('');
    setCaption('');
    setMediaUrl('');
    setMediaType(mode === 'text' ? 'text' : mode === 'video' ? 'video' : 'image');
    setBgColor(STORY_COLORS[0]);
    setFormErr(null);
    setShowTextOverlayInput(mode === 'text');
    setShowCaptionInput(false);
    setShowSettingsMenu(false);
    setShowColorRow(mode === 'text');
  };

  const openCreator = (mode: CreatorMode = 'photo') => {
    if (!user) {
      openAuthModal('Sign in to create a story');
      return;
    }
    resetCreator(mode);
    setCreateOpen(true);
  };

  const closeViewer = useCallback(() => {
    setViewerQueue(null);
    setGroupIdx(0);
    setStoryIdx(0);
    setProgressPct(0);
    setIsPaused(false);
    setShowViewers(false);
    setReplyText('');
    setReplyFocused(false);
    setVideoDurationMs(null);
  }, []);

  const openViewerAt = useCallback((queue: StoryGroup[], startGroupIdx: number) => {
    if (queue.length === 0) return;
    const targetGroup = queue[startGroupIdx] || queue[0];
    const firstUnviewedIdx = targetGroup.stories.findIndex((s) => !s.viewedByMe);
    setViewerQueue(queue);
    setGroupIdx(startGroupIdx);
    setStoryIdx(firstUnviewedIdx >= 0 ? firstUnviewedIdx : 0);
    setProgressPct(0);
    setIsPaused(false);
    setShowViewers(false);
    setReplyText('');
    setVideoDurationMs(null);
  }, []);

  const handleWatchAll = () => {
    if (allGroups.length === 0) {
      openCreator('photo');
      return;
    }
    const queue = otherGroups.length > 0 ? [...otherGroups, ...(myGroup ? [myGroup] : [])] : allGroups;
    const firstUnviewedGroupIdx = queue.findIndex((g) => g.hasUnviewed);
    openViewerAt(queue, firstUnviewedGroupIdx >= 0 ? firstUnviewedGroupIdx : 0);
  };

  const goNext = useCallback(() => {
    if (!viewerQueue || !activeGroup) return;
    setShowViewers(false);
    setVideoDurationMs(null);
    if (storyIdx < activeGroup.stories.length - 1) {
      setStoryIdx((i) => i + 1);
      setProgressPct(0);
      return;
    }
    if (groupIdx < viewerQueue.length - 1) {
      const nextGroup = viewerQueue[groupIdx + 1];
      const freshNext = allGroups.find((g) => g.authorId === nextGroup.authorId) || nextGroup;
      const firstUnviewed = freshNext.stories.findIndex((s) => !s.viewedByMe);
      setGroupIdx((g) => g + 1);
      setStoryIdx(firstUnviewed >= 0 ? firstUnviewed : 0);
      setProgressPct(0);
      return;
    }
    closeViewer();
  }, [viewerQueue, activeGroup, storyIdx, groupIdx, allGroups, closeViewer]);

  const goPrev = useCallback(() => {
    if (!viewerQueue || !activeGroup) return;
    setShowViewers(false);
    setVideoDurationMs(null);
    if (storyIdx > 0) {
      setStoryIdx((i) => i - 1);
      setProgressPct(0);
      return;
    }
    if (groupIdx > 0) {
      const prevGroup = viewerQueue[groupIdx - 1];
      const freshPrev = allGroups.find((g) => g.authorId === prevGroup.authorId) || prevGroup;
      setGroupIdx((g) => g - 1);
      setStoryIdx(Math.max(0, freshPrev.stories.length - 1));
      setProgressPct(0);
      return;
    }
    setProgressPct(0);
  }, [viewerQueue, activeGroup, storyIdx, groupIdx, allGroups]);

  // Mark story viewed when active
  useEffect(() => {
    if (activeStory && user && activeStory.authorId !== user.id && !activeStory.viewedByMe) {
      apiFetch(`/api/stories/${activeStory.id}/view`, { method: 'POST' })
        .then(() => queryClient.invalidateQueries({ queryKey: ['stories'] }))
        .catch(() => {});
    }
  }, [activeStory?.id, activeStory?.authorId, activeStory?.viewedByMe, user?.id, queryClient]);

  // Auto-advance segmented timer
  useEffect(() => {
    if (!activeStory) return;
    const paused = isPaused || showViewers || replyFocused;
    if (paused) return;

    const totalMs =
      activeStory.mediaType === 'video'
        ? videoDurationMs || DEFAULT_VIDEO_DURATION_MS
        : DEFAULT_IMAGE_TEXT_DURATION_MS;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const delta = now - lastTs;
      lastTs = now;
      setProgressPct((prev) => {
        const next = prev + (delta / totalMs) * 100;
        if (next >= 100) {
          return 100;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeStory?.id, activeStory?.mediaType, isPaused, showViewers, replyFocused, videoDurationMs]);

  useEffect(() => {
    if (activeStory && progressPct >= 100) {
      goNext();
    }
  }, [progressPct, activeStory, goNext]);

  // Keyboard shortcuts for viewer & creator
  useEffect(() => {
    if (!activeStory && !createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createOpen) {
          setCreateOpen(false);
        } else {
          closeViewer();
        }
      } else if (activeStory && !replyFocused) {
        if (e.key === 'ArrowRight') goNext();
        if (e.key === 'ArrowLeft') goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStory, createOpen, replyFocused, closeViewer, goNext, goPrev]);

  const viewersQuery = useQuery({
    queryKey: ['story-viewers', activeStory?.id],
    queryFn: () =>
      apiFetch<{
        viewers: Array<{
          id?: number;
          fullName?: string;
          avatarUrl?: string;
          user?: { id: number; fullName: string; avatarUrl: string };
          viewedAt: string;
        }>;
      }>(`/api/stories/${activeStory!.id}/viewers`),
    enabled: Boolean(activeStory && user && activeStory.authorId === user.id && showViewers),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaUrl,
          mediaType: mediaUrl ? mediaType : 'text',
          textOverlay,
          caption,
          bgColor,
          privacy,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] });
      setCreateOpen(false);
      resetCreator('photo');
      pushToast({
        title: 'Story shared',
        body: 'Your story is now live for 24 hours.',
        navTarget: 'home',
      });
    },
    onError: (err: any) => setFormErr(err.message || 'Could not publish story'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/stories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stories'] });
      pushToast({
        title: 'Story deleted',
        body: 'Your story has been removed.',
        navTarget: 'home',
      });
      closeViewer();
    },
  });

  const replyMutation = useMutation({
    mutationFn: async ({ recipientId, text }: { recipientId: number; text: string }) => {
      const conv = await apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [recipientId] }),
      });
      await apiFetch(`/api/conversations/${conv.conversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: `Replied to your story: ${text}` }),
      });
      return conv.conversationId;
    },
    onSuccess: (conversationId) => {
      setReplyText('');
      setReplyFocused(false);
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      pushToast({
        title: 'Reply sent',
        body: `Sent message to ${activeStory?.author?.fullName || 'author'}.`,
        avatarUrl: activeStory?.author?.avatarUrl,
        avatarName: activeStory?.author?.fullName,
        navTarget: 'messages',
        navOpts: { conversationId },
      });
    },
    onError: (err: any) => {
      pushToast({
        title: 'Could not send reply',
        body: err?.message || 'Try again',
        navTarget: 'home',
      });
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormErr(null);
    setUploadPct(0);
    try {
      const uploaded = await uploadMediaWithProgress(file, setUploadPct);
      setMediaUrl(uploaded.url);
      const nextKind = uploaded.kind === 'video' ? 'video' : 'image';
      setMediaType(nextKind);
      setCreatorMode(nextKind === 'video' ? 'video' : 'photo');
    } catch (err: any) {
      setFormErr(err.message || 'Upload failed');
    } finally {
      setUploadPct(null);
    }
  };

  const canPublishStory = Boolean(
    uploadPct === null && (mediaUrl || textOverlay.trim() || caption.trim())
  );

  const handleCreatorPrimaryAction = () => {
    if (createMutation.isPending || uploadPct !== null) return;
    if (canPublishStory) {
      createMutation.mutate();
      return;
    }
    if (creatorMode === 'text') {
      setShowTextOverlayInput(true);
      setTimeout(() => textInputRef.current?.focus(), 0);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleReplySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStory) return;
    if (!user) {
      openAuthModal('Sign in to reply to stories');
      return;
    }
    const clean = replyText.trim();
    if (!clean || replyMutation.isPending) return;
    replyMutation.mutate({ recipientId: activeStory.authorId, text: clean });
  };

  const hasNextViewer =
    Boolean(viewerQueue && activeGroup) &&
    (storyIdx < activeGroup!.stories.length - 1 || groupIdx < viewerQueue!.length - 1);
  const hasPrevViewer = Boolean(viewerQueue) && (storyIdx > 0 || groupIdx > 0);

  return (
    <>
      <Card flushMobile className="px-3 py-2.5 sm:px-4 sm:py-3">
        {/* Header Row matching reference: "Stories" on left, "▶ Watch All" on right */}
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-[0.875rem] font-bold tracking-[-0.01em] text-[var(--fb-ink)]">
            Stories
          </h2>
          <button
            type="button"
            onClick={handleWatchAll}
            className="inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[0.8125rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-surface-alt)] hover:text-[var(--fb-blue)] active:scale-95"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Watch All</span>
          </button>
        </div>

        {/* Circular Stories Avatar Strip */}
        <div className="relative">
          <div
            ref={railRef}
            onScroll={updateScrollEdges}
            className="flex items-start gap-3.5 overflow-x-auto scroll-smooth py-0.5 no-scrollbar"
          >
            {/* First Circle: "You" */}
            <div className="flex w-[4.5rem] shrink-0 flex-col items-center">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    if (myGroup) {
                      openViewerAt(allGroups, 0);
                    } else {
                      openCreator('photo');
                    }
                  }}
                  aria-label={myGroup ? 'View your story' : 'Create your story'}
                  className="group relative flex h-[64px] w-[64px] items-center justify-center rounded-full transition-transform active:scale-95"
                >
                  {myGroup ? (
                    <span
                      className={`flex h-full w-full items-center justify-center rounded-full p-[2.5px] ${
                        myGroup.hasUnviewed
                          ? 'bg-gradient-to-tr from-[#FCAF45] via-[#E1306C] to-[#833AB4]'
                          : 'bg-[var(--fb-border)]'
                      }`}
                    >
                      <span className="flex h-full w-full items-center justify-center rounded-full bg-[var(--fb-surface)] p-[2px]">
                        <Avatar
                          src={user?.avatarUrl}
                          name={user?.fullName || 'You'}
                          className="h-full w-full"
                        />
                      </span>
                    </span>
                  ) : (
                    <span className="flex h-[60px] w-[60px] items-center justify-center overflow-hidden rounded-full bg-[#243B61] ring-1 ring-[var(--fb-border)] dark:bg-[#1E2E4A]">
                      {user?.avatarUrl ? (
                        <img
                          src={user.avatarUrl}
                          alt={user.fullName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Avatar
                          name={user?.fullName || 'You'}
                          className="h-full w-full bg-[#243B61] text-white"
                        />
                      )}
                    </span>
                  )}
                </button>

                {/* Blue "+" badge at bottom-right */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openCreator('photo');
                  }}
                  aria-label="Add a story"
                  className="absolute bottom-0 right-0 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-[var(--fb-surface)] bg-[#0095F6] text-white shadow-sm transition-transform hover:scale-105 active:scale-90"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[3]" />
                </button>
              </div>
              <span className="mt-1.5 w-full truncate text-center text-[0.75rem] font-medium text-[var(--fb-ink)]">
                You
              </span>
            </div>

            {/* Friend & Community Story Circles */}
            {otherGroups.map((group) => {
              const queueIndex = allGroups.findIndex((g) => g.authorId === group.authorId);
              return (
                <button
                  key={group.authorId}
                  type="button"
                  onClick={() => openViewerAt(allGroups, Math.max(0, queueIndex))}
                  className="group flex w-[4.5rem] shrink-0 flex-col items-center transition-transform active:scale-95"
                >
                  <span
                    className={`flex h-[64px] w-[64px] items-center justify-center rounded-full p-[2.5px] ${
                      group.hasUnviewed
                        ? 'bg-gradient-to-tr from-[#FCAF45] via-[#E1306C] to-[#833AB4]'
                        : 'bg-[var(--fb-border)]'
                    }`}
                  >
                    <span className="flex h-full w-full items-center justify-center rounded-full bg-[var(--fb-surface)] p-[2px]">
                      <Avatar
                        src={group.author?.avatarUrl}
                        name={group.author?.fullName || 'Member'}
                        className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </span>
                  </span>
                  <span
                    className={`mt-1.5 w-full truncate text-center text-[0.75rem] ${
                      group.hasUnviewed
                        ? 'font-medium text-[var(--fb-ink)]'
                        : 'font-normal text-[var(--fb-ink-muted)]'
                    }`}
                  >
                    {group.author?.fullName || group.author?.username || 'Member'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Desktop < > scroll controls */}
          <button
            type="button"
            aria-label="Scroll stories left"
            tabIndex={canScrollLeft ? 0 : -1}
            onClick={() => scrollRail(-1)}
            className={`absolute left-1 top-[32px] z-20 hidden h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] bg-white/95 text-[#071330] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-white active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:border-white/[0.12] dark:bg-[#1E293B]/95 dark:text-[#F1F6FF] sm:flex ${
              canScrollLeft
                ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
                : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
            }`}
          >
            <ChevronLeft className="h-4 w-4 stroke-[2.4]" />
          </button>

          <button
            type="button"
            aria-label="Scroll stories right"
            tabIndex={canScrollRight ? 0 : -1}
            onClick={() => scrollRail(1)}
            className={`absolute right-1 top-[32px] z-20 hidden h-8 w-8 items-center justify-center rounded-full border border-black/[0.08] bg-white/95 text-[#071330] shadow-md transition-[opacity,transform] duration-200 ease-out hover:bg-white active:[transform:translate3d(0,-50%,0)_scale(0.94)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0866FF] dark:border-white/[0.12] dark:bg-[#1E293B]/95 dark:text-[#F1F6FF] sm:flex ${
              canScrollRight
                ? 'opacity-100 [transform:translate3d(0,-50%,0)_scale(1)]'
                : 'pointer-events-none opacity-0 [transform:translate3d(0,-50%,0)_scale(0.9)]'
            }`}
          >
            <ChevronRight className="h-4 w-4 stroke-[2.4]" />
          </button>
        </div>
      </Card>

      {/* Fullscreen Story Creator Studio (matches middle screen in reference) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create story"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={
              creatorMode === 'video'
                ? 'video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.ogv'
                : 'image/*,video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.ogv'
            }
            onChange={handleFileChange}
            className="hidden"
          />

          <div
            className="relative flex h-full w-full flex-col justify-between overflow-hidden transition-colors duration-200 sm:h-[88vh] sm:max-h-[820px] sm:max-w-[420px] sm:rounded-3xl sm:border sm:border-white/15 sm:shadow-2xl"
            style={{ backgroundColor: bgColor }}
          >
            {/* Full-bleed uploaded media preview */}
            {mediaUrl && mediaType === 'image' && (
              <img
                src={mediaUrl}
                alt="Story preview"
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            {mediaUrl && mediaType === 'video' && (
              <video
                src={mediaUrl}
                autoPlay
                loop
                muted
                playsInline
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}

            {/* Subtle top/bottom gradient scrims for crisp contrast */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/45 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/75 via-black/35 to-transparent" />

            {/* Top Studio Bar: Settings gear + Close on left, Privacy & Share arrow on right */}
            <div className="relative z-20 flex items-center justify-between px-3.5 pt-3.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowSettingsMenu((v) => !v)}
                  aria-label="Story privacy settings"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-black/25"
                >
                  <Settings className="h-6 w-6 drop-shadow" />
                </button>
                <button
                  type="button"
                  onClick={() => setPrivacy((p) => (p === 'friends' ? 'public' : 'friends'))}
                  className="inline-flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/45"
                >
                  {privacy === 'public' ? (
                    <Globe className="h-3.5 w-3.5" />
                  ) : (
                    <Users className="h-3.5 w-3.5" />
                  )}
                  <span>{privacy === 'public' ? 'Public' : 'Friends'}</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {canPublishStory && (
                  <button
                    type="button"
                    disabled={createMutation.isPending}
                    onClick={() => createMutation.mutate()}
                    aria-label="Share story"
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-[#071330] shadow-md transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-60"
                  >
                    {createMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <span>Share</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  aria-label="Close story creator"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-black/25"
                >
                  <X className="h-6 w-6 drop-shadow" />
                </button>
              </div>
            </div>

            {/* Settings Popover */}
            {showSettingsMenu && (
              <div className="absolute left-3.5 top-16 z-30 w-60 rounded-2xl border border-white/15 bg-[#111827]/95 p-3 text-white shadow-xl backdrop-blur-md">
                <p className="text-xs font-semibold uppercase tracking-wide text-white/65">
                  Who can see your story
                </p>
                <div className="mt-2 space-y-1">
                  {(
                    [
                      ['friends', 'Friends only', 'Visible to people connected with you'],
                      ['public', 'Public', 'Visible to everyone on the feed'],
                    ] as const
                  ).map(([val, title, desc]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setPrivacy(val);
                        setShowSettingsMenu(false);
                      }}
                      className={`flex w-full flex-col rounded-xl px-3 py-2 text-left transition-colors ${
                        privacy === val ? 'bg-[#0A66FF] text-white' : 'hover:bg-white/10'
                      }`}
                    >
                      <span className="text-sm font-semibold">{title}</span>
                      <span className="text-[0.75rem] text-white/75">{desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Center Canvas: Upload target, editable text overlay, or remove media pill */}
            <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
              {formErr && (
                <div className="mb-3 rounded-xl bg-red-600/90 px-3.5 py-2 text-xs font-semibold text-white shadow">
                  {formErr}
                </div>
              )}

              {uploadPct !== null && (
                <div className="mb-4 w-52 rounded-full bg-black/50 p-1.5 backdrop-blur-sm">
                  <div
                    className="h-2 rounded-full bg-white transition-all"
                    style={{ width: `${uploadPct}%` }}
                  />
                  <p className="mt-1 text-center text-[0.75rem] font-semibold text-white">
                    Uploading {uploadPct}%
                  </p>
                </div>
              )}

              {mediaUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setMediaUrl('');
                    setMediaType(creatorMode === 'text' ? 'text' : 'image');
                  }}
                  aria-label="Remove uploaded media"
                  className="absolute right-4 top-2 flex items-center gap-1 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/75"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}

              {showTextOverlayInput ? (
                <div className="w-full max-w-xs rounded-2xl bg-black/20 p-3 backdrop-blur-[2px]">
                  <textarea
                    ref={textInputRef}
                    value={textOverlay}
                    onChange={(e) => setTextOverlay(e.target.value)}
                    placeholder="Type something for your story..."
                    maxLength={200}
                    rows={3}
                    className="w-full resize-none bg-transparent text-center text-xl font-bold leading-snug text-white placeholder:text-white/65 focus:outline-none"
                  />
                </div>
              ) : !mediaUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="group flex flex-col items-center gap-3 rounded-3xl p-6 text-white/85 transition-transform active:scale-95"
                >
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-black/15 backdrop-blur-[2px] transition-colors group-hover:bg-black/25">
                    {creatorMode === 'video' ? (
                      <Video className="h-10 w-10 text-black/45 dark:text-white/75" />
                    ) : (
                      <Camera className="h-10 w-10 text-black/45 dark:text-white/75" />
                    )}
                  </div>
                  <span className="text-sm font-semibold text-white drop-shadow">
                    {creatorMode === 'video'
                      ? 'Tap to choose a video'
                      : 'Tap to add a photo or video'}
                  </span>
                </button>
              ) : null}
            </div>

            {/* Bottom Creator Toolbar (matching Screen 2) */}
            <div className="relative z-20 space-y-3 px-4 pb-5">
              {showCaptionInput && (
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Add a caption (optional)..."
                  maxLength={250}
                  className="w-full rounded-full border border-white/30 bg-black/40 px-4 py-2 text-sm text-white placeholder:text-white/65 backdrop-blur-md focus:border-white focus:outline-none"
                />
              )}

              {showColorRow && !mediaUrl && (
                <div className="flex items-center justify-center gap-2">
                  {STORY_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setBgColor(c)}
                      aria-label={`Select backdrop color ${c}`}
                      className={`h-6 w-6 rounded-full border-2 transition-transform ${
                        bgColor === c ? 'scale-115 border-white shadow' : 'border-white/40'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              )}

              {/* 5 Action Controls Row */}
              <div className="flex items-center justify-between px-2">
                {/* Gallery Upload */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Upload from gallery"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur-sm transition-colors hover:bg-black/40"
                >
                  <ImagePlus className="h-5 w-5" />
                </button>

                {/* Color Backdrop Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = (STORY_COLORS.indexOf(bgColor) + 1) % STORY_COLORS.length;
                    setBgColor(STORY_COLORS[nextIdx]);
                    setShowColorRow(true);
                  }}
                  aria-label="Change background color"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur-sm transition-colors hover:bg-black/40"
                >
                  <Palette className="h-5 w-5" />
                </button>

                {/* Primary Center Circular Shutter / Publish Button */}
                <button
                  type="button"
                  disabled={createMutation.isPending || uploadPct !== null}
                  onClick={handleCreatorPrimaryAction}
                  aria-label={canPublishStory ? 'Share story' : 'Add media or text'}
                  className="flex h-[70px] w-[70px] items-center justify-center rounded-full border-[4px] border-white/55 bg-transparent p-1 transition-transform active:scale-95 disabled:opacity-60"
                >
                  <span className="flex h-full w-full items-center justify-center rounded-full bg-white text-[#071330] shadow-lg">
                    {createMutation.isPending ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : canPublishStory ? (
                      <Send className="h-6 w-6 translate-x-[1px]" />
                    ) : null}
                  </span>
                </button>

                {/* Text Overlay Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    setShowTextOverlayInput((v) => !v);
                    setTimeout(() => textInputRef.current?.focus(), 0);
                  }}
                  aria-label="Add text overlay"
                  className={`flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-sm transition-colors ${
                    showTextOverlayInput
                      ? 'bg-white text-[#071330]'
                      : 'bg-black/25 text-white hover:bg-black/40'
                  }`}
                >
                  <Type className="h-5 w-5" />
                </button>

                {/* Caption Toggle */}
                <button
                  type="button"
                  onClick={() => setShowCaptionInput((v) => !v)}
                  aria-label="Add caption"
                  className={`flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-sm transition-colors ${
                    showCaptionInput
                      ? 'bg-white text-[#071330]'
                      : 'bg-black/25 text-white hover:bg-black/40'
                  }`}
                >
                  <MessageSquarePlus className="h-5 w-5" />
                </button>
              </div>

              {/* Bottom Mode Selector (TEXT / PHOTO / VIDEO) */}
              <div className="flex items-center justify-center gap-7 pt-1">
                {(
                  [
                    ['text', 'TEXT'],
                    ['photo', 'PHOTO'],
                    ['video', 'VIDEO'],
                  ] as const
                ).map(([modeKey, label]) => {
                  const active = creatorMode === modeKey;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      onClick={() => {
                        setCreatorMode(modeKey);
                        if (modeKey === 'text') {
                          setShowTextOverlayInput(true);
                          setShowColorRow(true);
                          setTimeout(() => textInputRef.current?.focus(), 0);
                        } else if (!mediaUrl) {
                          setShowTextOverlayInput(false);
                        }
                      }}
                      className={`relative pb-2 text-[0.75rem] font-bold tracking-[0.12em] transition-colors ${
                        active ? 'text-white' : 'text-white/60 hover:text-white/85'
                      }`}
                    >
                      <span>{label}</span>
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[4px] border-b-[5px] border-x-transparent border-b-white"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Story Viewer (matches right screen in reference) */}
      {activeStory && activeGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Story by ${activeStory.author?.fullName || 'Member'}`}
        >
          {/* Desktop Prev Arrow */}
          {hasPrevViewer && (
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous story"
              className="mr-3 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 sm:flex"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          {/* Story Frame */}
          <div
            className="relative flex h-full w-full flex-col justify-between overflow-hidden select-none sm:h-[88vh] sm:max-h-[820px] sm:max-w-[420px] sm:rounded-3xl sm:border sm:border-white/15 sm:shadow-2xl"
            style={{ backgroundColor: activeStory.bgColor || '#1F9FAF' }}
            onPointerDown={() => {
              pointerDownAtRef.current = Date.now();
              holdPausedRef.current = true;
              setIsPaused(true);
            }}
            onPointerUp={() => {
              holdPausedRef.current = false;
              setIsPaused(false);
            }}
            onPointerCancel={() => {
              holdPausedRef.current = false;
              setIsPaused(false);
            }}
          >
            {/* Fullscreen Story Media */}
            {activeStory.mediaUrl && activeStory.mediaType === 'image' && (
              <img
                src={activeStory.mediaUrl}
                alt={activeStory.caption || activeStory.author?.fullName || 'Story'}
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            {activeStory.mediaUrl && activeStory.mediaType === 'video' && (
              <video
                key={activeStory.id}
                src={activeStory.mediaUrl}
                autoPlay
                playsInline
                muted={isMuted}
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0) {
                    setVideoDurationMs(Math.min(30000, Math.max(3000, dur * 1000)));
                  }
                }}
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}

            {/* Contrast Scrims */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-28 bg-gradient-to-b from-black/60 via-black/25 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-40 bg-gradient-to-t from-black/75 via-black/35 to-transparent" />

            {/* Left & Right Tap Navigation Zones */}
            <button
              type="button"
              aria-label="Previous story"
              onClick={(e) => {
                e.stopPropagation();
                if (Date.now() - pointerDownAtRef.current > 240) return;
                goPrev();
              }}
              className="absolute bottom-24 left-0 top-20 z-10 w-[30%] cursor-pointer bg-transparent focus:outline-none"
            />
            <button
              type="button"
              aria-label="Next story"
              onClick={(e) => {
                e.stopPropagation();
                if (Date.now() - pointerDownAtRef.current > 240) return;
                goNext();
              }}
              className="absolute bottom-24 right-0 top-20 z-10 w-[70%] cursor-pointer bg-transparent focus:outline-none"
            />

            {/* Top Segmented Progress Bars + Author Header */}
            <div
              className="relative z-20 px-3.5 pt-3"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="mb-2.5 flex gap-1">
                {activeGroup.stories.map((s, idx) => {
                  const widthPct =
                    idx < storyIdx ? 100 : idx === storyIdx ? Math.min(100, progressPct) : 0;
                  return (
                    <div
                      key={s.id}
                      className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/35"
                    >
                      <div
                        className="h-full rounded-full bg-white"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (activeStory.author?.username) {
                      closeViewer();
                      navigate('profile', { username: activeStory.author.username });
                    }
                  }}
                  className="flex min-w-0 items-center gap-2.5 text-left"
                >
                  <Avatar
                    src={activeStory.author?.avatarUrl}
                    name={activeStory.author?.fullName || 'Member'}
                    size="sm"
                    className="h-8 w-8 ring-1 ring-white/40"
                  />
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="truncate text-[0.875rem] font-semibold text-white drop-shadow">
                      {activeStory.author?.fullName}
                    </span>
                    <span className="shrink-0 text-[0.75rem] font-medium text-white/80 drop-shadow">
                      {formatRelativeTime(activeStory.createdAt)}
                    </span>
                  </div>
                </button>

                <div className="flex items-center gap-1">
                  {activeStory.mediaType === 'video' && (
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-black/30 text-white hover:bg-black/50"
                    >
                      {isMuted ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                  )}

                  {user && activeStory.authorId === user.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowViewers((v) => !v)}
                        aria-label="View story viewers"
                        className="flex h-9 items-center gap-1 rounded-full bg-black/35 px-2.5 text-xs font-semibold text-white hover:bg-black/55"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span className="font-mono-tabular">{activeStory.viewCount}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMutation.mutate(activeStory.id)}
                        aria-label="Delete story"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-white hover:bg-[#E41E3F]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={closeViewer}
                    aria-label="Close story viewer"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-black/30 text-white hover:bg-black/55"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Center Text Overlay (when text story or photo+overlay) */}
            <div className="pointer-events-none relative z-10 flex flex-1 items-center justify-center px-7 text-center">
              {activeStory.textOverlay && (
                <p className="text-2xl font-bold leading-snug text-white drop-shadow-lg">
                  {activeStory.textOverlay}
                </p>
              )}
            </div>

            {/* Bottom Caption, Viewers Drawer, or Send Message Reply Bar */}
            <div
              className="relative z-20 space-y-2.5 px-3.5 pb-4"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {activeStory.caption && (
                <p className="px-1 text-center text-[0.875rem] font-medium text-white drop-shadow">
                  {activeStory.caption}
                </p>
              )}

              {showViewers && user && activeStory.authorId === user.id && (
                <div className="max-h-44 overflow-y-auto rounded-2xl border border-white/15 bg-black/75 p-3 text-white backdrop-blur-md">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-white/85">
                      Viewers ({activeStory.viewCount})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowViewers(false)}
                      className="text-xs text-white/70 hover:text-white"
                    >
                      Close
                    </button>
                  </div>
                  {viewersQuery.isLoading ? (
                    <p className="text-xs text-white/65">Loading viewers...</p>
                  ) : !viewersQuery.data?.viewers.length ? (
                    <p className="text-xs text-white/65">No views yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {viewersQuery.data.viewers.map((v, idx) => {
                        const viewerUser = v.user ?? {
                          id: v.id ?? idx,
                          fullName: v.fullName || 'Member',
                          avatarUrl: v.avatarUrl || '',
                        };
                        return (
                          <div
                            key={`${viewerUser.id}-${idx}`}
                            className="flex items-center justify-between py-0.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <Avatar
                                src={viewerUser.avatarUrl}
                                name={viewerUser.fullName}
                                size="xs"
                              />
                              <span className="font-medium text-white">{viewerUser.fullName}</span>
                            </div>
                            {v.viewedAt && (
                              <span className="text-[0.75rem] text-white/60">
                                {formatRelativeTime(v.viewedAt)}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Bottom bar matching right screen in reference */}
              {user && activeStory.authorId === user.id ? (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowViewers((v) => !v)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full border border-white/35 bg-black/35 py-2.5 text-sm font-semibold text-white backdrop-blur-sm hover:bg-black/50"
                  >
                    <Eye className="h-4 w-4" />
                    <span>Seen by {activeStory.viewCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeViewer();
                      openCreator('photo');
                    }}
                    className="flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-[#071330] shadow transition-transform active:scale-95"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleReplySubmit} className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      closeViewer();
                      openCreator('photo');
                    }}
                    aria-label="Add your own story"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/40 bg-black/30 text-white backdrop-blur-sm transition-colors hover:bg-black/50"
                  >
                    <Camera className="h-5 w-5" />
                  </button>

                  <div className="flex flex-1 items-center rounded-full border border-white/45 bg-black/25 px-4 py-1.5 backdrop-blur-sm focus-within:border-white">
                    <input
                      type="text"
                      value={replyText}
                      onFocus={() => setReplyFocused(true)}
                      onBlur={() => setReplyFocused(false)}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Send Message"
                      maxLength={300}
                      className="w-full bg-transparent py-1 text-sm text-white placeholder:text-white/75 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={replyMutation.isPending || !replyText.trim()}
                    aria-label="Send story reply"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition-transform hover:scale-105 active:scale-90 disabled:opacity-50"
                  >
                    {replyMutation.isPending ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Send className="h-5 w-5" />
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Desktop Next Arrow */}
          {hasNextViewer && (
            <button
              type="button"
              onClick={goNext}
              aria-label="Next story"
              className="ml-3 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 sm:flex"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>
      )}
    </>
  );
}
