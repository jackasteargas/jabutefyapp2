import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Camera,
  Captions,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Crop,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Globe,
  Hash,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Music,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  SlidersHorizontal,
  Smile,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, uploadMediaWithProgress } from '../lib/api';
import { AiMediaBlockedAlert, type AiBlockedInfo } from './AiMediaBlockedAlert';
import { VIDEOS_FEED_QUERY_KEY, fetchVideosFeed } from '../lib/routePrefetch';
import { consumePendingCreateFiles } from '../lib/createHandoff';
import {
  IMAGE_FILTER_CSS,
  prepareImageForUpload,
  processImageFileWithMeta,
  type ImageCropPreset,
  type ImageFilterPreset,
} from '../lib/imageEdit';
import { triggerHapticSuccess } from '../lib/haptics';
import { formatBytes } from '../lib/offlineDownloads';
import { detectVideoFormat } from '../lib/videoFormat';
import {
  captureVideoFrameFile,
  extractVideoFilmstrip,
  type VideoFilmstripFrame,
} from '../lib/videoThumbnail';
import { useAppStore, type CreateMode } from '../store/useAppStore';
import type { PostItem, SubtitleTrackItem } from './PostCard';
import { Avatar, WatchVideoIcon, formatRelativeTime } from './ui/Primitives';
import { HashtagTextarea, RichText, extractFirstHttpUrl } from './ui/RichText';

type Audience = 'public' | 'friends' | 'only_me';
type OptionalPanel = 'hashtags' | 'feeling' | 'location' | 'link' | 'subtitles' | 'sounds' | null;

interface DraftMediaItem {
  id: string;
  mediaId?: number;
  url?: string;
  localUrl?: string;
  thumbnailUrl?: string;
  mediaType: 'image' | 'video';
  caption?: string;
  ratioLabel?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  blurDataUrl?: string;
  sizeBytes?: number;
  fileName?: string;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  error?: string;
  rawFile?: File;
  rotateDeg?: number;
  flipX?: boolean;
  filter?: ImageFilterPreset;
  crop?: ImageCropPreset;
  focusX?: number;
  focusY?: number;
  zoom?: number;
  draftRotateDeg?: number;
  draftFlipX?: boolean;
  draftFilter?: ImageFilterPreset;
  draftCrop?: ImageCropPreset;
  draftFocusX?: number;
  draftFocusY?: number;
  draftZoom?: number;
  editingOpen?: boolean;
  captionOpen?: boolean;
  processing?: boolean;
}

interface StoredDraft {
  savedAt: string;
  mode: CreateMode;
  title: string;
  content: string;
  soundName: string;
  audience: Audience;
  feeling: string;
  location: string;
  linkUrl: string;
  linkTitle: string;
  allowDownloads: boolean;
  subtitles: SubtitleTrackItem[];
  media: Array<{
    mediaId: number;
    url: string;
    thumbnailUrl?: string;
    mediaType: 'image' | 'video';
    caption?: string;
    ratioLabel?: string;
    durationSec?: number;
    width?: number;
    height?: number;
    blurDataUrl?: string;
    sizeBytes?: number;
    fileName?: string;
  }>;
}

const IMAGE_FILTERS: Array<{ id: ImageFilterPreset; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'matte', label: 'Matte' },
  { id: 'cinema', label: 'Cinema' },
  { id: 'bw', label: 'B&W' },
];

const CROP_PRESETS: Array<{ id: ImageCropPreset; label: string; aspectClass: string }> = [
  { id: 'original', label: 'Original', aspectClass: '' },
  { id: '1:1', label: '1:1', aspectClass: 'aspect-square' },
  { id: '4:5', label: '4:5', aspectClass: 'aspect-[4/5]' },
  { id: '16:9', label: '16:9', aspectClass: 'aspect-video' },
];

const FEELINGS = [
  'happy',
  'grateful',
  'inspired',
  'celebrating',
  'relaxed',
  'traveling',
  'focused',
  'listening to music',
  'working out',
  'creating',
];

const STARTER_HASHTAGS = ['daily', 'travel', 'music', 'food', 'fitness', 'photography', 'comedy', 'vlog'];
const MAX_MEDIA_ITEMS = 10;
const MAX_FILE_BYTES = 150 * 1024 * 1024;

