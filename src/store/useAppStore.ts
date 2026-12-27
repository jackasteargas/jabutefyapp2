import { create } from 'zustand';
import { parseAppUrl, type ParsedAppRoute } from '../lib/appRoutes';
import {
  clearFeedHeightCache,
  clearFeedSnapshots,
  resetAllFeedSeeds,
} from '../lib/feedCache';
import { clearMediaMemoryCache } from '../lib/mediaCache';
import {
  loadNativeCachedUser,
  loadNativeSessionToken,
  loadUiScalePreset,
  saveNativeCachedUser,
  saveNativeSessionToken,
  saveUiScalePreset,
  type UiScalePreset,
} from '../lib/mobileRuntime';

export interface SelfUser {
  id: number;
  uid: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  dateOfBirth: string | null;
  location: string;
  workplace: string;
  education: string;
  website: string;
  role: string;
  isMainAdmin?: boolean;
  permissions?: string[];
  roleLabel?: string;
  status: string;
  emailVerified: boolean;
  isVerified?: boolean;
  privacyPosts: 'public' | 'friends' | 'only_me';
  privacyFriendRequests: 'everyone' | 'friends_of_friends';
  privacyFriendsList: 'public' | 'friends' | 'only_me';
  privacySearchable: boolean;
  privacyComments: 'everyone' | 'friends';
  showOnlineStatus: boolean;
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyFriendRequests: boolean;
  notifyMessages: boolean;
  createdAt: string;
}

export type NavSection =
  | 'home'
  | 'reels'
  | 'video'
  | 'events'
  | 'messages'
  | 'saved'
  | 'memories'
  | 'profile'
  | 'settings'
  | 'search'
  | 'menu'
  | 'notifications'
  | 'downloads'
  | 'create'
  | 'dashboard'
  | 'admin';

export type HomeFeedFilter = 'for_you' | 'trending' | 'following';

export type PrivacySectionId = 'summary' | 'privacy' | 'controls' | 'storage' | 'terms';

export type CreateMode = 'post' | 'video' | 'reel';

export interface CreateContext {
  mode: CreateMode;
  eventId?: number;
  contextLabel?: string;
  presetSound?: string;
  initialPanel?: 'location' | 'link' | 'feeling' | 'hashtags' | null;
}

export interface NavigateOptions {
  username?: string;
  eventId?: number;
  conversationId?: number | null;
  searchQuery?: string;
  watchPostId?: number;
  watchFormat?: 'video' | 'reel';
  videoTab?: 'videos' | 'reels';
  postId?: number;
  openComments?: boolean;
  create?: Partial<CreateContext>;
}

export interface MiniPlayerState {
  postId: number;
  mediaId: number;
  mediaUrl: string;
  thumbnailUrl?: string;
  title: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  currentTime: number;
  muted: boolean;
}

export interface LiveToast {
  id: string;
  title: string;
  body: string;
  avatarUrl?: string;
  avatarName?: string;
  emojiBadge?: string;
  navTarget: NavSection;
  navOpts?: NavigateOptions;
  createdAt: number;
}

interface SavedRoute {
  nav: NavSection;
  opts?: NavigateOptions;
  scrollY?: number;
  homeFeedFilter?: HomeFeedFilter;
}

interface AppState {
  token: string | null;
  user: SelfUser | null;
  authReady: boolean;
  authModalOpen: boolean;
  authPromptReason: string | null;
  onboardingNewUser: boolean;
  darkMode: boolean;
  uiScale: UiScalePreset;
  activeNav: NavSection;
  homeFeedFilter: HomeFeedFilter;
  homeRefreshSeed: string;
  homeFeedLimit: number;
  homeSelectedTag: string;
  homeScrollY: number;
  topNavHidden: boolean;
  feedTabsHidden: boolean;
  lastNavDirection: -1 | 0 | 1;
  homeTapNonce: number;
  navHistory: SavedRoute[];
  prevNonMenuRoute: SavedRoute;
  prevCreateRoute: SavedRoute;
  prevNonReelsRoute: SavedRoute;
  createContext: CreateContext;
  profileUsername: string | null;
  selectedEventId: number | null;
  selectedConversationId: number | null;
  searchQuery: string;
  wsConnected: boolean;
  miniPlayer: MiniPlayerState | null;
  pendingWatchPostId: number | null;
  pendingWatchFormat: 'video' | 'reel' | null;
  pendingVideoTab: 'videos' | 'reels' | null;
  isWatchPlayerOpen: boolean;
  pendingPostId: number | null;
  pendingPostOpenComments: boolean;
  inspectPostId: number | null;
  privacyModalOpen: boolean;
  privacyTab: PrivacySectionId;
  toasts: LiveToast[];
  adminEvents: Array<{ id: string; event: string; summary: string; severity: 'info' | 'warning' | 'danger'; createdAt: number }>;
  videoQueue: Array<{ postId: number; mediaId: number; mediaUrl: string; thumbnailUrl?: string; title: string; authorName: string; durationSec?: number }>;
  queueIndex: number;

