import type { HomeFeedFilter, NavSection, NavigateOptions } from '../store/useAppStore';

export interface ParsedAppRoute {
  nav: NavSection;
  opts?: NavigateOptions;
  homeFeedFilter?: HomeFeedFilter;
}

export interface AppUrlState {
  activeNav: NavSection;
  homeFeedFilter?: HomeFeedFilter;
  profileUsername?: string | null;
  selectedEventId?: number | null;
  selectedConversationId?: number | null;
  searchQuery?: string;
  pendingWatchPostId?: number | null;
  pendingWatchFormat?: 'video' | 'reel' | null;
  pendingPostId?: number | null;
  pendingPostOpenComments?: boolean;
  inspectPostId?: number | null;
}

const STATIC_ROUTE_MAP: Record<string, NavSection> = {
  '/saved': 'saved',
  '/memories': 'memories',
  '/notifications': 'notifications',
  '/settings': 'settings',
  '/downloads': 'downloads',
  '/create': 'create',
  '/dashboard': 'dashboard',
  '/admin': 'admin',
  '/menu': 'menu',
  '/messages': 'messages',
  '/events': 'events',
  '/search': 'search',
  '/reels': 'reels',
  '/watch': 'video',
  '/videos': 'video',
};

function parsePositiveInt(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function parseAppUrl(rawInput: string): ParsedAppRoute | null {
  if (!rawInput) return null;
  let pathname = '/';
  let search = '';
  try {
    const parsed = rawInput.startsWith('http://') || rawInput.startsWith('https://') || rawInput.includes('://')
      ? new URL(rawInput)
      : new URL(rawInput.startsWith('/') ? rawInput : `/${rawInput}`, 'https://jabutefy.local');
    pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    search = parsed.search;
  } catch {
    return null;
  }

  const params = new URLSearchParams(search);
  const navParam = params.get('nav');
  if (navParam === 'downloads' || params.get('offline') === '1') {
    return { nav: 'downloads' };
  }

  // Legacy query-param post deep links: /?post=123&comments=1
  const legacyPostId = parsePositiveInt(params.get('post'));
  if (pathname === '/' && legacyPostId) {
    return {
      nav: 'home',
      opts: {
        postId: legacyPostId,
        openComments: params.get('comments') === '1',
      },
    };
  }

  if (pathname === '/' || pathname === '/index.html') {
    const rawFilter = params.get('filter');
    const homeFeedFilter: HomeFeedFilter | undefined =
      rawFilter === 'trending' || rawFilter === 'following' || rawFilter === 'for_you'
        ? rawFilter
        : undefined;
    return { nav: 'home', homeFeedFilter };
  }

  // /post/:id
  const postMatch = /^\/post\/(\d+)$/i.exec(pathname);
  if (postMatch) {
    const postId = parsePositiveInt(postMatch[1]);
    if (postId) {
      return {
        nav: 'home',
        opts: {
          postId,
          openComments: params.get('comments') === '1',
        },
      };
    }
  }

  // /@username or /u/username
  const atMatch = /^\/@([a-zA-Z0-9_]{1,40})$/.exec(decodeURIComponent(pathname));
  if (atMatch) {
    return { nav: 'profile', opts: { username: atMatch[1] } };
  }
  const uMatch = /^\/u\/([a-zA-Z0-9_]{1,40})$/i.exec(decodeURIComponent(pathname));
  if (uMatch) {
    return { nav: 'profile', opts: { username: uMatch[1] } };
  }

  // /reels/:id
  const reelMatch = /^\/reels\/(\d+)$/i.exec(pathname);
  if (reelMatch) {
    const watchPostId = parsePositiveInt(reelMatch[1]);
    if (watchPostId) {
      return {
        nav: 'reels',
        opts: { watchPostId, watchFormat: 'reel', videoTab: 'reels' },
      };
    }
  }

  // /watch/:id or /videos/:id
  const watchMatch = /^\/(?:watch|videos)\/(\d+)$/i.exec(pathname);
  if (watchMatch) {
    const watchPostId = parsePositiveInt(watchMatch[1]);
    if (watchPostId) {
      return {
        nav: 'video',
        opts: { watchPostId, watchFormat: 'video', videoTab: 'videos' },
      };
    }
  }

  // /messages/:conversationId
  const msgMatch = /^\/messages\/(\d+)$/i.exec(pathname);
  if (msgMatch) {
    const conversationId = parsePositiveInt(msgMatch[1]);
    if (conversationId) {
      return { nav: 'messages', opts: { conversationId } };
    }
  }

  // /events/:eventId
  const eventMatch = /^\/events\/(\d+)$/i.exec(pathname);
  if (eventMatch) {
    const eventId = parsePositiveInt(eventMatch[1]);
    if (eventId) {
      return { nav: 'events', opts: { eventId } };
    }
  }

  const staticNav = STATIC_ROUTE_MAP[pathname.toLowerCase()];
  if (staticNav) {
    if (staticNav === 'search') {
      const q = params.get('q') || '';
      return { nav: 'search', opts: { searchQuery: q } };
    }
    if (staticNav === 'reels') {
      return { nav: 'reels', opts: { videoTab: 'reels' } };
    }
    if (staticNav === 'video') {
      return { nav: 'video', opts: { videoTab: 'videos' } };
    }
    return { nav: staticNav };
  }

  return null;
}

export function buildAppUrl(state: AppUrlState): string {
  const modalPostId = state.inspectPostId ?? state.pendingPostId;
  if (state.activeNav === 'home' && modalPostId) {
    return state.pendingPostOpenComments
      ? `/post/${modalPostId}?comments=1`
      : `/post/${modalPostId}`;
  }
  if (state.inspectPostId) {
    return `/post/${state.inspectPostId}`;
  }

  switch (state.activeNav) {
    case 'home': {
      if (state.homeFeedFilter && state.homeFeedFilter !== 'for_you') {
        return `/?filter=${encodeURIComponent(state.homeFeedFilter)}`;
      }
      return '/';
    }
    case 'profile':
      return state.profileUsername
        ? `/@${encodeURIComponent(state.profileUsername)}`
        : '/';
    case 'reels':
      return state.pendingWatchPostId && state.pendingWatchFormat !== 'video'
        ? `/reels/${state.pendingWatchPostId}`
        : '/reels';
    case 'video':
      return state.pendingWatchPostId
        ? `/watch/${state.pendingWatchPostId}`
        : '/watch';
    case 'messages':
      return state.selectedConversationId
        ? `/messages/${state.selectedConversationId}`
        : '/messages';
    case 'events':
      return state.selectedEventId
        ? `/events/${state.selectedEventId}`
        : '/events';
    case 'search': {
      const q = (state.searchQuery || '').trim();
      return q ? `/search?q=${encodeURIComponent(q)}` : '/search';
    }
    case 'saved':
      return '/saved';
    case 'memories':
      return '/memories';
    case 'notifications':
      return '/notifications';
    case 'settings':
      return '/settings';
    case 'downloads':
      return '/downloads';
    case 'create':
      return '/create';
    case 'dashboard':
      return '/dashboard';
    case 'admin':
      return '/admin';
    case 'menu':
      return '/menu';
    default:
      return '/';
  }
}

export function getPublicAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin;
    if (origin.startsWith('http://') || origin.startsWith('https://')) {
      return origin;
    }
  }
  return 'https://jabutefy.vercel.app';
}

export function buildSharePostUrl(postId: number, origin = getPublicAppOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/post/${postId}`;
}

export function buildShareReelUrl(postId: number, origin = getPublicAppOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/reels/${postId}`;
}

export function buildShareProfileUrl(username: string, origin = getPublicAppOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/@${encodeURIComponent(username)}`;
}