function formatClock(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function getDraftKey(userId: number): string {
  return `jabutefy_create_draft_${userId}`;
}

function loadStoredDraft(userId: number): StoredDraft | null {
  try {
    const raw = localStorage.getItem(getDraftKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft;
    if (!parsed || typeof parsed !== 'object') return null;
    const hasAnything =
      Boolean(parsed.title?.trim()) ||
      Boolean(parsed.content?.trim()) ||
      Boolean(parsed.linkUrl?.trim()) ||
      (Array.isArray(parsed.media) && parsed.media.length > 0);
    return hasAnything ? parsed : null;
  } catch {
    return null;
  }
}

function makeItemId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function CreateView() {
  const user = useAppStore((s) => s.user);
  const ctx = useAppStore((s) => s.createContext);
  const prevCreateRoute = useAppStore((s) => s.prevCreateRoute);
  const navigate = useAppStore((s) => s.navigate);
  const closeCreate = useAppStore((s) => s.closeCreate);
  const pushToast = useAppStore((s) => s.pushToast);
  const queryClient = useQueryClient();

  const isScopedSpace = Boolean(ctx.eventId);

  const [mode, setMode] = useState<CreateMode>(isScopedSpace ? 'post' : ctx.mode || 'post');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [soundName, setSoundName] = useState(ctx.presetSound || '');
  const [audience, setAudience] = useState<Audience>('public');
  const [feeling, setFeeling] = useState('');
  const [location, setLocation] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkDescription, setLinkDescription] = useState('');
  const [linkImage, setLinkImage] = useState('');
  const [linkPreviewLoading, setLinkPreviewLoading] = useState(false);
  const [dismissedPreviewUrl, setDismissedPreviewUrl] = useState('');
  const [allowDownloads, setAllowDownloads] = useState(true);
  const [subtitles, setSubtitles] = useState<SubtitleTrackItem[]>([]);
  const [subtitleUploading, setSubtitleUploading] = useState(false);
  const [media, setMedia] = useState<DraftMediaItem[]>([]);
  const [customTag, setCustomTag] = useState('');
  const [activePanel, setActivePanel] = useState<OptionalPanel>(ctx.initialPanel ?? null);
  const [moreOpen, setMoreOpen] = useState(Boolean(ctx.initialPanel));
  const [previewMode, setPreviewMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aiBlocked, setAiBlocked] = useState<AiBlockedInfo | null>(null);
  const [aiReviewNotice, setAiReviewNotice] = useState<string | null>(null);
  const [draftSavedNotice, setDraftSavedNotice] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [savedDraft, setSavedDraft] = useState<StoredDraft | null>(null);

  // Auto-generated thumbnail frame strip for the primary video/reel
  const [filmstrip, setFilmstrip] = useState<VideoFilmstripFrame[]>([]);
  const [filmstripLoading, setFilmstripLoading] = useState(false);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState<number | null>(null);
  const [thumbUploading, setThumbUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const localUrlsRef = useRef<Set<string>>(new Set());
  const filmstripRef = useRef<VideoFilmstripFrame[]>([]);
  const initializedRef = useRef(false);

  // Auto-detect pasted/typed URL in post text (when no media attached) or fetch metadata for explicit linkUrl
  useEffect(() => {
    if (mode !== 'post') return;
    const explicit = linkUrl.trim();
    if (!explicit && media.length === 0) {
      const detected = extractFirstHttpUrl(content);
      if (detected && detected !== dismissedPreviewUrl) {
        const timer = window.setTimeout(() => {
          setLinkUrl(detected);
        }, 450);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    if (!explicit || !/^https?:\/\//i.test(explicit)) return;

    let cancelled = false;
    setLinkPreviewLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{
          preview?: {
            url: string;
            title: string;
            description: string;
            image: string;
          };
        }>(`/api/links/preview?url=${encodeURIComponent(explicit)}`);
        if (!cancelled && res.preview) {
          setLinkTitle((prev) => prev.trim() || res.preview!.title || '');
          setLinkDescription(res.preview.description || '');
          setLinkImage(res.preview.image || '');
        }
      } catch {
        // Non-fatal link preview fallback
      } finally {
        if (!cancelled) setLinkPreviewLoading(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, content, linkUrl, media.length, dismissedPreviewUrl]);

  const clearFilmstrip = useCallback(() => {
    filmstripRef.current.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    filmstripRef.current = [];
    setFilmstrip([]);
    setSelectedFrameIdx(null);
    setFilmstripLoading(false);
  }, []);

  const registerLocalUrl = (url: string) => {
    localUrlsRef.current.add(url);
    return url;
  };

  const revokeLocalUrl = (url?: string) => {
    if (!url) return;
    if (localUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      localUrlsRef.current.delete(url);
    }
  };

  // Cleanup blob URLs and abort in-flight uploads on unmount
  useEffect(() => {
    return () => {
      controllersRef.current.forEach((ctrl) => ctrl.abort());
      controllersRef.current.clear();
      localUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      localUrlsRef.current.clear();
      filmstripRef.current.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      filmstripRef.current = [];
    };
  }, []);

  // Load trending hashtags for inline autocomplete
  const trendingQuery = useQuery({
    queryKey: ['trending-hashtags'],
    queryFn: () =>
      apiFetch<{ hashtags: Array<{ tag: string; count: number }> }>('/api/hashtags/trending'),
    staleTime: 60_000,
  });

  // Load existing reel sounds for the Reel sound picker
  const reelFeedQuery = useQuery({
    queryKey: VIDEOS_FEED_QUERY_KEY,
    queryFn: () => fetchVideosFeed<PostItem>(),
    enabled: mode === 'reel',
    staleTime: 60_000,
  });

  const existingSounds = useMemo(() => {
    const out: Array<{ title: string; creator: string }> = [];
    const seen = new Set<string>();
    for (const p of reelFeedQuery.data?.posts || []) {
      const label =
        !p.linkUrl && p.linkTitle?.trim()
          ? p.linkTitle.trim()
          : `Original sound - ${p.author.fullName}`;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ title: label, creator: p.author.fullName });
      }
      if (out.length >= 12) break;
    }
    return out;
  }, [reelFeedQuery.data?.posts]);

  const generateFilmstripForFile = useCallback(
    async (file: File) => {
      clearFilmstrip();
      setFilmstripLoading(true);
      const frames = await extractVideoFilmstrip(file, 5);
      filmstripRef.current = frames;
      setFilmstrip(frames);
      setFilmstripLoading(false);
    },
    [clearFilmstrip]
  );

  const uploadSingleItem = useCallback(async (id: string, file: File) => {
    const prevCtrl = controllersRef.current.get(id);
    if (prevCtrl) prevCtrl.abort();
    const ctrl = new AbortController();
    controllersRef.current.set(id, ctrl);

    setMedia((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, status: 'uploading', progress: 2, error: undefined } : m
      )
    );

    try {
      const res = await uploadMediaWithProgress(
        file,
        (pct) => {
          setMedia((prev) => prev.map((m) => (m.id === id ? { ...m, progress: pct } : m)));
        },
        ctrl.signal,
        { purpose: 'post' }
      );
      controllersRef.current.delete(id);
      if (res.processingStatus === 'pending_review') {
        setAiReviewNotice(
          'Your media is being held for a quick authenticity review before appearing in public feeds.'
        );
      }
      setMedia((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                mediaId: res.id,
                url: res.url,
                mediaType: res.kind === 'video' ? 'video' : 'image',
                status: 'ready',
                progress: 100,
                error: undefined,
              }
            : m
        )
      );
    } catch (err: any) {
      controllersRef.current.delete(id);
      if (err?.name === 'AbortError') return;
      if (err instanceof ApiError && err.code === 'AI_MEDIA_BLOCKED') {
        setAiBlocked({
          scanId: err.data?.scanId ?? null,
          confidence: err.data?.confidence,
          summary: err.data?.summary,
          message: err.message,
        });
      }
      setMedia((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                status: 'error',
                progress: 0,
                error: err?.message || 'Upload failed',
              }
            : m
        )
      );
    }
  }, []);

  const addFiles = useCallback(
    async (incoming: File[], targetMode?: CreateMode) => {
      const effectiveMode = targetMode ?? mode;
      const valid = incoming.filter((f) => {
        const isImg = f.type.startsWith('image/');
        const isVid =
          f.type.startsWith('video/') ||
          /\.(mp4|mov|webm|m4v|3gp|3g2|mkv|ogv)$/i.test(f.name || '');
        if (effectiveMode === 'video' || effectiveMode === 'reel') return isVid;
        return isImg || isVid;
      });

      if (valid.length === 0) {
        setErrorMsg(
          effectiveMode === 'post'
            ? 'Please choose a photo or video file.'
            : 'Please select a video file (MP4, MOV, or WebM).'
        );
        return;
      }

      const oversized = valid.find((f) => f.size > MAX_FILE_BYTES);
      if (oversized) {
        setErrorMsg(`${oversized.name} exceeds the 150 MB upload limit.`);
        return;
      }

      setErrorMsg(null);
      setSavedDraft(null);

      // Single-video replacement behavior for Video & Reel modes
      if (effectiveMode === 'video' || effectiveMode === 'reel') {
        const file = valid[0];
        controllersRef.current.forEach((c) => c.abort());
        controllersRef.current.clear();
        setMedia((prev) => {
          prev.forEach((item) => revokeLocalUrl(item.localUrl));
          return [];
        });

        const id = makeItemId();
        const localUrl = registerLocalUrl(URL.createObjectURL(file));
        const detected = await detectVideoFormat(file);

        if (!isScopedSpace && detected && !ctx.presetSound) {
          setMode(detected.format);
        }

        const nextCaption =
          !isScopedSpace && detected && !ctx.presetSound ? detected.format : effectiveMode;

        const newItem: DraftMediaItem = {
          id,
          localUrl,
          mediaType: 'video',
          caption: nextCaption,
          ratioLabel: detected?.ratioLabel,
          durationSec: detected?.durationSec,
          width: detected?.width,
          height: detected?.height,
          sizeBytes: file.size,
          fileName: file.name,
          status: 'uploading',
          progress: 0,
          rawFile: file,
        };
        setMedia([newItem]);
        void generateFilmstripForFile(file);
        void uploadSingleItem(id, file);
        return;
      }

      // Post mode: multi-photo / video attachment up to MAX_MEDIA_ITEMS
      const remainingSlots = Math.max(0, MAX_MEDIA_ITEMS - media.length);
      if (remainingSlots === 0) {
        setErrorMsg(`You can attach up to ${MAX_MEDIA_ITEMS} items in a single post.`);
        return;
      }

      const slice = valid.slice(0, remainingSlots);
      const prepared: Array<{ item: DraftMediaItem; file: File }> = [];
      for (const file of slice) {
        const isVideo =
          file.type.startsWith('video/') ||
          /\.(mp4|mov|webm|m4v|3gp|3g2|mkv|ogv)$/i.test(file.name || '');
        const id = makeItemId();
        if (isVideo) {
          const localUrl = registerLocalUrl(URL.createObjectURL(file));
          const detected = await detectVideoFormat(file);
          prepared.push({
            file,
            item: {
              id,
              localUrl,
              mediaType: 'video',
              caption: detected?.format || 'video',
              ratioLabel: detected?.ratioLabel,
              durationSec: detected?.durationSec,
              width: detected?.width,
              height: detected?.height,
              sizeBytes: file.size,
              fileName: file.name,
              status: 'uploading',
              progress: 0,
              rawFile: file,
            },
          });
        } else {
          const optimized = await prepareImageForUpload(file);
          const localUrl = registerLocalUrl(URL.createObjectURL(optimized.file));
          prepared.push({
            file: optimized.file,
            item: {
              id,
              localUrl,
              mediaType: 'image',
              caption: '',
              width: optimized.width,
              height: optimized.height,
              blurDataUrl: optimized.blurDataUrl,
              sizeBytes: optimized.file.size,
              fileName: optimized.file.name,
              status: 'uploading',
              progress: 0,
              rawFile: file,
              rotateDeg: 0,
              flipX: false,
              filter: 'original',
              crop: 'original',
              focusX: 50,
              focusY: 50,
              zoom: 1,
              draftRotateDeg: 0,
              draftFlipX: false,
              draftFilter: 'original',
              draftCrop: 'original',
              draftFocusX: 50,
              draftFocusY: 50,
              draftZoom: 1,
            },
          });
        }
      }

      setMedia((prev) => [...prev, ...prepared.map((p) => p.item)]);
      for (const entry of prepared) {
        void uploadSingleItem(entry.item.id, entry.file);
      }
    },
    [mode, media.length, isScopedSpace, ctx.presetSound, generateFilmstripForFile, uploadSingleItem]
  );

  // Consume any files handed off from the feed bar OR check for a saved draft on initial mount
  useEffect(() => {
    if (initializedRef.current || !user) return;
    initializedRef.current = true;

    const handedFiles = consumePendingCreateFiles();
    if (handedFiles.length > 0) {
      void addFiles(handedFiles, isScopedSpace ? 'post' : ctx.mode || 'post');
      return;
    }

    if (!isScopedSpace && !ctx.presetSound) {
      const existing = loadStoredDraft(user.id);
      if (existing) setSavedDraft(existing);
    }
  }, [user, addFiles, isScopedSpace, ctx.mode, ctx.presetSound]);

  // Paste images straight from clipboard anywhere on the upload page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (files.length === 0) return;
      if (mode === 'post' && files.some((f) => f.type.startsWith('image/'))) {
        e.preventDefault();
        void addFiles(files, 'post');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [mode, addFiles]);

  const removeMediaItem = (id: string) => {
    const ctrl = controllersRef.current.get(id);
    if (ctrl) {
      ctrl.abort();
      controllersRef.current.delete(id);
    }
    setMedia((prev) => {
      const target = prev.find((m) => m.id === id);
      if (target) {
        revokeLocalUrl(target.localUrl);
        if (target.mediaType === 'video' && (mode === 'video' || mode === 'reel')) {
          clearFilmstrip();
        }
      }
      return prev.filter((m) => m.id !== id);
    });
  };

  const moveMediaItem = (idx: number, delta: -1 | 1) => {
    setMedia((prev) => {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleModeSwitch = (nextMode: CreateMode) => {
    if (nextMode === mode) return;
    setErrorMsg(null);
    setMode(nextMode);
    if (nextMode === 'video' || nextMode === 'reel') {
      // Keep the first video if one is already attached; drop photos only when leaving Post mode preview
      const firstVid = media.find((m) => m.mediaType === 'video');
      if (firstVid) {
        setMedia([{ ...firstVid, caption: nextMode }]);
        if (firstVid.rawFile && filmstrip.length === 0) {
          void generateFilmstripForFile(firstVid.rawFile);
        }
      } else {
        clearFilmstrip();
        setMedia([]);
      }
    }
  };

  const uploadCoverFile = async (targetId: string, file: File, frameIdx: number | null = null) => {
    setThumbUploading(true);
    setErrorMsg(null);
    try {
      const up = await uploadMediaWithProgress(file);
      setMedia((prev) => prev.map((m) => (m.id === targetId ? { ...m, thumbnailUrl: up.url } : m)));
      setSelectedFrameIdx(frameIdx);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save cover image.');
    } finally {
      setThumbUploading(false);
    }
  };

  const handleCapturePausedFrame = async (targetId: string, videoEl: HTMLVideoElement | null) => {
    if (!videoEl) return;
    const frame = await captureVideoFrameFile(videoEl, `cover-${Date.now()}.jpg`);
    if (!frame) {
      setErrorMsg('Play or scrub the video briefly before capturing a cover frame.');
      return;
    }
    await uploadCoverFile(targetId, frame, null);
  };

  const applyPhotoEdits = async (id: string) => {
    const target = media.find((m) => m.id === id);
    if (!target || target.mediaType !== 'image' || !target.rawFile) return;

    const nextRotate = target.draftRotateDeg ?? target.rotateDeg ?? 0;
    const nextFlipX = target.draftFlipX ?? target.flipX ?? false;
    const nextFilter = target.draftFilter ?? target.filter ?? 'original';
    const nextCrop = target.draftCrop ?? target.crop ?? 'original';
    const nextFocusX = Math.max(0, Math.min(100, target.draftFocusX ?? target.focusX ?? 50));
    const nextFocusY = Math.max(0, Math.min(100, target.draftFocusY ?? target.focusY ?? 50));
    const nextZoom = Math.max(1, Math.min(2.5, target.draftZoom ?? target.zoom ?? 1));

    const pixelChanged =
      nextRotate !== (target.rotateDeg ?? 0) ||
      nextFlipX !== (target.flipX ?? false) ||
      nextFilter !== (target.filter ?? 'original');

    // Non-destructive framing-only edit: keep full original image untouched, no re-upload needed!
    if (!pixelChanged) {
      setMedia((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                crop: nextCrop,
                focusX: nextFocusX,
                focusY: nextFocusY,
                zoom: nextZoom,
                editingOpen: false,
                processing: false,
              }
            : m
        )
      );
      return;
    }

    setMedia((prev) => prev.map((m) => (m.id === id ? { ...m, processing: true } : m)));
    setErrorMsg(null);
    try {
      const processed = await processImageFileWithMeta(target.rawFile, {
        rotateDeg: nextRotate,
        flipX: nextFlipX,
        filter: nextFilter,
        crop: 'original',
      });
      const res = await uploadMediaWithProgress(processed.file);
      const nextLocalUrl = registerLocalUrl(URL.createObjectURL(processed.file));
      revokeLocalUrl(target.localUrl);
      setMedia((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                mediaId: res.id,
                url: res.url,
                localUrl: nextLocalUrl,
                width: processed.width,
                height: processed.height,
                blurDataUrl: processed.blurDataUrl,
                rotateDeg: nextRotate,
                flipX: nextFlipX,
                filter: nextFilter,
                crop: nextCrop,
                focusX: nextFocusX,
                focusY: nextFocusY,
                zoom: nextZoom,
                editingOpen: false,
                processing: false,
                status: 'ready',
                progress: 100,
              }
            : m
        )
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not apply photo edit.');
      setMedia((prev) => prev.map((m) => (m.id === id ? { ...m, processing: false } : m)));
    }
  };

  // Inline live #hashtag autocomplete when typing a token at the end of content
  const activeHashMatch = content.match(/(?:^|\s)#([\p{L}\p{N}_]{1,30})$/u);
  const activeHashQuery = activeHashMatch ? activeHashMatch[1].toLowerCase() : null;

  const allSuggestedTags = useMemo(
    () =>
      Array.from(
        new Set([
          ...(trendingQuery.data?.hashtags || []).map((h) => h.tag.toLowerCase()),
          ...STARTER_HASHTAGS,
        ])
      ),
    [trendingQuery.data?.hashtags]
  );

  const inlineAutocompleteTags = useMemo(() => {
    if (!activeHashQuery) return [];
    return allSuggestedTags
      .filter((t) => t.startsWith(activeHashQuery) && t !== activeHashQuery)
      .slice(0, 6);
  }, [activeHashQuery, allSuggestedTags]);

  const completeInlineHashtag = (tag: string) => {
    setContent((prev) => prev.replace(/#[\p{L}\p{N}_]{1,30}$/u, `#${tag} `));
  };

  const insertHashtag = (rawTag: string) => {
    const clean = rawTag.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (!clean) return;
    setContent((prev) => {
      if (new RegExp(`(^|\\s)#${clean}\\b`, 'i').test(prev)) return prev;
      const sep = prev.length === 0 || /\s$/.test(prev) ? '' : ' ';
      return `${prev}${sep}#${clean} `;
    });
  };

  const hasUploading = media.some((m) => m.status === 'uploading' || m.processing);
  const readyMedia = media.filter((m) => m.status === 'ready' && Boolean(m.url));
  const primaryVideo = mode === 'video' || mode === 'reel' ? media[0] : undefined;

  const hasUnsavedWork =
    Boolean(title.trim()) ||
    Boolean(content.trim()) ||
    Boolean(location.trim()) ||
    Boolean(linkUrl.trim()) ||
    Boolean(feeling) ||
    media.length > 0;

  const canPublish = useMemo(() => {
    if (hasUploading || thumbUploading || subtitleUploading) return false;
    if (media.some((m) => m.status === 'error')) return false;
    if (mode === 'video' || mode === 'reel') {
      return readyMedia.length > 0 && readyMedia[0].mediaType === 'video';
    }
    return (
      Boolean(content.trim()) ||
      readyMedia.length > 0 ||
      Boolean(linkUrl.trim()) ||
      Boolean(feeling)
    );
  }, [hasUploading, thumbUploading, subtitleUploading, media, mode, readyMedia, content, linkUrl, feeling]);

  const saveDraftToStorage = () => {
    if (!user) return;
    const payload: StoredDraft = {
      savedAt: new Date().toISOString(),
      mode,
      title,
      content,
      soundName,
      audience,
      feeling,
      location,
      linkUrl,
      linkTitle,
      allowDownloads,
      subtitles,
      media: readyMedia
        .filter((m) => typeof m.mediaId === 'number' && Boolean(m.url))
        .map((m) => ({
          mediaId: m.mediaId!,
          url: m.url!,
          thumbnailUrl: m.thumbnailUrl,
          mediaType: m.mediaType,
          caption: m.caption,
          ratioLabel: m.ratioLabel,
          durationSec: m.durationSec,
          width: m.width,
          height: m.height,
          blurDataUrl: m.blurDataUrl,
          sizeBytes: m.sizeBytes,
          fileName: m.fileName,
        })),
    };
    try {
      localStorage.setItem(getDraftKey(user.id), JSON.stringify(payload));
      setDraftSavedNotice(true);
      window.setTimeout(() => setDraftSavedNotice(false), 2000);
    } catch {
      setErrorMsg('Could not save draft in browser storage.');
    }
    void apiFetch('/api/drafts', {
      method: 'PUT',
      body: JSON.stringify({
        mode: payload.mode,
        title: payload.title,
        content: payload.content,
        audience: payload.audience,
        location: payload.location,
        feeling: payload.feeling,
        linkUrl: payload.linkUrl,
        mediaJson: JSON.stringify(payload.media || []),
      }),
    }).catch(() => {});
  };

  const clearSavedDraft = () => {
    if (!user) return;
    try {
      localStorage.removeItem(getDraftKey(user.id));
    } catch {
      // ignore storage failures
    }
    setSavedDraft(null);
    void apiFetch(`/api/drafts?mode=${encodeURIComponent(mode)}`, {
      method: 'DELETE',
    }).catch(() => {});
  };

  const restoreDraft = (draft: StoredDraft) => {
    setMode(isScopedSpace ? 'post' : draft.mode || 'post');
    setTitle(draft.title || '');
    setContent(draft.content || '');
    setSoundName(draft.soundName || '');
    setAudience(draft.audience || 'public');
    setFeeling(draft.feeling || '');
    setLocation(draft.location || '');
    setLinkUrl(draft.linkUrl || '');
    setLinkTitle(draft.linkTitle || '');
    setLinkDescription('');
    setLinkImage('');
    setAllowDownloads(draft.allowDownloads ?? true);
    setSubtitles(draft.subtitles || []);
    setMedia(
      (draft.media || []).map((m) => ({
        ...m,
        id: makeItemId(),
        status: 'ready',
        progress: 100,
      }))
    );
    setSavedDraft(null);
  };

  const publishMutation = useMutation({
    mutationFn: () => {
      if (mode === 'video' || mode === 'reel') {
        const vid = readyMedia[0];
        if (!vid || !vid.url) throw new Error('Please choose a video first.');
        const trimmedCaption = content.trim();
        const trimmedTitle = title.trim();
        const combinedContent =
          mode === 'video' && trimmedTitle
            ? trimmedCaption
              ? `${trimmedTitle}\n${trimmedCaption}`
              : trimmedTitle
            : trimmedCaption || trimmedTitle;

        return apiFetch('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            content: combinedContent,
            audience,
            location: location.trim(),
            linkTitle: mode === 'reel' ? soundName.trim() : '',
            media: [
              {
                mediaId: vid.mediaId,
                url: vid.url,
                thumbnailUrl: vid.thumbnailUrl || '',
                mediaType: 'video',
                caption: mode,
                durationSec: vid.durationSec || 0,
                width: vid.width || 0,
                height: vid.height || 0,
                allowDownloads,
                subtitles,
              },
            ],
          }),
        });
      }

      const trimmed = content.trim();
      const finalContent = feeling
        ? trimmed
          ? `${trimmed}\n— feeling ${feeling}`
          : `Feeling ${feeling}`
        : trimmed;

      if (linkUrl.trim() && !/^https?:\/\//i.test(linkUrl.trim())) {
        throw new Error('Link URL must start with http:// or https://');
      }

      return apiFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: finalContent,
          audience,
          location: location.trim(),
          linkUrl: linkUrl.trim(),
          linkTitle: linkTitle.trim(),
          linkDescription: linkDescription.trim(),
          linkImage: linkImage.trim(),
          eventId: ctx.eventId ?? null,
          media: readyMedia.map((m) => ({
            mediaId: m.mediaId,
            url: m.url!,
            thumbnailUrl: m.thumbnailUrl || '',
            mediaType: m.mediaType,
            caption: m.caption || '',
            durationSec: m.durationSec || 0,
            width: m.width || 0,
            height: m.height || 0,
            blurDataUrl: m.blurDataUrl || '',
            framing:
              m.mediaType === 'image'
                ? {
                    crop: m.crop || 'original',
                    focusX: Math.round((m.focusX ?? 50) * 10) / 10,
                    focusY: Math.round((m.focusY ?? 50) * 10) / 10,
                    zoom: Math.round((m.zoom ?? 1) * 100) / 100,
                  }
                : null,
            allowDownloads: m.mediaType === 'video' ? allowDownloads : true,
          })),
        }),
      });
    },
    onSuccess: () => {
      triggerHapticSuccess();
      if (user) {
        try {
          localStorage.removeItem(getDraftKey(user.id));
        } catch {
          // ignore
        }
        void apiFetch(`/api/drafts?mode=${encodeURIComponent(mode)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['trending-hashtags'] });
      if (ctx.eventId) queryClient.invalidateQueries({ queryKey: ['event', ctx.eventId] });
      if (user) queryClient.invalidateQueries({ queryKey: ['user-posts', user.id] });

      if (mode === 'reel') {
        pushToast({
          title: 'Reel published',
          body: 'Your reel is now live in Reels and Home.',
          avatarUrl: user?.avatarUrl,
          avatarName: user?.fullName,
          navTarget: 'reels',
        });
        navigate('reels');
      } else if (mode === 'video') {
        pushToast({
          title: 'Video published',
          body: title.trim() || 'Your video is now live.',
          avatarUrl: user?.avatarUrl,
          avatarName: user?.fullName,
          navTarget: 'video',
        });
        navigate('video');
      } else {
        pushToast({
          title: 'Post published',
          body: ctx.contextLabel ? `Shared in ${ctx.contextLabel}.` : 'Shared to your feed.',
          avatarUrl: user?.avatarUrl,
          avatarName: user?.fullName,
          navTarget: prevCreateRoute.nav === 'create' ? 'home' : prevCreateRoute.nav,
          navOpts: prevCreateRoute.opts,
        });
        closeCreate();
      }
    },
    onError: (err: any) => {
      setErrorMsg(err?.message || 'Could not publish right now. Please try again.');
    },
  });

  const handleBack = () => {
    if (hasUnsavedWork && !publishMutation.isPending) {
      setConfirmLeave(true);
      return;
    }
    closeCreate();
  };

  if (!user) return null;

  const pageTitle =
    mode === 'reel' ? 'New reel' : mode === 'video' ? 'New video' : 'New post';
  const primaryLabel = publishMutation.isPending
    ? 'Publishing...'
    : hasUploading
      ? `Uploading ${Math.round(
          media.reduce((sum, m) => sum + m.progress, 0) / Math.max(1, media.length)
        )}%`
      : mode === 'reel'
        ? 'Publish reel'
        : mode === 'video'
          ? 'Publish video'
          : 'Publish post';

  const primaryBtnClass =
    mode === 'reel'
      ? 'bg-[#FE2C55] text-white hover:bg-[#E5254B]'
      : 'bg-[#0866FF] text-white hover:bg-[#075CE6]';

  const hasVideoInPost = mode === 'post' && media.some((m) => m.mediaType === 'video');
  const togglePanel = (panel: OptionalPanel) =>
    setActivePanel((cur) => (cur === panel ? null : panel));

  const acceptAttr =
    mode === 'video' || mode === 'reel'
      ? 'video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.ogv'
      : 'image/*,video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.ogv';

  const toggleSubtitleUpload = async (file: File) => {
    setSubtitleUploading(true);
    setErrorMsg(null);
    try {
      const up = await uploadMediaWithProgress(file);
      setSubtitles((prev) => [
        ...prev,
        {
          lang: `track-${prev.length + 1}`,
          label: file.name.replace(/\.vtt$/i, '') || `Track ${prev.length + 1}`,
          url: up.url,
        },
      ]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not upload subtitle track.');
    } finally {
      setSubtitleUploading(false);
    }
  };

  const audienceMeta: Record<Audience, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
    public: { label: 'Public', icon: Globe },
    friends: { label: 'Friends', icon: Users },
    only_me: { label: 'Only me', icon: Lock },
  };
  const AudienceIcon = audienceMeta[audience].icon;

  return (
    <div
      className="flex min-h-[100dvh] w-full flex-col bg-white text-[#050505] dark:bg-[#18191A] dark:text-[#E4E6EB] md:min-h-[calc(100dvh-56px)] md:bg-[#F5F6F8] md:dark:bg-[#121314]"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setIsDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files?.length) {
          e.preventDefault();
          setIsDragging(false);
          void addFiles(Array.from(e.dataTransfer.files));
        }
      }}
    >
      {/* Hidden pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple={mode === 'post'}
        accept={acceptAttr}
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length) void addFiles(picked);
        }}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept={mode === 'video' || mode === 'reel' ? 'video/*' : 'image/*,video/*'}
        capture="environment"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length) void addFiles(picked);
        }}
        className="hidden"
      />
      <input
        ref={thumbInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && primaryVideo) void uploadCoverFile(primaryVideo.id, f, null);
        }}
        className="hidden"
      />
      <input
        ref={subtitleInputRef}
        type="file"
        accept=".vtt,text/vtt"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void toggleSubtitleUpload(f);
        }}
        className="hidden"
      />

      {/* Full-page sticky header */}
      <header className="sticky top-0 z-30 border-b border-black/[0.07] bg-white/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md dark:border-white/[0.08] dark:bg-[#1E1F20]/95 md:top-14">
        <div className="mx-auto flex h-[54px] w-full max-w-5xl items-center justify-between gap-3 px-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#050505] transition-colors hover:bg-black/[0.05] active:scale-95 dark:text-[#E4E6EB] dark:hover:bg-white/[0.08]"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-[1.0625rem] font-bold tracking-[-0.015em] whitespace-nowrap">
                {pageTitle}
              </h1>
              {ctx.contextLabel && (
                <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                  In {ctx.contextLabel}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {hasUnsavedWork && (
              <>
                <button
                  type="button"
                  onClick={() => setPreviewMode((v) => !v)}
                  aria-pressed={previewMode}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-semibold whitespace-nowrap transition-colors ${
                    previewMode
                      ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                      : 'text-[#65676B] hover:bg-black/[0.05] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:bg-white/[0.08] dark:hover:text-[#E4E6EB]'
                  }`}
                >
                  {previewMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  <span className="hidden sm:inline">{previewMode ? 'Edit' : 'Preview'}</span>
                </button>
                <button
                  type="button"
                  onClick={saveDraftToStorage}
                  disabled={hasUploading}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-semibold text-[#65676B] whitespace-nowrap transition-colors hover:bg-black/[0.05] hover:text-[#050505] disabled:opacity-45 dark:text-[#B0B3B8] dark:hover:bg-white/[0.08] dark:hover:text-[#E4E6EB]"
                >
                  {draftSavedNotice ? (
                    <>
                      <Check className="h-4 w-4 text-[#31A24C]" />
                      <span className="text-[#31A24C]">Saved</span>
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      <span className="hidden sm:inline">Save draft</span>
                    </>
                  )}
                </button>
              </>
            )}

            <button
              type="button"
              disabled={!canPublish || publishMutation.isPending}
              onClick={() => publishMutation.mutate()}
              className={`hidden h-10 items-center justify-center gap-1.5 rounded-full px-5 text-[0.875rem] font-semibold whitespace-nowrap transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-[#E4E6EB] disabled:text-[#8A8D91] dark:disabled:bg-[#3A3B3C] dark:disabled:text-[#7A7D81] md:inline-flex ${primaryBtnClass}`}
            >
              {publishMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{primaryLabel}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Inline unsaved-changes bar */}
      {confirmLeave && (
        <div className="border-b border-black/[0.08] bg-[#F7F8FA] dark:border-white/[0.08] dark:bg-[#242526]">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-6">
            <p className="text-[0.875rem] font-medium text-[#050505] dark:text-[#E4E6EB]">
              Leave without publishing?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmLeave(false)}
                className="rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold text-[#65676B] hover:bg-black/[0.05] dark:text-[#B0B3B8] dark:hover:bg-white/[0.08]"
              >
                Keep editing
              </button>
              <button
                type="button"
                disabled={hasUploading}
                onClick={() => {
                  saveDraftToStorage();
                  closeCreate();
                }}
                className="rounded-lg bg-[#E4E6EB] px-3 py-1.5 text-[0.8125rem] font-semibold text-[#050505] hover:bg-[#D8DADF] disabled:opacity-45 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              >
                Save draft
              </button>
              <button
                type="button"
                onClick={() => closeCreate()}
                className="rounded-lg bg-[#E41E3F] px-3 py-1.5 text-[0.8125rem] font-semibold text-white hover:bg-[#CC1937]"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main page body */}
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-24 pt-4 sm:px-6 md:pb-12 md:pt-7">
        {/* Saved draft restore prompt */}
        {savedDraft && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F0F2F5] px-4 py-3 dark:bg-[#242526]">
            <div className="min-w-0 text-[0.875rem]">
              <span className="font-semibold text-[#050505] dark:text-[#E4E6EB]">
                Unfinished {savedDraft.mode} draft
              </span>
              <span className="mx-1.5 text-[#65676B] dark:text-[#B0B3B8]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#65676B] dark:text-[#B0B3B8]">
                Saved {formatRelativeTime(savedDraft.savedAt)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearSavedDraft}
                className="rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:text-white"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => restoreDraft(savedDraft)}
                className="rounded-lg bg-[#050505] px-3.5 py-1.5 text-[0.8125rem] font-semibold text-white hover:opacity-90 dark:bg-[#E4E6EB] dark:text-[#050505]"
              >
                Restore
              </button>
            </div>
          </div>
        )}

        {/* Mode segmented bar */}
        {!isScopedSpace && (
          <div className="mb-5 flex items-center justify-between gap-4">
            <div
              role="tablist"
              aria-label="Upload type"
              className="grid w-full grid-cols-3 rounded-xl bg-[var(--fb-surface-alt)] p-1 sm:w-auto sm:inline-grid sm:min-w-[320px]"
            >
              {(
                [
                  { id: 'post', label: 'Post', icon: ImageIcon },
                  { id: 'video', label: 'Video', icon: WatchVideoIcon },
                  { id: 'reel', label: 'Reel', icon: Clapperboard },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleModeSwitch(tab.id)}
                    className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-4 text-[0.875rem] font-semibold whitespace-nowrap transition-all ${
                      active
                        ? tab.id === 'reel'
                          ? 'bg-[#FE2C55] text-white shadow-xs'
                          : 'bg-[var(--fb-surface)] text-[var(--fb-ink)] shadow-xs'
                        : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* AI media blocked alert with Request Review appeal */}
        {aiBlocked && (
          <div className="mb-4">
            <AiMediaBlockedAlert info={aiBlocked} onDismiss={() => setAiBlocked(null)} />
          </div>
        )}

        {/* AI media borderline pending review notice */}
        {aiReviewNotice && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-[0.875rem] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <span>{aiReviewNotice}</span>
            <button
              type="button"
              onClick={() => setAiReviewNotice(null)}
              aria-label="Dismiss notice"
              className="shrink-0 rounded-full p-1 hover:bg-black/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Error feedback */}
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-[#FFF0F2] px-4 py-3 text-[0.875rem] font-medium text-[#C41230] dark:bg-red-950/40 dark:text-red-300"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss message"
              className="shrink-0 rounded-full p-1 hover:bg-black/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Live drag-over hint */}
        {isDragging && (
          <div className="mb-4 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#0866FF] bg-[#EBF5FF] py-6 text-[0.875rem] font-semibold text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]">
            <Upload className="h-5 w-5" />
            <span>
              Drop {mode === 'post' ? 'photos or videos' : `your ${mode}`} anywhere to upload
            </span>
          </div>
        )}

        {/* ==================== LIVE FEED PREVIEW MODE ==================== */}
        {previewMode ? (
          <div className="mx-auto w-full max-w-lg py-2">
            <div className="mb-3 flex items-center justify-between text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
              <span>Preview as {audienceMeta[audience].label}</span>
              <button
                type="button"
                onClick={() => setPreviewMode(false)}
                className="font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
              >
                Back to editing
              </button>
            </div>

            {mode === 'reel' ? (
              <div className="relative mx-auto aspect-[9/16] max-h-[600px] overflow-hidden rounded-2xl bg-black text-white shadow-lg">
                {primaryVideo ? (
                  <video
                    src={primaryVideo.localUrl || primaryVideo.url}
                    poster={primaryVideo.thumbnailUrl || undefined}
                    playsInline
                    muted
                    autoPlay
                    loop
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-white/60">
                    No reel selected yet
                  </div>
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
                <div className="absolute bottom-5 left-4 right-12 space-y-1.5">
                  <p className="text-[0.9375rem] font-bold">@{user.username}</p>
                  {content.trim() && (
                    <p className="line-clamp-3 text-[0.875rem] leading-snug text-white/95">
                      <RichText text={content} hashtagClassName="font-semibold text-[#60A5FA]" />
                    </p>
                  )}
                  <p className="flex items-center gap-1.5 pt-1 text-[0.8125rem] text-white/90">
                    <Music className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {soundName.trim() || `Original sound - ${user.fullName}`}
                    </span>
                  </p>
                </div>
              </div>
            ) : mode === 'video' ? (
              <div className="overflow-hidden rounded-2xl bg-white shadow-sm dark:bg-[#242526]">
                <div className="relative aspect-video w-full bg-black">
                  {primaryVideo?.thumbnailUrl ? (
                    <img
                      src={primaryVideo.thumbnailUrl}
                      alt={title || 'Video cover'}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : primaryVideo ? (
                    <video
                      src={primaryVideo.localUrl || primaryVideo.url}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-contain"
                    />
                  ) : null}
                  {primaryVideo?.durationSec ? (
                    <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono-tabular text-[0.75rem] font-semibold text-white">
                      {formatClock(primaryVideo.durationSec)}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Avatar src={user.avatarUrl} name={user.fullName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <h2 className="line-clamp-2 text-[0.9375rem] font-bold leading-snug">
                      {title.trim() || `Video by ${user.fullName}`}
                    </h2>
                    <p className="mt-0.5 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                      {user.fullName} · 0 views · Just now
                    </p>
                    {content.trim() && (
                      <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-[0.875rem] text-[#050505]/90 dark:text-[#E4E6EB]/90">
                        <RichText text={content} />
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl bg-white shadow-sm dark:bg-[#242526]">
                <div className="flex items-center gap-3 p-4 pb-3">
                  <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
                  <div className="min-w-0">
                    <p className="text-[0.9375rem] leading-snug">
                      <span className="font-bold">{user.fullName}</span>
                      {feeling ? (
                        <span className="text-[#65676B] dark:text-[#B0B3B8]">
                          {' '}
                          is feeling {feeling}
                        </span>
                      ) : null}
                      {location.trim() ? (
                        <span className="text-[#65676B] dark:text-[#B0B3B8]">
                          {' '}
                          at {location.trim()}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                      Just now · {audienceMeta[audience].label}
                    </p>
                  </div>
                </div>
                {content.trim() && (
                  <p className="whitespace-pre-wrap px-4 pb-3 text-[0.9375rem] leading-[1.5]">
                    <RichText text={content} />
                  </p>
                )}
                {media.length > 0 && (
                  <div
                    className={`grid gap-0.5 bg-black ${
                      media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    }`}
                  >
                    {media.slice(0, 4).map((m) => (
                      <div key={m.id} className="relative aspect-square overflow-hidden bg-black">
                        {m.mediaType === 'image' ? (
                          <img
                            src={m.localUrl || m.url}
                            alt={m.caption || 'Preview'}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <video
                            src={m.localUrl || m.url}
                            poster={m.thumbnailUrl || undefined}
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {linkUrl.trim() && (
                  <div className="border-t border-black/[0.06] bg-[#F5F6F8] px-4 py-3 dark:border-white/[0.08] dark:bg-[#2F3031]">
                    <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                      {linkUrl.trim()}
                    </p>
                    {linkTitle.trim() && (
                      <p className="mt-0.5 truncate text-[0.875rem] font-semibold">
                        {linkTitle.trim()}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* ==================== TWO-COLUMN RESPONSIVE STUDIO ==================== */
          <div className="grid flex-1 grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,420px)] lg:gap-8">
            {/* LEFT / PRIMARY COLUMN */}
            <section className="space-y-5 md:rounded-2xl md:bg-white md:p-6 md:shadow-[0_1px_2px_rgba(0,0,0,0.06)] md:dark:bg-[#1E1F20]">
              {mode === 'post' ? (
                <>
                  {/* Author identity + quick inline audience selector */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
                      <div className="min-w-0">
                        <p className="truncate text-[0.9375rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                          {user.fullName}
                        </p>
                        {(feeling || location.trim()) && (
                          <p className="truncate text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                            {[feeling ? `Feeling ${feeling}` : '', location.trim()]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <label className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#F0F2F5] px-2.5 text-[0.8125rem] font-semibold text-[#050505] transition-colors hover:bg-[#E4E6EB] dark:bg-[#2F3031] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]">
                      <AudienceIcon className="h-3.5 w-3.5 shrink-0" />
                      <select
                        aria-label="Audience"
                        value={audience}
                        onChange={(e) => setAudience(e.target.value as Audience)}
                        className="cursor-pointer bg-transparent pr-1 focus:outline-none dark:bg-[#2F3031]"
                      >
                        <option value="public">Public</option>
                        <option value="friends">Friends</option>
                        <option value="only_me">Only me</option>
                      </select>
                    </label>
                  </div>

                  {/* Clean live hashtag editor */}
                  <div>
                    <HashtagTextarea
                      rows={media.length > 0 ? 4 : 7}
                      autoFocus
                      value={content}
                      onChange={setContent}
                      placeholder={
                        ctx.contextLabel
                          ? `Write something in ${ctx.contextLabel}...`
                          : `What's on your mind, ${user.firstName || user.username}?`
                      }
                      textStyleClass={
                        media.length === 0 && content.length < 140
                          ? 'text-[1.1875rem] leading-[1.45]'
                          : 'text-[1rem] leading-[1.52]'
                      }
                    />

                    {/* Inline #hashtag autocomplete while typing */}
                    {inlineAutocompleteTags.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto border-t border-black/[0.06] pt-2.5 no-scrollbar dark:border-white/[0.08]">
                        {inlineAutocompleteTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => completeInlineHashtag(tag)}
                            className="shrink-0 rounded-lg bg-[#EBF5FF] px-2.5 py-1 text-[0.8125rem] font-semibold text-[#0866FF] hover:bg-[#DCEBFF] dark:bg-[#263951] dark:text-[#5AA7FF]"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex items-center justify-between text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                      <span>Tip: type @ to mention, # for hashtags, or paste a link/image</span>
                      {content.length > 0 && (
                        <span className="font-mono-tabular">{content.length}</span>
                      )}
                    </div>
                  </div>

                  {linkUrl.trim() && media.length === 0 && (
                    <div className="relative overflow-hidden rounded-xl border border-black/[0.1] bg-[#F8FAFC] dark:border-white/[0.12] dark:bg-[#242526]">
                      <button
                        type="button"
                        aria-label="Remove link preview"
                        onClick={() => {
                          setDismissedPreviewUrl(linkUrl.trim());
                          setLinkUrl('');
                          setLinkTitle('');
                          setLinkDescription('');
                          setLinkImage('');
                        }}
                        className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/85"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      {linkImage && (
                        <img
                          src={linkImage}
                          alt={linkTitle || linkUrl}
                          className="max-h-48 w-full object-cover"
                        />
                      )}
                      <div className="p-3 pr-10">
                        <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                          {linkPreviewLoading ? 'Loading link preview...' : linkUrl}
                        </p>
                        {(linkTitle || linkUrl) && (
                          <p className="truncate text-[0.9375rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
                            {linkTitle || linkUrl}
                          </p>
                        )}
                        {linkDescription && (
                          <p className="mt-0.5 line-clamp-2 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                            {linkDescription}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Attached media carousel editor */}
                  {media.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[0.8125rem]">
                        <span className="font-semibold text-[#050505] dark:text-[#E4E6EB] font-mono-tabular">
                          {media.length} / {MAX_MEDIA_ITEMS} attached
                        </span>
                        {media.length < MAX_MEDIA_ITEMS && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1 font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
                          >
                            <Plus className="h-4 w-4" />
                            <span>Add more</span>
                          </button>
                        )}
                      </div>

                      <div
                        className={`grid gap-3 ${
                          media.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                        }`}
                      >
                        {media.map((item, idx) => {
                          const previewRotate = item.editingOpen
                            ? item.draftRotateDeg ?? item.rotateDeg ?? 0
                            : 0;
                          const previewFlip = item.editingOpen
                            ? item.draftFlipX ?? item.flipX ?? false
                            : false;
                          const previewFilter = item.editingOpen
                            ? item.draftFilter ?? item.filter ?? 'original'
                            : 'original';
                          const previewCrop = item.editingOpen
                            ? item.draftCrop ?? item.crop ?? 'original'
                            : item.crop ?? 'original';
                          const previewFocusX = item.editingOpen
                            ? item.draftFocusX ?? item.focusX ?? 50
                            : item.focusX ?? 50;
                          const previewFocusY = item.editingOpen
                            ? item.draftFocusY ?? item.focusY ?? 50
                            : item.focusY ?? 50;
                          const previewZoom = item.editingOpen
                            ? item.draftZoom ?? item.zoom ?? 1
                            : item.zoom ?? 1;
                          const cropObj = CROP_PRESETS.find((c) => c.id === previewCrop);

                          return (
                            <div
                              key={item.id}
                              className="overflow-hidden rounded-xl border border-black/[0.08] bg-[#F7F8FA] dark:border-white/[0.09] dark:bg-[#242526]"
                            >
                              <div
                                onPointerDown={(e) => {
                                  if (!item.editingOpen || item.mediaType !== 'image') return;
                                  e.currentTarget.setPointerCapture(e.pointerId);
                                  e.currentTarget.dataset.dragging = '1';
                                  e.currentTarget.dataset.startX = String(e.clientX);
                                  e.currentTarget.dataset.startY = String(e.clientY);
                                  e.currentTarget.dataset.baseFx = String(previewFocusX);
                                  e.currentTarget.dataset.baseFy = String(previewFocusY);
                                }}
                                onPointerMove={(e) => {
                                  if (!item.editingOpen || e.currentTarget.dataset.dragging !== '1') return;
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const startX = Number(e.currentTarget.dataset.startX || 0);
                                  const startY = Number(e.currentTarget.dataset.startY || 0);
                                  const baseFx = Number(e.currentTarget.dataset.baseFx || 50);
                                  const baseFy = Number(e.currentTarget.dataset.baseFy || 50);
                                  const dxPct = ((e.clientX - startX) / Math.max(1, rect.width)) * 100;
                                  const dyPct = ((e.clientY - startY) / Math.max(1, rect.height)) * 100;
                                  const nextFx = Math.max(0, Math.min(100, baseFx - dxPct));
                                  const nextFy = Math.max(0, Math.min(100, baseFy - dyPct));
                                  setMedia((prev) =>
                                    prev.map((m) =>
                                      m.id === item.id
                                        ? { ...m, draftFocusX: nextFx, draftFocusY: nextFy }
                                        : m
                                    )
                                  );
                                }}
                                onPointerUp={(e) => {
                                  if (e.currentTarget.dataset.dragging === '1') {
                                    e.currentTarget.dataset.dragging = '0';
                                    e.currentTarget.releasePointerCapture(e.pointerId);
                                  }
                                }}
                                className={`relative flex items-center justify-center overflow-hidden bg-black ${
                                  item.editingOpen && item.mediaType === 'image'
                                    ? 'cursor-grab active:cursor-grabbing touch-none'
                                    : ''
                                } ${
                                  cropObj?.aspectClass ||
                                  (media.length === 1 ? 'max-h-[420px] min-h-[220px]' : 'aspect-[4/3]')
                                }`}
                              >
                                {item.mediaType === 'image' ? (
                                  <img
                                    src={item.localUrl || item.url}
                                    alt={item.caption || 'Upload preview'}
                                    referrerPolicy="no-referrer"
                                    draggable={false}
                                    style={{
                                      filter: IMAGE_FILTER_CSS[previewFilter],
                                      objectPosition: `${previewFocusX}% ${previewFocusY}%`,
                                      transformOrigin: `${previewFocusX}% ${previewFocusY}%`,
                                      transform: `${previewFlip ? 'scaleX(-1) ' : ''}rotate(${previewRotate}deg) scale(${previewZoom})`,
                                    }}
                                    className={`h-full w-full select-none transition-transform duration-75 ${
                                      cropObj?.aspectClass || media.length > 1
                                        ? 'object-cover'
                                        : 'max-h-[420px] object-contain'
                                    }`}
                                  />
                                ) : (
                                  <video
                                    id={`create-post-vid-${item.id}`}
                                    src={item.localUrl || item.url}
                                    poster={item.thumbnailUrl || undefined}
                                    controls
                                    playsInline
                                    className="max-h-[380px] w-full object-contain"
                                  />
                                )}

                                {/* Upload progress overlay with Cancel */}
                                {item.status === 'uploading' && (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/55 px-6 text-white">
                                    <span className="font-mono-tabular text-[0.8125rem] font-semibold">
                                      Uploading {item.progress}%
                                    </span>
                                    <div className="h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-white/25">
                                      <div
                                        className="h-full bg-white transition-[width] duration-150"
                                        style={{ width: `${Math.max(4, item.progress)}%` }}
                                      />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => removeMediaItem(item.id)}
                                      className="rounded-full bg-white/15 px-3 py-1 text-[0.75rem] font-semibold text-white hover:bg-white/25"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                )}

                                {/* Upload failure overlay with Retry */}
                                {item.status === 'error' && (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 px-4 text-center text-white">
                                    <p className="text-[0.8125rem] font-medium">
                                      {item.error || 'Upload failed'}
                                    </p>
                                    {item.rawFile && (
                                      <button
                                        type="button"
                                        onClick={() => void uploadSingleItem(item.id, item.rawFile!)}
                                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[0.8125rem] font-semibold text-[#050505]"
                                      >
                                        <RotateCcw className="h-3.5 w-3.5" />
                                        <span>Retry</span>
                                      </button>
                                    )}
                                  </div>
                                )}

                                {item.processing && (
                                  <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/60 text-[0.8125rem] font-semibold text-white">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    <span>Saving edit...</span>
                                  </div>
                                )}

                                {/* Reorder + Remove top-right actions */}
                                <div className="absolute right-2 top-2 flex items-center gap-1">
                                  {media.length > 1 && idx > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => moveMediaItem(idx, -1)}
                                      aria-label="Move earlier"
                                      className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black"
                                    >
                                      <ChevronLeft className="h-4 w-4" />
                                    </button>
                                  )}
                                  {media.length > 1 && idx < media.length - 1 && (
                                    <button
                                      type="button"
                                      onClick={() => moveMediaItem(idx, 1)}
                                      aria-label="Move later"
                                      className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black"
                                    >
                                      <ChevronRight className="h-4 w-4" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => removeMediaItem(item.id)}
                                    aria-label="Remove attachment"
                                    className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>

                              {/* Item toolbar */}
                              <div className="space-y-3 px-3 py-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {item.mediaType === 'image' && item.rawFile && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id
                                                ? {
                                                    ...m,
                                                    editingOpen: !m.editingOpen,
                                                    draftRotateDeg: m.rotateDeg ?? 0,
                                                    draftFlipX: m.flipX ?? false,
                                                    draftFilter: m.filter ?? 'original',
                                                    draftCrop: m.crop ?? 'original',
                                                  }
                                                : m
                                            )
                                          )
                                        }
                                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[0.75rem] font-semibold transition-colors ${
                                          item.editingOpen
                                            ? 'bg-[#0866FF] text-white'
                                            : 'bg-white text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                                        }`}
                                      >
                                        <SlidersHorizontal className="h-3.5 w-3.5" />
                                        <span>Edit photo</span>
                                      </button>
                                    )}

                                    {item.mediaType === 'image' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id
                                                ? { ...m, captionOpen: !m.captionOpen }
                                                : m
                                            )
                                          )
                                        }
                                        className="rounded-lg bg-white px-2.5 py-1.5 text-[0.75rem] font-semibold text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                                      >
                                        {item.caption ? 'Edit note' : 'Add note'}
                                      </button>
                                    )}

                                    {item.mediaType === 'video' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setMedia((prev) =>
                                              prev.map((m) =>
                                                m.id === item.id
                                                  ? {
                                                      ...m,
                                                      caption:
                                                        m.caption === 'reel' ? 'video' : 'reel',
                                                    }
                                                  : m
                                              )
                                            )
                                          }
                                          className="rounded-lg bg-white px-2.5 py-1.5 text-[0.75rem] font-semibold text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                                        >
                                          Format: {item.caption === 'reel' ? 'Reel' : 'Video'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={thumbUploading}
                                          onClick={() =>
                                            void handleCapturePausedFrame(
                                              item.id,
                                              document.getElementById(
                                                `create-post-vid-${item.id}`
                                              ) as HTMLVideoElement | null
                                            )
                                          }
                                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[0.75rem] font-semibold text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                                        >
                                          <Camera className="h-3.5 w-3.5" />
                                          <span>{item.thumbnailUrl ? 'Cover set' : 'Set cover'}</span>
                                        </button>
                                      </>
                                    )}
                                  </div>

                                  {item.sizeBytes ? (
                                    <span className="font-mono-tabular text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                                      {[
                                        item.ratioLabel,
                                        item.durationSec ? formatClock(item.durationSec) : '',
                                        formatBytes(item.sizeBytes),
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                  ) : null}
                                </div>

                                {/* Inline Photo Studio: Rotate, Flip, Crop, Filter swatches */}
                                {item.editingOpen && item.rawFile && (
                                  <div className="space-y-3 border-t border-black/[0.06] pt-3 dark:border-white/[0.08]">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id
                                                ? {
                                                    ...m,
                                                    draftRotateDeg:
                                                      ((m.draftRotateDeg ?? m.rotateDeg ?? 0) +
                                                        90) %
                                                      360,
                                                  }
                                                : m
                                            )
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[0.75rem] font-medium hover:bg-[#E4E6EB] dark:bg-[#3A3B3C]"
                                      >
                                        <RotateCw className="h-3.5 w-3.5" />
                                        <span>Rotate</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id
                                                ? {
                                                    ...m,
                                                    draftFlipX: !(m.draftFlipX ?? m.flipX ?? false),
                                                  }
                                                : m
                                            )
                                          )
                                        }
                                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[0.75rem] font-medium ${
                                          previewFlip
                                            ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                                            : 'bg-white hover:bg-[#E4E6EB] dark:bg-[#3A3B3C]'
                                        }`}
                                      >
                                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                                        <span>Flip</span>
                                      </button>

                                      <span className="mx-0.5 flex items-center text-[#65676B] dark:text-[#B0B3B8]">
                                        <Crop className="h-3.5 w-3.5" />
                                      </span>
                                      {CROP_PRESETS.map((cp) => (
                                        <button
                                          key={cp.id}
                                          type="button"
                                          onClick={() =>
                                            setMedia((prev) =>
                                              prev.map((m) =>
                                                m.id === item.id ? { ...m, draftCrop: cp.id } : m
                                              )
                                            )
                                          }
                                          className={`rounded-lg px-2 py-1 text-[0.75rem] font-semibold ${
                                            previewCrop === cp.id
                                              ? 'bg-[#050505] text-white dark:bg-[#E4E6EB] dark:text-[#050505]'
                                              : 'bg-white text-[#65676B] hover:text-[#050505] dark:bg-[#3A3B3C] dark:text-[#B0B3B8]'
                                          }`}
                                        >
                                          {cp.label}
                                        </button>
                                      ))}
                                    </div>

                                    {/* Non-destructive Zoom & Drag Focal Point controls */}
                                    <div className="flex flex-wrap items-center gap-2.5 rounded-lg bg-white/80 px-2.5 py-2 text-[0.75rem] dark:bg-[#3A3B3C]/70">
                                      <span className="font-semibold text-[#65676B] dark:text-[#E4E6EB]">
                                        Zoom
                                      </span>
                                      <input
                                        type="range"
                                        min={1}
                                        max={2.5}
                                        step={0.05}
                                        value={previewZoom}
                                        onChange={(e) => {
                                          const val = Number(e.target.value);
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id ? { ...m, draftZoom: val } : m
                                            )
                                          );
                                        }}
                                        aria-label="Photo zoom"
                                        className="h-1.5 flex-1 min-w-[100px] accent-[#0866FF]"
                                      />
                                      <span className="w-9 text-right font-mono-tabular font-semibold text-[#050505] dark:text-white">
                                        {previewZoom.toFixed(1)}×
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id
                                                ? {
                                                    ...m,
                                                    draftFocusX: 50,
                                                    draftFocusY: 50,
                                                    draftZoom: 1,
                                                    draftCrop: 'original',
                                                  }
                                                : m
                                            )
                                          )
                                        }
                                        className="rounded-md border border-black/10 px-2 py-0.5 text-[0.7rem] font-semibold text-[#65676B] hover:bg-black/5 dark:border-white/15 dark:text-[#E4E6EB]"
                                      >
                                        Reset
                                      </button>
                                      <span className="w-full text-[0.68rem] text-[#65676B] dark:text-[#B0B3B8]">
                                        Drag the photo above to choose what stays visible. Full original resolution is always preserved.
                                      </span>
                                    </div>

                                    {/* Live filter preview strip */}
                                    <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                                      {IMAGE_FILTERS.map((preset) => {
                                        const selected = previewFilter === preset.id;
                                        return (
                                          <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() =>
                                              setMedia((prev) =>
                                                prev.map((m) =>
                                                  m.id === item.id
                                                    ? { ...m, draftFilter: preset.id }
                                                    : m
                                                )
                                              )
                                            }
                                            className="flex shrink-0 flex-col items-center gap-1"
                                          >
                                            <span
                                              className={`block h-12 w-12 overflow-hidden rounded-lg transition-all ${
                                                selected
                                                  ? 'ring-2 ring-[#0866FF] ring-offset-1 dark:ring-offset-[#242526]'
                                                  : 'opacity-85 hover:opacity-100'
                                              }`}
                                            >
                                              <img
                                                src={item.localUrl || item.url}
                                                alt={preset.label}
                                                style={{ filter: IMAGE_FILTER_CSS[preset.id] }}
                                                className="h-full w-full object-cover"
                                              />
                                            </span>
                                            <span
                                              className={`text-[0.75rem] font-medium ${
                                                selected
                                                  ? 'text-[#0866FF] dark:text-[#5AA7FF]'
                                                  : 'text-[#65676B] dark:text-[#B0B3B8]'
                                              }`}
                                            >
                                              {preset.label}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedia((prev) =>
                                            prev.map((m) =>
                                              m.id === item.id ? { ...m, editingOpen: false } : m
                                            )
                                          )
                                        }
                                        className="rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold text-[#65676B] hover:bg-black/[0.05] dark:text-[#B0B3B8]"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={item.processing}
                                        onClick={() => void applyPhotoEdits(item.id)}
                                        className="rounded-lg bg-[#0866FF] px-3.5 py-1.5 text-[0.75rem] font-semibold text-white hover:bg-[#075CE6] disabled:opacity-50"
                                      >
                                        Apply changes
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {item.captionOpen && item.mediaType === 'image' && (
                                  <input
                                    type="text"
                                    value={item.caption || ''}
                                    onChange={(e) =>
                                      setMedia((prev) =>
                                        prev.map((m) =>
                                          m.id === item.id ? { ...m, caption: e.target.value } : m
                                        )
                                      )
                                    }
                                    placeholder="Add a caption or description for this photo..."
                                    className="w-full rounded-lg border border-black/[0.1] bg-white px-3 py-2 text-[0.8125rem] focus:border-[#0866FF] focus:outline-none dark:border-white/[0.12] dark:bg-[#18191A]"
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    /* Clean single-action media picker strip for Post mode */
                    <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-dashed border-black/[0.16] bg-[#F7F8FA] p-4 dark:border-white/[0.16] dark:bg-[#242526]/70">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 text-[0.875rem] font-semibold text-[#050505] shadow-xs transition-colors hover:bg-[#F0F2F5] dark:bg-[#3A3B3C] dark:text-white dark:hover:bg-[#4A4B4D]"
                      >
                        <ImageIcon className="h-4.5 w-4.5 text-[#31A24C]" />
                        <span>Add photos or video</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        aria-label="Open camera"
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white px-4 text-[0.875rem] font-semibold text-[#050505] shadow-xs transition-colors hover:bg-[#F0F2F5] dark:bg-[#3A3B3C] dark:text-white dark:hover:bg-[#4A4B4D]"
                      >
                        <Camera className="h-4.5 w-4.5 text-[#0866FF]" />
                        <span>Camera</span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                /* ==================== VIDEO & REEL PRIMARY STAGE ==================== */
                <>
                  {!primaryVideo ? (
                    <div className="flex min-h-[290px] flex-col items-center justify-center gap-5 rounded-2xl border-2 border-dashed border-black/[0.14] bg-[#F7F8FA] px-6 py-12 text-center transition-colors hover:border-[#0866FF] dark:border-white/[0.15] dark:bg-[#242526]/65 sm:min-h-[380px]">
                      <div
                        className={`flex h-14 w-14 items-center justify-center rounded-2xl ${
                          mode === 'reel'
                            ? 'bg-[#FE2C55]/12 text-[#FE2C55]'
                            : 'bg-[#0866FF]/12 text-[#0866FF] dark:text-[#5AA7FF]'
                        }`}
                      >
                        {mode === 'reel' ? (
                          <Clapperboard className="h-7 w-7" />
                        ) : (
                          <Upload className="h-7 w-7" />
                        )}
                      </div>
                      <div className="max-w-xs space-y-1.5">
                        <h2 className="text-[1.125rem] font-bold tracking-[-0.015em]">
                          {mode === 'reel' ? 'Choose a vertical clip' : 'Choose a video to upload'}
                        </h2>
                        <p className="text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                          MP4, MOV, or WebM up to 150 MB · Drag and drop supported
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 text-[0.875rem] font-semibold transition-all active:scale-[0.98] ${primaryBtnClass}`}
                        >
                          <Upload className="h-4 w-4" />
                          <span>Select file</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 text-[0.875rem] font-semibold text-[#050505] shadow-xs hover:bg-[#E4E6EB] dark:bg-[#3A3B3C] dark:text-white dark:hover:bg-[#4A4B4D]"
                        >
                          <Camera className="h-4 w-4" />
                          <span>Record</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="relative overflow-hidden rounded-2xl bg-black">
                        <video
                          ref={videoPreviewRef}
                          src={primaryVideo.localUrl || primaryVideo.url}
                          poster={primaryVideo.thumbnailUrl || undefined}
                          controls
                          playsInline
                          className={`mx-auto w-full bg-black object-contain ${
                            mode === 'reel' ? 'max-h-[460px]' : 'aspect-video max-h-[420px]'
                          }`}
                        />
                      </div>

                      {/* Real upload progress / retry bar */}
                      {primaryVideo.status === 'uploading' && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[0.8125rem]">
                            <span className="font-medium text-[#050505] dark:text-[#E4E6EB]">
                              Uploading {mode}...
                            </span>
                            <div className="flex items-center gap-3">
                              <span className="font-mono-tabular font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                                {primaryVideo.progress}%
                              </span>
                              <button
                                type="button"
                                onClick={() => removeMediaItem(primaryVideo.id)}
                                className="text-[0.8125rem] font-semibold text-[#E41E3F] hover:underline"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                            <div
                              className={`h-full rounded-full transition-[width] duration-150 ${
                                mode === 'reel' ? 'bg-[#FE2C55]' : 'bg-[#0866FF]'
                              }`}
                              style={{ width: `${Math.max(3, primaryVideo.progress)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {primaryVideo.status === 'error' && (
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FFF0F2] px-3.5 py-2.5 text-[0.8125rem] text-[#C41230] dark:bg-red-950/40 dark:text-red-300">
                          <span>{primaryVideo.error || 'Upload interrupted'}</span>
                          {primaryVideo.rawFile && (
                            <button
                              type="button"
                              onClick={() =>
                                void uploadSingleItem(primaryVideo.id, primaryVideo.rawFile!)
                              }
                              className="inline-flex shrink-0 items-center gap-1 font-semibold underline"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Unboxed metadata row + replace/remove */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                        <span className="font-mono-tabular">
                          {[
                            primaryVideo.status === 'ready' ? 'Ready' : '',
                            primaryVideo.ratioLabel,
                            primaryVideo.width && primaryVideo.height
                              ? `${primaryVideo.width}×${primaryVideo.height}`
                              : '',
                            primaryVideo.durationSec ? formatClock(primaryVideo.durationSec) : '',
                            primaryVideo.sizeBytes ? formatBytes(primaryVideo.sizeBytes) : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => removeMediaItem(primaryVideo.id)}
                            className="font-semibold text-[#65676B] hover:text-[#E41E3F] dark:text-[#B0B3B8]"
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      {/* One-tap Cover Frame Picker Strip */}
                      <div className="space-y-2.5 border-t border-black/[0.07] pt-4 dark:border-white/[0.08]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[0.875rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                            Cover thumbnail
                            {thumbUploading && (
                              <span className="ml-2 font-normal text-[#65676B] dark:text-[#B0B3B8]">
                                Saving...
                              </span>
                            )}
                            {!thumbUploading && primaryVideo.thumbnailUrl && (
                              <span className="ml-2 font-normal text-[#31A24C]">Selected</span>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={thumbUploading}
                              onClick={() =>
                                void handleCapturePausedFrame(
                                  primaryVideo.id,
                                  videoPreviewRef.current
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#F0F2F5] px-2.5 py-1.5 text-[0.75rem] font-semibold text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#2F3031] dark:text-[#E4E6EB]"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              <span>Current frame</span>
                            </button>
                            <button
                              type="button"
                              disabled={thumbUploading}
                              onClick={() => thumbInputRef.current?.click()}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#F0F2F5] px-2.5 py-1.5 text-[0.75rem] font-semibold text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#2F3031] dark:text-[#E4E6EB]"
                            >
                              <ImageIcon className="h-3.5 w-3.5" />
                              <span>Upload image</span>
                            </button>
                            {primaryVideo.thumbnailUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMedia((prev) =>
                                    prev.map((m) =>
                                      m.id === primaryVideo.id
                                        ? { ...m, thumbnailUrl: undefined }
                                        : m
                                    )
                                  );
                                  setSelectedFrameIdx(null);
                                }}
                                aria-label="Clear custom cover"
                                className="rounded-lg p-1.5 text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#2F3031]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {filmstripLoading ? (
                          <div className="grid grid-cols-5 gap-2">
                            {Array.from({ length: 5 }).map((_, i) => (
                              <div
                                key={i}
                                className="aspect-video animate-pulse rounded-lg bg-[#E4E6EB] dark:bg-[#2F3031]"
                              />
                            ))}
                          </div>
                        ) : filmstrip.length > 0 ? (
                          <div className="grid grid-cols-5 gap-2">
                            {filmstrip.map((frame, i) => (
                              <button
                                key={frame.previewUrl}
                                type="button"
                                disabled={thumbUploading}
                                onClick={() =>
                                  void uploadCoverFile(primaryVideo.id, frame.file, i)
                                }
                                aria-label={`Use frame at ${formatClock(frame.timeSec)} as cover`}
                                className={`relative aspect-video overflow-hidden rounded-lg bg-black transition-all ${
                                  selectedFrameIdx === i
                                    ? 'ring-2 ring-[#0866FF] ring-offset-2 dark:ring-offset-[#1E1F20]'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                              >
                                <img
                                  src={frame.previewUrl}
                                  alt={`Frame ${i + 1}`}
                                  className="h-full w-full object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* RIGHT / DETAILS COLUMN */}
            <aside className="space-y-5 md:rounded-2xl md:bg-white md:p-6 md:shadow-[0_1px_2px_rgba(0,0,0,0.06)] md:dark:bg-[#1E1F20]">
              {(mode === 'video' || mode === 'reel') && (
                <div className="space-y-4">
                  {mode === 'video' ? (
                    <div>
                      <label
                        htmlFor="create-video-title"
                        className="mb-1.5 block text-[0.8125rem] font-semibold text-[#050505] dark:text-[#E4E6EB]"
                      >
                        Title
                      </label>
                      <input
                        id="create-video-title"
                        type="text"
                        maxLength={140}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Give your video a clear title"
                        className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 text-[0.9375rem] text-[#050505] placeholder:text-[#65676B] focus:border-[#0866FF] focus:outline-none dark:border-white/[0.14] dark:bg-[#242526] dark:text-[#E4E6EB] dark:placeholder:text-[#9A9DA2]"
                      />
                    </div>
                  ) : (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label
                          htmlFor="create-reel-sound"
                          className="text-[0.8125rem] font-semibold text-[#050505] dark:text-[#E4E6EB]"
                        >
                          Audio credit
                        </label>
                        {existingSounds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => togglePanel('sounds')}
                            className="text-[0.75rem] font-semibold text-[#FE2C55] hover:underline"
                          >
                            {activePanel === 'sounds' ? 'Hide library' : 'Browse sounds'}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2 rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 focus-within:border-[#FE2C55] dark:border-white/[0.14] dark:bg-[#242526]">
                        <Music className="h-4 w-4 shrink-0 text-[#FE2C55]" />
                        <input
                          id="create-reel-sound"
                          type="text"
                          value={soundName}
                          onChange={(e) => setSoundName(e.target.value)}
                          placeholder={`Original sound - ${user.fullName}`}
                          className="min-w-0 flex-1 bg-transparent text-[0.875rem] focus:outline-none"
                        />
                        {soundName && (
                          <button
                            type="button"
                            onClick={() => setSoundName('')}
                            aria-label="Clear audio credit"
                            className="text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8]"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {activePanel === 'sounds' && existingSounds.length > 0 && (
                        <div className="mt-2 max-h-40 divide-y divide-black/[0.06] overflow-y-auto rounded-xl border border-black/[0.08] bg-[#F7F8FA] dark:divide-white/[0.07] dark:border-white/[0.1] dark:bg-[#242526]">
                          {existingSounds.map((s) => (
                            <button
                              key={s.title}
                              type="button"
                              onClick={() => {
                                setSoundName(s.title);
                                setActivePanel(null);
                              }}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[0.8125rem] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                            >
                              <span className="truncate font-medium">{s.title}</span>
                              {soundName === s.title && (
                                <Check className="h-3.5 w-3.5 shrink-0 text-[#FE2C55]" />
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-[0.8125rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                      {mode === 'reel' ? 'Caption' : 'Description'}
                    </label>
                    <div className="rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 focus-within:border-[#0866FF] dark:border-white/[0.14] dark:bg-[#242526]">
                      <HashtagTextarea
                        rows={3}
                        value={content}
                        onChange={setContent}
                        placeholder={
                          mode === 'reel'
                            ? 'Write a short caption and add #hashtags...'
                            : 'Tell viewers what this video is about... Use #hashtags'
                        }
                        textStyleClass="text-[0.9375rem] leading-[1.48]"
                      />
                    </div>
                    {inlineAutocompleteTags.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {inlineAutocompleteTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => completeInlineHashtag(tag)}
                            className="shrink-0 rounded-lg bg-[#EBF5FF] px-2.5 py-1 text-[0.8125rem] font-semibold text-[#0866FF] hover:bg-[#DCEBFF] dark:bg-[#263951] dark:text-[#5AA7FF]"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Clean single-list interactive rows */}
              <div className="divide-y divide-black/[0.07] border-t border-black/[0.07] dark:divide-white/[0.08] dark:border-white/[0.08] md:border-t-0">
                {/* Audience row (Video & Reel mode — Post has it inline next to avatar) */}
                {(mode === 'video' || mode === 'reel') && (
                  <div className="flex min-h-[52px] items-center justify-between gap-3 py-2">
                    <span className="flex items-center gap-3 text-[0.875rem] font-medium">
                      <AudienceIcon className="h-4.5 w-4.5 text-[#65676B] dark:text-[#B0B3B8]" />
                      <span>Visibility</span>
                    </span>
                    <select
                      aria-label="Visibility"
                      value={audience}
                      onChange={(e) => setAudience(e.target.value as Audience)}
                      className="cursor-pointer rounded-lg bg-[#F0F2F5] px-3 py-1.5 text-[0.8125rem] font-semibold focus:outline-none dark:bg-[#2F3031]"
                    >
                      <option value="public">Public</option>
                      <option value="friends">Friends</option>
                      <option value="only_me">Only me</option>
                    </select>
                  </div>
                )}

                {/* Hashtags row */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => togglePanel('hashtags')}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left text-[0.875rem] font-medium"
                  >
                    <span className="flex items-center gap-3">
                      <Hash className="h-4.5 w-4.5 text-[#0866FF] dark:text-[#5AA7FF]" />
                      <span>Hashtags</span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-[#65676B] transition-transform ${
                        activePanel === 'hashtags' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {activePanel === 'hashtags' && (
                    <div className="space-y-2.5 pb-3 pt-1">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          insertHashtag(customTag);
                          setCustomTag('');
                        }}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          value={customTag}
                          onChange={(e) => setCustomTag(e.target.value)}
                          placeholder="Add a hashtag (e.g. weekend)"
                          className="min-w-0 flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-2 text-[0.875rem] focus:border-[#0866FF] focus:outline-none dark:border-white/[0.14] dark:bg-[#242526]"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-[#0866FF] px-3.5 py-2 text-[0.8125rem] font-semibold text-white hover:bg-[#075CE6]"
                        >
                          Add
                        </button>
                      </form>
                      <div className="flex flex-wrap gap-1.5">
                        {allSuggestedTags.slice(0, 10).map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => insertHashtag(tag)}
                            className="rounded-lg bg-[#EBF5FF] px-2.5 py-1 text-[0.8125rem] font-semibold text-[#0866FF] transition-colors hover:bg-[#DCEBFF] dark:bg-[#263951] dark:text-[#5AA7FF]"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Location row */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => togglePanel('location')}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left text-[0.875rem] font-medium"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <MapPin className="h-4.5 w-4.5 shrink-0 text-[#F5533D]" />
                      <span className="truncate">{location.trim() || 'Location'}</span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#65676B] transition-transform ${
                        activePanel === 'location' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {activePanel === 'location' && (
                    <div className="flex items-center gap-2 pb-3 pt-1">
                      <input
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="City, neighborhood, or venue"
                        className="min-w-0 flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-2 text-[0.875rem] focus:border-[#0866FF] focus:outline-none dark:border-white/[0.14] dark:bg-[#242526]"
                      />
                      {location && (
                        <button
                          type="button"
                          onClick={() => setLocation('')}
                          className="text-[0.8125rem] font-medium text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Feeling row (Post mode) */}
                {mode === 'post' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => togglePanel('feeling')}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left text-[0.875rem] font-medium"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Smile className="h-4.5 w-4.5 shrink-0 text-[#E59A00]" />
                        <span className="truncate">
                          {feeling ? `Feeling ${feeling}` : 'Feeling or activity'}
                        </span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#65676B] transition-transform ${
                          activePanel === 'feeling' ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {activePanel === 'feeling' && (
                      <div className="flex flex-wrap gap-1.5 pb-3 pt-1">
                        {FEELINGS.map((item) => {
                          const active = feeling === item;
                          return (
                            <button
                              key={item}
                              type="button"
                              onClick={() => {
                                setFeeling(active ? '' : item);
                                setActivePanel(null);
                              }}
                              className={`rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium capitalize transition-colors ${
                                active
                                  ? 'bg-[#0866FF] text-white'
                                  : 'bg-[#F0F2F5] text-[#050505] hover:bg-[#E4E6EB] dark:bg-[#2F3031] dark:text-[#E4E6EB]'
                              }`}
                            >
                              {item}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Link attachment row (Post mode) */}
                {mode === 'post' && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => togglePanel('link')}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left text-[0.875rem] font-medium"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Link2 className="h-4.5 w-4.5 shrink-0 text-[#0866FF] dark:text-[#5AA7FF]" />
                        <span className="truncate">{linkTitle.trim() || linkUrl.trim() || 'Attach link'}</span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#65676B] transition-transform ${
                          activePanel === 'link' ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {activePanel === 'link' && (
                      <div className="space-y-2 pb-3 pt-1">
                        <input
                          type="url"
                          value={linkUrl}
                          onChange={(e) => setLinkUrl(e.target.value)}
                          placeholder="https://example.com"
                          className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-2 text-[0.875rem] focus:border-[#0866FF] focus:outline-none dark:border-white/[0.14] dark:bg-[#242526]"
                        />
                        <input
                          type="text"
                          value={linkTitle}
                          onChange={(e) => setLinkTitle(e.target.value)}
                          placeholder="Optional link label"
                          className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-2 text-[0.875rem] focus:border-[#0866FF] focus:outline-none dark:border-white/[0.14] dark:bg-[#242526]"
                        />
                        {(linkUrl || linkTitle || linkDescription || linkImage) && (
                          <div className="space-y-2">
                            {(linkPreviewLoading || linkImage || linkDescription || linkTitle) && (
                              <div className="overflow-hidden rounded-xl border border-black/[0.1] bg-[#F8FAFC] dark:border-white/[0.12] dark:bg-[#242526]">
                                {linkImage && (
                                  <img
                                    src={linkImage}
                                    alt={linkTitle || linkUrl}
                                    className="max-h-40 w-full object-cover"
                                  />
                                )}
                                <div className="p-2.5">
                                  <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                                    {linkPreviewLoading ? 'Fetching link preview...' : linkUrl}
                                  </p>
                                  {linkTitle && (
                                    <p className="truncate text-[0.875rem] font-bold">{linkTitle}</p>
                                  )}
                                  {linkDescription && (
                                    <p className="mt-0.5 line-clamp-2 text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                                      {linkDescription}
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setDismissedPreviewUrl(linkUrl.trim());
                                setLinkUrl('');
                                setLinkTitle('');
                                setLinkDescription('');
                                setLinkImage('');
                              }}
                              className="text-[0.8125rem] font-medium text-[#65676B] hover:text-[#E41E3F]"
                            >
                              Remove link
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Collapsible advanced video controls (keeps main flow simple) */}
                {(mode === 'video' || mode === 'reel' || hasVideoInPost) && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => setMoreOpen((v) => !v)}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left text-[0.875rem] font-medium text-[#65676B] dark:text-[#B0B3B8]"
                    >
                      <span>More options</span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${moreOpen ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {moreOpen && (
                      <div className="space-y-4 pb-3 pt-1">
                        <label className="flex cursor-pointer items-center justify-between gap-3">
                          <span className="flex items-center gap-3 text-[0.875rem] font-medium text-[#050505] dark:text-[#E4E6EB]">
                            <Download className="h-4 w-4 text-[#65676B] dark:text-[#B0B3B8]" />
                            <span>Allow offline downloads</span>
                          </span>
                          <input
                            type="checkbox"
                            checked={allowDownloads}
                            onChange={(e) => setAllowDownloads(e.target.checked)}
                            className="h-4.5 w-4.5 accent-[#0866FF]"
                          />
                        </label>

                        {(mode === 'video' || mode === 'reel') && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-3 text-[0.875rem] font-medium text-[#050505] dark:text-[#E4E6EB]">
                                <Captions className="h-4 w-4 text-[#65676B] dark:text-[#B0B3B8]" />
                                <span>Subtitles (.vtt)</span>
                              </span>
                              <button
                                type="button"
                                disabled={subtitleUploading}
                                onClick={() => subtitleInputRef.current?.click()}
                                className="rounded-lg bg-[#F0F2F5] px-2.5 py-1 text-[0.75rem] font-semibold text-[#050505] hover:bg-[#E4E6EB] disabled:opacity-50 dark:bg-[#2F3031] dark:text-[#E4E6EB]"
                              >
                                {subtitleUploading ? 'Uploading...' : 'Add track'}
                              </button>
                            </div>

                            {subtitles.length > 0 && (
                              <ul className="space-y-1.5 pl-7">
                                {subtitles.map((track, idx) => (
                                  <li
                                    key={`${track.url}-${idx}`}
                                    className="flex items-center justify-between gap-2 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]"
                                  >
                                    <span className="truncate">{track.label}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSubtitles((prev) => prev.filter((_, i) => i !== idx))
                                      }
                                      aria-label={`Remove ${track.label}`}
                                      className="p-1 hover:text-[#E41E3F]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Mobile thumb-zone bottom Publish bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-black/[0.07] bg-white/95 px-4 py-2.5 pb-[calc(10px+env(safe-area-inset-bottom,0px))] backdrop-blur-md dark:border-white/[0.08] dark:bg-[#1E1F20]/95 md:hidden">
        <button
          type="button"
          disabled={!canPublish || publishMutation.isPending}
          onClick={() => publishMutation.mutate()}
          className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[0.9375rem] font-semibold transition-transform active:scale-[0.985] disabled:cursor-not-allowed disabled:bg-[#E4E6EB] disabled:text-[#8A8D91] dark:disabled:bg-[#3A3B3C] dark:disabled:text-[#7A7D81] ${primaryBtnClass}`}
        >
          {publishMutation.isPending && <Loader2 className="h-4.5 w-4.5 animate-spin" />}
          <span>{primaryLabel}</span>
        </button>
      </div>
    </div>
  );
}