  setSession: (token: string | null, user: SelfUser | null) => void;
  setUser: (user: SelfUser | null) => void;
  setAuthReady: (ready: boolean) => void;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  openPrivacyCenter: (tab?: PrivacySectionId) => void;
  setPrivacyTab: (tab: PrivacySectionId) => void;
  closePrivacyCenter: () => void;
  setOnboardingNewUser: (open: boolean) => void;
  toggleDarkMode: () => void;
  setUiScale: (scale: UiScalePreset) => void;
  setHomeFeedFilter: (filter: HomeFeedFilter) => void;
  setHomeRefreshSeed: (seed: string) => void;
  setHomeFeedLimit: (limit: number | ((prev: number) => number)) => void;
  setHomeSelectedTag: (tag: string) => void;
  setHomeScrollY: (y: number) => void;
  setTopNavHidden: (hidden: boolean) => void;
  setFeedTabsHidden: (hidden: boolean) => void;
  navigate: (nav: NavSection, opts?: NavigateOptions) => void;
  applyUrlRoute: (route: ParsedAppRoute) => void;
  goBack: () => void;
  triggerHomeTap: () => void;
  openCreate: (ctx?: Partial<CreateContext>) => void;
  closeCreate: () => void;
  leaveReels: () => void;
  toggleMobileMenu: () => void;
  setWsConnected: (connected: boolean) => void;
  setMiniPlayer: (player: MiniPlayerState | null) => void;
  updateMiniPlayer: (patch: Partial<MiniPlayerState>) => void;
  clearPendingWatchPostId: () => void;
  clearPendingVideoTab: () => void;
  setWatchPlayerOpen: (open: boolean) => void;
  clearPendingPost: () => void;
  openPostInspector: (postId: number) => void;
  closePostInspector: () => void;
  pushToast: (toast: Omit<LiveToast, 'id' | 'createdAt'>) => void;
  dismissToast: (id: string) => void;
  pushAdminEvent: (ev: { event: string; summary: string; severity?: 'info' | 'warning' | 'danger' }) => void;
  setVideoQueue: (
    items: Array<{ postId: number; mediaId: number; mediaUrl: string; thumbnailUrl?: string; title: string; authorName: string; durationSec?: number }>,
    startIndex?: number
  ) => void;
  enqueueNext: (item: { postId: number; mediaId: number; mediaUrl: string; thumbnailUrl?: string; title: string; authorName: string; durationSec?: number }) => void;
  addToQueue: (item: { postId: number; mediaId: number; mediaUrl: string; thumbnailUrl?: string; title: string; authorName: string; durationSec?: number }) => void;
  removeFromQueue: (postId: number) => void;
  clearQueue: () => void;
  signOutState: () => void;
}

function captureRoute(state: AppState): SavedRoute {
  return {
    nav: state.activeNav === 'menu' ? 'home' : state.activeNav,
    scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
    homeFeedFilter: state.homeFeedFilter,
    opts: {
      username: state.profileUsername ?? undefined,
      eventId: state.selectedEventId ?? undefined,
      conversationId: state.selectedConversationId ?? undefined,
      searchQuery: state.searchQuery || undefined,
    },
  };
}

function restoreScrollOffset(y?: number) {
  if (typeof window === 'undefined') return;
  const targetY = typeof y === 'number' && Number.isFinite(y) ? Math.max(0, y) : 0;
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior });
    });
  });
}

function isSameRouteSnapshot(a: SavedRoute, nav: NavSection, opts?: NavigateOptions): boolean {
  if (a.nav !== nav) return false;
  return (
    (a.opts?.username ?? null) === (opts?.username ?? null) &&
    (a.opts?.eventId ?? null) === (opts?.eventId ?? null) &&
    (a.opts?.conversationId ?? null) === (opts?.conversationId ?? null)
  );
}

const PRIMARY_TAB_ORDER: NavSection[] = ['home', 'reels', 'video', 'notifications', 'profile'];

function computeNavDirection(from: NavSection, to: NavSection): -1 | 0 | 1 {
  if (from === to) return 0;
  const fromIdx = PRIMARY_TAB_ORDER.indexOf(from);
  const toIdx = PRIMARY_TAB_ORDER.indexOf(to);
  if (fromIdx === -1 || toIdx === -1) return 0;
  return toIdx > fromIdx ? 1 : -1;
}

const AUTH_REQUIRED_REASONS: Partial<Record<NavSection, string>> = {
  messages: 'Sign in to send and read messages',
  saved: 'Sign in to view your saved posts',
  memories: 'Sign in to view your memories',
  notifications: 'Sign in to view your notifications',
  settings: 'Sign in to manage account settings',
  create: 'Sign in to create posts, videos, or reels',
  dashboard: 'Sign in to view your creator analytics',
  admin: 'Sign in to access the admin dashboard',
};

function getInitialRouteSnapshot(): ParsedAppRoute {
  if (typeof window === 'undefined') return { nav: 'home' };
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { nav: 'downloads' };
    }
    const parsed = parseAppUrl(window.location.pathname + window.location.search);
    if (parsed) return parsed;
  } catch {
    // Ignore storage/URL errors
  }
  return { nav: 'home' };
}

const initialRouteSnapshot = getInitialRouteSnapshot();

function getInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem('jabutefy_theme');
    const isDark = saved !== 'light';
    document.documentElement.classList.toggle('dark', isDark);
    return isDark;
  } catch {
    return true;
  }
}

function createHomeRefreshSeed(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

const initialNativeToken = loadNativeSessionToken();

export const useAppStore = create<AppState>((set) => ({
  token: initialNativeToken,
  user: initialNativeToken ? loadNativeCachedUser<SelfUser>() : null,
  authReady: false,
  authModalOpen: false,
  authPromptReason: null,
  onboardingNewUser: false,
  darkMode: getInitialDarkMode(),
  uiScale: loadUiScalePreset(),
  activeNav: initialRouteSnapshot.nav,
  homeFeedFilter: initialRouteSnapshot.homeFeedFilter ?? 'for_you',
  homeRefreshSeed: createHomeRefreshSeed(),
  homeFeedLimit: 15,
  homeSelectedTag: '',
  homeScrollY: 0,
  topNavHidden: false,
  feedTabsHidden: false,
  lastNavDirection: 0,
  homeTapNonce: 0,
  navHistory: [],
  prevNonMenuRoute: { nav: 'home' },
  prevCreateRoute: { nav: 'home' },
  prevNonReelsRoute: { nav: 'home' },
  createContext: { mode: 'post' },
  profileUsername: initialRouteSnapshot.opts?.username ?? null,
  selectedEventId: initialRouteSnapshot.opts?.eventId ?? null,
  selectedConversationId: initialRouteSnapshot.opts?.conversationId ?? null,
  searchQuery: initialRouteSnapshot.opts?.searchQuery ?? '',
  wsConnected: false,
  miniPlayer: null,
  pendingWatchPostId: initialRouteSnapshot.opts?.watchPostId ?? null,
  pendingWatchFormat: initialRouteSnapshot.opts?.watchFormat ?? null,
  pendingVideoTab: initialRouteSnapshot.opts?.videoTab ?? null,
  isWatchPlayerOpen: false,
  pendingPostId: initialRouteSnapshot.opts?.postId ?? null,
  pendingPostOpenComments: Boolean(initialRouteSnapshot.opts?.openComments),
  inspectPostId: null,
  privacyModalOpen: false,
  privacyTab: 'summary',
  toasts: [],
  videoQueue: [],
  queueIndex: 0,

  setSession: (token, user) => {
    saveNativeSessionToken(token);
    saveNativeCachedUser(token && user ? user : null);
    set((state) => ({
      token,
      user,
      authModalOpen: user ? false : state.authModalOpen,
      authPromptReason: user ? null : state.authPromptReason,
    }));
  },
  setUser: (user) => {
    saveNativeCachedUser(user);
    set({ user });
  },
  setAuthReady: (authReady) => set({ authReady }),
  openAuthModal: (reason) =>
    set({
      authModalOpen: true,
      authPromptReason: reason || 'Sign in to continue',
    }),
  closeAuthModal: () =>
    set({
      authModalOpen: false,
      authPromptReason: null,
    }),
  openPrivacyCenter: (tab = 'summary') =>
    set({
      privacyModalOpen: true,
      privacyTab: tab,
    }),
  setPrivacyTab: (privacyTab) => set({ privacyTab }),
  closePrivacyCenter: () =>
    set({
      privacyModalOpen: false,
    }),
  setOnboardingNewUser: (onboardingNewUser) => set({ onboardingNewUser }),
  toggleDarkMode: () =>
    set((state) => {
      const next = !state.darkMode;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next);
      }
      try {
        window.localStorage.setItem('jabutefy_theme', next ? 'dark' : 'light');
      } catch {
        // Ignore storage errors
      }
      return { darkMode: next };
    }),
  setUiScale: (scale) => {
    const saved = saveUiScalePreset(scale);
    set({ uiScale: saved });
  },
  setHomeFeedFilter: (homeFeedFilter) => set({ homeFeedFilter }),
  setHomeRefreshSeed: (homeRefreshSeed) => set({ homeRefreshSeed }),
  setHomeFeedLimit: (next) =>
    set((state) => ({
      homeFeedLimit: typeof next === 'function' ? next(state.homeFeedLimit) : next,
    })),
  setHomeSelectedTag: (homeSelectedTag) => set({ homeSelectedTag }),
  setHomeScrollY: (homeScrollY) => set({ homeScrollY }),
  setTopNavHidden: (topNavHidden) =>
    set((state) => (state.topNavHidden === topNavHidden ? state : { topNavHidden })),
  setFeedTabsHidden: (feedTabsHidden) =>
    set((state) => (state.feedTabsHidden === feedTabsHidden ? state : { feedTabsHidden })),
  navigate: (activeNav, opts) =>
    set((state) => {
      if (!state.user) {
        const navReason = AUTH_REQUIRED_REASONS[activeNav];
        if (navReason) {
          return {
            authModalOpen: true,
            authPromptReason: navReason,
          };
        }
        if (activeNav === 'profile' && !opts?.username) {
          return {
            authModalOpen: true,
            authPromptReason: 'Sign in to view your profile',
          };
        }
      }

      const currentScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      const currentSnapshot: SavedRoute = {
        nav: state.activeNav,
        scrollY: currentScrollY,
        homeFeedFilter: state.homeFeedFilter,
        opts: {
          username: state.profileUsername ?? undefined,
          eventId: state.selectedEventId ?? undefined,
          conversationId: state.selectedConversationId ?? undefined,
          searchQuery: state.searchQuery || undefined,
        },
      };

      const changedDestination = !isSameRouteSnapshot(currentSnapshot, activeNav, opts);
      const nextHistory =
        changedDestination && state.activeNav !== 'create'
          ? [...state.navHistory.slice(-29), currentSnapshot]
          : state.navHistory;

      const nextHomeScrollY =
        changedDestination && state.activeNav === 'home' ? currentScrollY : state.homeScrollY;

      if (changedDestination) {
        if (activeNav === 'home') {
          restoreScrollOffset(nextHomeScrollY);
        } else {
          restoreScrollOffset(0);
        }
      }

      return {
        activeNav,
        homeScrollY: nextHomeScrollY,
        topNavHidden: false,
        feedTabsHidden: false,
        lastNavDirection: computeNavDirection(state.activeNav, activeNav),
        navHistory: nextHistory,
        prevNonMenuRoute:
          activeNav === 'menu'
            ? state.activeNav !== 'menu'
              ? captureRoute(state)
              : state.prevNonMenuRoute
            : state.prevNonMenuRoute,
        prevCreateRoute:
          activeNav === 'create'
            ? state.activeNav !== 'create'
              ? captureRoute(state)
              : state.prevCreateRoute
            : state.prevCreateRoute,
        prevNonReelsRoute:
          activeNav === 'reels'
            ? state.activeNav !== 'reels'
              ? captureRoute(state)
              : state.prevNonReelsRoute
            : state.prevNonReelsRoute,
        createContext:
          activeNav === 'create' && opts?.create
            ? { mode: opts.create.mode ?? 'post', ...opts.create }
            : state.createContext,
        profileUsername: opts?.username ?? (activeNav === 'profile' ? state.profileUsername : null),
        selectedEventId: opts?.eventId ?? (activeNav === 'events' ? state.selectedEventId : null),
        selectedConversationId:
          opts && 'conversationId' in opts
            ? opts.conversationId ?? null
            : activeNav === 'messages'
              ? state.selectedConversationId
              : null,
        searchQuery: opts?.searchQuery ?? state.searchQuery,
        pendingWatchPostId: opts?.watchPostId ?? state.pendingWatchPostId,
        pendingWatchFormat:
          opts?.watchPostId !== undefined ? opts.watchFormat ?? null : state.pendingWatchFormat,
        pendingVideoTab: opts?.videoTab ?? state.pendingVideoTab,
        isWatchPlayerOpen: activeNav === 'video' || activeNav === 'reels' ? state.isWatchPlayerOpen : false,
        pendingPostId: opts?.postId ?? (activeNav === 'home' ? state.pendingPostId : null),
        pendingPostOpenComments:
          opts?.postId !== undefined ? Boolean(opts.openComments) : state.pendingPostOpenComments,
      };
    }),
  applyUrlRoute: (route) =>
    set((state) => {
      const targetNav = route.nav;
      if (!state.user) {
        const navReason = AUTH_REQUIRED_REASONS[targetNav];
        if (navReason) {
          return {
            authModalOpen: true,
            authPromptReason: navReason,
          };
        }
        if (targetNav === 'profile' && !route.opts?.username) {
          return {
            authModalOpen: true,
            authPromptReason: 'Sign in to view your profile',
          };
        }
      }
      return {
        activeNav: targetNav,
        homeFeedFilter: route.homeFeedFilter ?? state.homeFeedFilter,
        lastNavDirection: computeNavDirection(state.activeNav, targetNav),
        profileUsername: route.opts?.username ?? null,
        selectedEventId: route.opts?.eventId ?? null,
        selectedConversationId: route.opts?.conversationId ?? null,
        searchQuery: route.opts?.searchQuery ?? state.searchQuery,
        pendingWatchPostId: route.opts?.watchPostId ?? null,
        pendingWatchFormat: route.opts?.watchFormat ?? null,
        pendingVideoTab: route.opts?.videoTab ?? null,
        isWatchPlayerOpen: false,
        pendingPostId: route.opts?.postId ?? null,
        pendingPostOpenComments: Boolean(route.opts?.openComments),
        inspectPostId: null,
      };
    }),
  goBack: () =>
    set((state) => {
      const historyCopy = [...state.navHistory];
      const previous = historyCopy.pop();
      if (!previous) {
        restoreScrollOffset(state.activeNav === 'home' ? 0 : state.homeScrollY);
        return {
          activeNav: 'home',
          topNavHidden: false,
          feedTabsHidden: false,
          lastNavDirection: -1,
          navHistory: [],
          profileUsername: null,
          selectedEventId: null,
          selectedConversationId: null,
          isWatchPlayerOpen: false,
        };
      }
      const targetScroll =
        previous.nav === 'home' ? (previous.scrollY ?? state.homeScrollY) : previous.scrollY;
      restoreScrollOffset(targetScroll);
      return {
        activeNav: previous.nav,
        topNavHidden: false,
        feedTabsHidden: false,
        lastNavDirection: -1,
        navHistory: historyCopy,
        homeFeedFilter: previous.homeFeedFilter ?? state.homeFeedFilter,
        profileUsername: previous.opts?.username ?? null,
        selectedEventId: previous.opts?.eventId ?? null,
        selectedConversationId: previous.opts?.conversationId ?? null,
        searchQuery: previous.opts?.searchQuery ?? state.searchQuery,
        pendingWatchPostId: null,
        pendingWatchFormat: null,
        isWatchPlayerOpen: false,
      };
    }),
  triggerHomeTap: () =>
    set((state) => ({
      homeTapNonce: state.homeTapNonce + 1,
      topNavHidden: false,
      feedTabsHidden: false,
    })),
  openCreate: (ctx) =>
    set((state) => {
      if (!state.user) {
        return {
          authModalOpen: true,
          authPromptReason: 'Sign in to create posts, videos, or reels',
        };
      }
      const nextHomeScrollY =
        state.activeNav === 'home' && typeof window !== 'undefined'
          ? window.scrollY
          : state.homeScrollY;
      return {
        prevCreateRoute: state.activeNav !== 'create' ? captureRoute(state) : state.prevCreateRoute,
        createContext: {
          mode: ctx?.mode ?? 'post',
          eventId: ctx?.eventId,
          contextLabel: ctx?.contextLabel,
          presetSound: ctx?.presetSound,
          initialPanel: ctx?.initialPanel ?? null,
        },
        activeNav: 'create',
        homeScrollY: nextHomeScrollY,
        topNavHidden: false,
        feedTabsHidden: false,
        lastNavDirection: 0,
        isWatchPlayerOpen: false,
      };
    }),
  closeCreate: () =>
    set((state) => {
      const back = state.prevCreateRoute || { nav: 'home' as NavSection };
      const targetNav = back.nav === 'create' ? ('home' as NavSection) : back.nav;
      if (targetNav === 'home') {
        restoreScrollOffset(back.scrollY ?? state.homeScrollY);
      }
      return {
        activeNav: targetNav,
        topNavHidden: false,
        feedTabsHidden: false,
        lastNavDirection: 0,
        profileUsername: back.opts?.username ?? null,
        selectedEventId: back.opts?.eventId ?? null,
        selectedConversationId: back.opts?.conversationId ?? null,
        searchQuery: back.opts?.searchQuery ?? state.searchQuery,
        pendingVideoTab:
          targetNav === 'video'
            ? 'videos'
            : targetNav === 'reels'
              ? 'reels'
              : state.pendingVideoTab,
        isWatchPlayerOpen: false,
      };
    }),
  leaveReels: () =>
    set((state) => {
      const back = state.prevNonReelsRoute || { nav: 'home' as NavSection };
      const targetNav = back.nav === 'reels' ? ('home' as NavSection) : back.nav;
      if (targetNav === 'home') {
        restoreScrollOffset(back.scrollY ?? state.homeScrollY);
      }
      return {
        activeNav: targetNav,
        topNavHidden: false,
        feedTabsHidden: false,
        lastNavDirection: -1,
        profileUsername: back.opts?.username ?? null,
        selectedEventId: back.opts?.eventId ?? null,
        selectedConversationId: back.opts?.conversationId ?? null,
        searchQuery: back.opts?.searchQuery ?? state.searchQuery,
        pendingWatchPostId: null,
        pendingWatchFormat: null,
        isWatchPlayerOpen: false,
      };
    }),
  toggleMobileMenu: () =>
    set((state) => {
      if (state.activeNav === 'menu') {
        const back = state.prevNonMenuRoute || { nav: 'home' as NavSection };
        if (back.nav === 'home') {
          restoreScrollOffset(back.scrollY ?? state.homeScrollY);
        }
        return {
          activeNav: back.nav,
          topNavHidden: false,
          feedTabsHidden: false,
          lastNavDirection: 0,
          profileUsername: back.opts?.username ?? null,
          selectedEventId: back.opts?.eventId ?? null,
          selectedConversationId: back.opts?.conversationId ?? null,
          searchQuery: back.opts?.searchQuery ?? state.searchQuery,
          isWatchPlayerOpen: false,
        };
      }
      const nextHomeScrollY =
        state.activeNav === 'home' && typeof window !== 'undefined'
          ? window.scrollY
          : state.homeScrollY;
      return {
        prevNonMenuRoute: captureRoute(state),
        activeNav: 'menu',
        homeScrollY: nextHomeScrollY,
        topNavHidden: false,
        feedTabsHidden: false,
        lastNavDirection: 0,
        isWatchPlayerOpen: false,
      };
    }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setMiniPlayer: (miniPlayer) => set({ miniPlayer }),
  updateMiniPlayer: (patch) =>
    set((state) => ({
      miniPlayer: state.miniPlayer ? { ...state.miniPlayer, ...patch } : null,
    })),
  clearPendingWatchPostId: () => set({ pendingWatchPostId: null, pendingWatchFormat: null }),
  clearPendingVideoTab: () => set({ pendingVideoTab: null }),
  setWatchPlayerOpen: (isWatchPlayerOpen) => set({ isWatchPlayerOpen }),
  clearPendingPost: () => set({ pendingPostId: null, pendingPostOpenComments: false }),
  openPostInspector: (inspectPostId) => set({ inspectPostId }),
  closePostInspector: () => set({ inspectPostId: null }),
  pushToast: (toast) =>
    set((state) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const next = [{ ...toast, id, createdAt: Date.now() }, ...state.toasts].slice(0, 3);
      return { toasts: next };
    }),
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
  setVideoQueue: (items, startIndex = 0) =>
    set({
      videoQueue: items,
      queueIndex: Math.max(0, Math.min(startIndex, Math.max(0, items.length - 1))),
    }),
  enqueueNext: (item) =>
    set((state) => {
      const filtered = state.videoQueue.filter((q) => q.postId !== item.postId);
      const insertAt = Math.min(filtered.length, state.queueIndex + 1);
      const next = [...filtered];
      next.splice(insertAt, 0, item);
      return { videoQueue: next };
    }),
  addToQueue: (item) =>
    set((state) => {
      if (state.videoQueue.some((q) => q.postId === item.postId)) return state;
      return { videoQueue: [...state.videoQueue, item] };
    }),
  removeFromQueue: (postId) =>
    set((state) => {
      const idx = state.videoQueue.findIndex((q) => q.postId === postId);
      if (idx === -1) return state;
      const next = state.videoQueue.filter((q) => q.postId !== postId);
      let nextIdx = state.queueIndex;
      if (idx < nextIdx) nextIdx = Math.max(0, nextIdx - 1);
      if (nextIdx >= next.length) nextIdx = Math.max(0, next.length - 1);
      return { videoQueue: next, queueIndex: nextIdx };
    }),
  clearQueue: () => set({ videoQueue: [], queueIndex: 0 }),
  adminEvents: [],
  pushAdminEvent: (ev) =>
    set((state) => ({
      adminEvents: [
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          event: ev.event,
          summary: ev.summary,
          severity: ev.severity || 'info',
          createdAt: Date.now(),
        },
        ...state.adminEvents,
      ].slice(0, 40),
    })),
  signOutState: () => {
    saveNativeSessionToken(null);
    saveNativeCachedUser(null);
    clearFeedSnapshots();
    resetAllFeedSeeds();
    clearFeedHeightCache();
    clearMediaMemoryCache();
    set({
      token: null,
      user: null,
      activeNav: 'home',
      homeFeedFilter: 'for_you',
      homeRefreshSeed: createHomeRefreshSeed(),
      homeFeedLimit: 15,
      homeSelectedTag: '',
      homeScrollY: 0,
      topNavHidden: false,
      feedTabsHidden: false,
      navHistory: [],
      prevNonMenuRoute: { nav: 'home' },
      prevCreateRoute: { nav: 'home' },
      prevNonReelsRoute: { nav: 'home' },
      createContext: { mode: 'post' },
      profileUsername: null,
      selectedConversationId: null,
      wsConnected: false,
      miniPlayer: null,
      pendingWatchPostId: null,
      pendingWatchFormat: null,
      pendingVideoTab: null,
      isWatchPlayerOpen: false,
      pendingPostId: null,
      pendingPostOpenComments: false,
      inspectPostId: null,
      toasts: [],
      videoQueue: [],
      queueIndex: 0,
      onboardingNewUser: false,
    });
  },
}));
