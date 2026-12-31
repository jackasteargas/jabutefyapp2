import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getOrCreateSupabaseClient } from '../lib/supabase';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Gift,
  HardDriveDownload,
  Home,
  LayoutGrid,
  LogOut,
  MailOpen,
  Menu,
  Moon,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sun,
  Trash2,
  Type,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  UI_SCALE_OPTIONS,
  getBuildTimeLiveServerUrl,
  getFetchCredentials,
  isAndroidNativeApp,
  isBundledCapacitorOrigin,
  resolveApiUrl,
} from '../lib/mobileRuntime';
import { useOnlineStatus } from '../lib/offlineDownloads';
import {
  patchAuthorFollowInCaches,
  patchUserCountsInCaches,
  type FollowStatusValue,
  type UserFollowCountsPatch,
} from '../lib/realtimeCache';
import { resolveNotificationRoute } from '../lib/notificationRoute';
import { prefetchRoute } from '../lib/routePrefetch';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useAppStore, type NavSection } from '../store/useAppStore';
import { KithWordmark } from './AuthGate';
import { Avatar, FacebookReelsIcon, ListRowsSkeleton, VerifiedBadge, WatchVideoIcon, formatRelativeTime } from './ui/Primitives';
import { FloatingMiniPlayer } from './ui/FloatingMiniPlayer';
import { LiveToastStack } from './ui/LiveToastStack';
import { QuickSearchPanel, type QuickSearchHandle } from './ui/QuickSearchPanel';

function MessengerBoltIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.145 2 11.259c0 2.913 1.454 5.512 3.726 7.21V22l3.405-1.869c.909.252 1.872.388 2.869.388 5.523 0 10-4.145 10-9.26C22 6.145 17.523 2 12 2zm1.007 12.463l-2.548-2.717-4.97 2.717 5.467-5.803 2.61 2.717 4.908-2.717-5.467 5.803z" />
    </svg>
  );
}

function useSecretAdminLongPress(isAdmin: boolean, onSecretTrigger: () => void) {
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (!isAdmin || (e.pointerType === 'mouse' && e.button !== 0)) return;
      clearTimer();
      firedRef.current = false;
      timerRef.current = window.setTimeout(() => {
        firedRef.current = true;
        onSecretTrigger();
      }, 650);
    },
    onPointerUp: clearTimer,
    onPointerLeave: clearTimer,
    onPointerCancel: clearTimer,
    consumeIfFired: () => {
      clearTimer();
      if (firedRef.current) {
        firedRef.current = false;
        return true;
      }
      return false;
    },
  };
}

export function MobileMenuView() {
  const user = useAppStore((s) => s.user);
  const darkMode = useAppStore((s) => s.darkMode);
  const toggleDarkMode = useAppStore((s) => s.toggleDarkMode);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const navigate = useAppStore((s) => s.navigate);
  const homeFeedFilter = useAppStore((s) => s.homeFeedFilter);
  const setHomeFeedFilter = useAppStore((s) => s.setHomeFeedFilter);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const openPrivacyCenter = useAppStore((s) => s.openPrivacyCenter);
  const signOutState = useAppStore((s) => s.signOutState);
  const queryClient = useQueryClient();

  const isAdmin =
    user?.role === 'super_admin' || user?.role === 'admin' || user?.role === 'moderator';
  const menuDashboardPress = useSecretAdminLongPress(isAdmin, () => navigate('admin'));

  const handleSignOut = async () => {
    await Promise.allSettled([
      getOrCreateSupabaseClient()?.auth.signOut(),
      fetch(resolveApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: getFetchCredentials(),
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }),
    ]);
    signOutState();
    queryClient.clear();
  };

  const tiles: Array<{
    id: NavSection;
    label: string;
    subtitle?: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'reels',
      label: 'Reels',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F43F5E]/12 text-[#F43F5E]">
          <FacebookReelsIcon className="h-5 w-5" />
        </span>
      ),
    },
    {
      id: 'video',
      label: 'Videos',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fb-blue)]/12 text-[var(--fb-blue)]">
          <WatchVideoIcon className="h-5 w-5" />
        </span>
      ),
    },
    {
      id: 'downloads',
      label: 'Offline Downloads',
      subtitle: 'Watch offline',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#31A24C]/12 text-[#31A24C]">
          <HardDriveDownload className="h-5 w-5" />
        </span>
      ),
    },
    {
      id: 'saved',
      label: 'Saved',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#A033FF]/12 text-[#A033FF]">
          <Bookmark className="h-5 w-5 fill-current" />
        </span>
      ),
    },
  ];

  return (
    <div className="px-3 py-3 sm:px-0">
      {/* Header matching Screenshot 1 right panel */}
      <div className="flex items-center justify-between pb-3">
        <h1 className="text-[1.3125rem] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
          Menu
        </h1>
        <button
          type="button"
          onClick={() => navigate('search', { searchQuery: '' })}
          aria-label="Search"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink)] hover:bg-[var(--fb-button-hover)]"
        >
          <Search className="h-5 w-5" />
        </button>
      </div>

      {/* User profile shortcut row */}
      {user && (
        <button
          type="button"
          onClick={() => navigate('profile', { username: user.username })}
          className="mb-3.5 flex w-full items-center gap-3 rounded-xl bg-[var(--fb-surface)] p-3 text-left fb-card-shadow transition-colors hover:bg-[var(--fb-surface-alt)]"
        >
          <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
          <div className="min-w-0 flex-1">
            <p className="inline-flex max-w-full items-center gap-1 truncate text-[1rem] font-bold text-[var(--fb-ink)]">
              <span className="truncate">{user.fullName}</span>
              {user.isVerified && <VerifiedBadge size="sm" />}
            </p>
            <p className="text-[0.8125rem] text-[var(--fb-ink-muted)]">See your profile</p>
          </div>
        </button>
      )}

      {/* Home Feed Filter Selector (moved from top of Home feed) */}
      <div className="mb-3.5">
        <p className="mb-2 px-1 text-[0.75rem] font-bold uppercase tracking-wider text-[var(--fb-ink-muted)]">
          Feed
        </p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['for_you', 'For you'],
              ['trending', 'Trending'],
              ['following', 'Following'],
            ] as const
          ).map(([key, label]) => {
            const isActive = homeFeedFilter === key;
            return (
              <button
                key={key}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  setHomeFeedFilter(key);
                  navigate('home');
                }}
                className={`flex min-h-[42px] items-center justify-center rounded-xl border text-[0.8125rem] font-bold transition-colors active:scale-95 ${
                  isActive
                    ? 'border-[var(--fb-blue)] bg-[var(--fb-blue)]/10 text-[var(--fb-blue)]'
                    : 'border-[var(--fb-border)] bg-[var(--fb-surface)] text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2-Column Shortcut Tile Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onPointerEnter={() =>
              prefetchRoute(tile.id, queryClient, {
                isAuthenticated: Boolean(user),
                homeFilter: useAppStore.getState().homeFeedFilter,
                viewerId: user?.id ?? null,
              })
            }
            onTouchStart={() =>
              prefetchRoute(tile.id, queryClient, {
                isAuthenticated: Boolean(user),
                homeFilter: useAppStore.getState().homeFeedFilter,
                viewerId: user?.id ?? null,
              })
            }
            onClick={() => navigate(tile.id)}
            className="flex flex-col items-start gap-2 rounded-xl bg-[var(--fb-surface)] p-3.5 text-left fb-card-shadow transition-[transform,background-color] duration-150 active:scale-[0.97] hover:bg-[var(--fb-surface-alt)]"
          >
            {tile.icon}
            <div>
              <p className="text-[length:var(--apk-menu-sub-size)] font-semibold text-[var(--fb-ink)]">
                {tile.label}
              </p>
              {tile.subtitle && (
                <p className="text-[length:var(--apk-post-meta-sm-size)] text-[var(--fb-ink-muted)]">{tile.subtitle}</p>
              )}
            </div>
          </button>
        ))}

        {user && (
          <button
            type="button"
            onPointerEnter={() => prefetchRoute('dashboard', queryClient, { isAuthenticated: true })}
            onTouchStart={() => prefetchRoute('dashboard', queryClient, { isAuthenticated: true })}
            onPointerDown={menuDashboardPress.onPointerDown}
            onPointerUp={menuDashboardPress.onPointerUp}
            onPointerLeave={menuDashboardPress.onPointerLeave}
            onPointerCancel={menuDashboardPress.onPointerCancel}
            onClick={() => {
              if (menuDashboardPress.consumeIfFired()) return;
              navigate('dashboard');
            }}
            className="flex select-none flex-col items-start gap-2 rounded-xl bg-[var(--fb-surface)] p-3.5 text-left fb-card-shadow transition-[transform,background-color] duration-150 active:scale-[0.97] hover:bg-[var(--fb-surface-alt)]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fb-blue)]/12 text-[var(--fb-blue)]">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[0.875rem] font-semibold text-[var(--fb-ink)]">
                Dashboard
              </p>
              <p className="text-[0.75rem] text-[var(--fb-ink-muted)]">Content insights</p>
            </div>
          </button>
        )}
      </div>

      {/* Settings, Privacy, Appearance & Log Out */}
      <div className="mt-4 space-y-2.5 border-t border-[var(--fb-border)] pt-3">
        <button
          type="button"
          onClick={() => navigate('settings')}
          className="flex min-h-[48px] w-full items-center gap-3 rounded-xl bg-[var(--fb-surface)] px-3.5 py-3 text-left text-[length:var(--apk-menu-text-size)] font-semibold text-[var(--fb-ink)] fb-card-shadow hover:bg-[var(--fb-surface-alt)]"
        >
          <Settings className="h-5 w-5 text-[var(--fb-ink-muted)]" />
          <span>Settings &amp; privacy</span>
        </button>

        <button
          type="button"
          onClick={() => openPrivacyCenter('summary')}
          className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl bg-[var(--fb-surface)] px-3.5 py-3 text-left text-[length:var(--apk-menu-text-size)] font-semibold text-[var(--fb-ink)] fb-card-shadow hover:bg-[var(--fb-surface-alt)]"
        >
          <span className="flex items-center gap-3">
            <Shield className="h-5 w-5 text-[var(--fb-blue)]" />
            <span>Privacy Center &amp; Legal</span>
          </span>
          <span className="text-xs font-medium text-[var(--fb-ink-muted)]">Policy &amp; Terms</span>
        </button>

        <button
          type="button"
          onClick={toggleDarkMode}
          className="flex min-h-[48px] w-full items-center justify-between rounded-xl bg-[var(--fb-surface)] px-3.5 py-3 text-left text-[length:var(--apk-menu-text-size)] font-semibold text-[var(--fb-ink)] fb-card-shadow hover:bg-[var(--fb-surface-alt)]"
        >
          <span className="flex items-center gap-3">
            {darkMode ? (
              <Sun className="h-5 w-5 text-[#F7B125]" />
            ) : (
              <Moon className="h-5 w-5 text-[var(--fb-ink-muted)]" />
            )}
            <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
          </span>
          <span className="text-xs font-medium text-[var(--fb-ink-muted)]">
            {darkMode ? 'On' : 'Off'}
          </span>
        </button>

        <div className="flex min-h-[52px] w-full items-center justify-between gap-2 rounded-xl bg-[var(--fb-surface)] px-3.5 py-2.5 fb-card-shadow">
          <span className="flex items-center gap-3 text-[length:var(--apk-menu-text-size)] font-semibold text-[var(--fb-ink)]">
            <Type className="h-5 w-5 text-[var(--fb-ink-muted)]" />
            <span>Text size</span>
          </span>
          <div
            role="group"
            aria-label="Text size"
            className="flex items-center gap-1 rounded-lg bg-[var(--fb-surface-alt)] p-1"
          >
            {UI_SCALE_OPTIONS.map((opt) => {
              const active = uiScale === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-label={opt.label}
                  aria-pressed={active}
                  onClick={() => setUiScale(opt.value)}
                  className={`min-h-[34px] min-w-[34px] rounded-md px-2 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[var(--fb-surface)] text-[var(--fb-blue)] fb-card-shadow'
                      : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {user ? (
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-2 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--fb-button)] py-2.5 text-[length:var(--apk-menu-text-size)] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
          >
            <LogOut className="h-4 w-4" />
            <span>Log out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal('Sign in to continue')}
            className="mt-2 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#0866FF] py-2.5 text-[length:var(--apk-menu-text-size)] font-semibold text-white transition-colors hover:bg-[#075CE6]"
          >
            <span>Sign in</span>
          </button>
        )}

        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 pt-2 text-[0.75rem] text-[var(--fb-ink-muted)]">
          <button
            type="button"
            onClick={() => openPrivacyCenter('privacy')}
            className="hover:text-[var(--fb-ink)] hover:underline"
          >
            Privacy Policy
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => openPrivacyCenter('terms')}
            className="hover:text-[var(--fb-ink)] hover:underline"
          >
            Terms
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => openPrivacyCenter('storage')}
            className="hover:text-[var(--fb-ink)] hover:underline"
          >
            Storage
          </button>
          <span aria-hidden="true">·</span>
          <span>jabutefy © {new Date().getFullYear()}</span>
        </div>
      </div>
    </div>
  );
}

export function MobileNotificationsView() {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  useEffect(() => {
    if (openMenuId === null) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('[data-notif-menu="true"]')) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{
        notifications: Array<{
          id: number;
          type: string;
          entityType: string;
          entityId: number | null;
          message: string;
          isRead: boolean;
          createdAt: string;
          actor?: { username: string; fullName: string; avatarUrl: string } | null;
        }>;
        unreadCount: number;
      }>('/api/notifications'),
    enabled: Boolean(user),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markUnreadMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/notifications/${id}/unread`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const deleteNotifMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const items = notificationsQuery.data?.notifications || [];
  const unread = notificationsQuery.data?.unreadCount || 0;

  return (
    <div className="min-h-[60vh] bg-[var(--fb-surface)] fb-card-shadow sm:rounded-xl">
      <div className="flex items-center justify-between px-4 py-3.5">
        <h1 className="text-[1.25rem] font-bold tracking-[-0.02em] text-[var(--fb-ink)]">
          Notifications
        </h1>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => markAllReadMutation.mutate()}
            className="text-[0.8125rem] font-semibold text-[var(--fb-blue)] hover:underline"
          >
            Mark all as read
          </button>
        )}
      </div>

      {notificationsQuery.isLoading ? (
        <ListRowsSkeleton rows={6} />
      ) : items.length === 0 ? (
        <p className="px-4 py-12 text-center text-sm text-[var(--fb-ink-muted)]">
          No notifications yet. You&apos;re all caught up.
        </p>
      ) : (
        <div className="divide-y divide-[var(--fb-border)]/70">
          {items.map((n, idx) => (
            <div
              key={n.id}
              className={`relative flex items-center gap-1 pr-2 transition-colors hover:bg-[var(--fb-surface-alt)] ${
                !n.isRead ? 'bg-[var(--fb-blue-soft)]/70' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (!n.isRead) markReadMutation.mutate(n.id);
                  const target = resolveNotificationRoute(n);
                  navigate(target.nav, target.opts);
                }}
                className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
              >
                <Avatar
                  src={n.actor?.avatarUrl}
                  name={n.actor?.fullName || 'jabutefy'}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[length:var(--apk-menu-sub-size)] leading-snug text-[var(--fb-ink)]">
                    {n.message}
                  </p>
                  <p
                    className={`mt-0.5 text-[length:var(--apk-post-meta-sm-size)] font-medium ${
                      !n.isRead ? 'text-[var(--fb-blue)]' : 'text-[var(--fb-ink-muted)]'
                    }`}
                  >
                    {formatRelativeTime(n.createdAt)}
                  </p>
                </div>
              </button>

              {!n.isRead && (
                <span className="mr-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--fb-blue)]" />
              )}

              <div className="relative shrink-0" data-notif-menu="true">
                <button
                  type="button"
                  aria-label="Notification options"
                  aria-expanded={openMenuId === n.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuId((prev) => (prev === n.id ? null : n.id));
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--fb-ink-muted)] transition-colors hover:bg-[var(--fb-button)] hover:text-[var(--fb-ink)] active:scale-95"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>

                {openMenuId === n.id && (
                  <div
                    role="menu"
                    className={`animate-popover-in absolute right-0 z-40 w-48 overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] py-1 shadow-[0_10px_24px_rgba(7,19,48,0.18)] dark:shadow-[0_14px_30px_rgba(0,0,0,0.65)] ${
                      items.length > 2 && idx >= items.length - 2
                        ? 'bottom-full mb-1'
                        : 'top-full mt-1'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        if (n.isRead) {
                          markUnreadMutation.mutate(n.id);
                        } else {
                          markReadMutation.mutate(n.id);
                        }
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                    >
                      {n.isRead ? (
                        <MailOpen className="h-3.5 w-3.5 text-[var(--fb-ink-muted)]" />
                      ) : (
                        <Check className="h-3.5 w-3.5 text-[var(--fb-blue)]" />
                      )}
                      <span>{n.isRead ? 'Mark as unread' : 'Mark as read'}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        deleteNotifMutation.mutate(n.id);
                      }}
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[#F4212E] hover:bg-[#F4212E]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove notification</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const user = useAppStore((s) => s.user);
  const darkMode = useAppStore((s) => s.darkMode);
  const toggleDarkMode = useAppStore((s) => s.toggleDarkMode);
  const activeNav = useAppStore((s) => s.activeNav);
  const lastNavDirection = useAppStore((s) => s.lastNavDirection);
  const profileUsername = useAppStore((s) => s.profileUsername);
  const isWatchPlayerOpen = useAppStore((s) => s.isWatchPlayerOpen);
  const topNavHidden = useAppStore((s) => s.topNavHidden);
  const setTopNavHidden = useAppStore((s) => s.setTopNavHidden);
  const navHistoryCount = useAppStore((s) => s.navHistory.length);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const triggerHomeTap = useAppStore((s) => s.triggerHomeTap);
  const openCreate = useAppStore((s) => s.openCreate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const openPrivacyCenter = useAppStore((s) => s.openPrivacyCenter);
  const toggleMobileMenu = useAppStore((s) => s.toggleMobileMenu);
  const signOutState = useAppStore((s) => s.signOutState);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const queryClient = useQueryClient();
  const isLargeDesktop = useMediaQuery('(min-width: 1024px)');
  const isOnline = useOnlineStatus();

  const [searchInput, setSearchInput] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [leftNavExpanded, setLeftNavExpanded] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [openNotifMenuId, setOpenNotifMenuId] = useState<number | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [swipeDragX, setSwipeDragX] = useState(0);
  const desktopSearchRef = useRef<QuickSearchHandle | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const brandTapRef = useRef<{ count: number; lastTs: number }>({ count: 0, lastTs: 0 });
  const lastHeaderScrollYRef = useRef(0);
  const showRightSidebar =
    isLargeDesktop &&
    activeNav !== 'video' &&
    activeNav !== 'reels' &&
    activeNav !== 'create' &&
    activeNav !== 'messages' &&
    activeNav !== 'dashboard' &&
    activeNav !== 'admin';

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{
        notifications: Array<{
          id: number;
          type: string;
          entityType: string;
          entityId: number | null;
          message: string;
          isRead: boolean;
          createdAt: string;
          actor?: { username: string; fullName: string; avatarUrl: string } | null;
        }>;
        unreadCount: number;
      }>('/api/notifications'),
    enabled: Boolean(user),
  });

  const conversationsQuery = useQuery({
    queryKey: ['conversations'],
    queryFn: () =>
      apiFetch<{
        conversations: Array<{ id: number; unreadCount: number }>;
      }>('/api/conversations'),
    enabled: Boolean(user),
  });

  const sponsoredQuery = useQuery({
    queryKey: ['sponsored'],
    queryFn: () =>
      apiFetch<{
        items: Array<{ id: number; title: string; subtitle: string; imageUrl: string; targetUrl: string }>;
      }>('/api/sponsored'),
    enabled: showRightSidebar,
  });

  const birthdaysQuery = useQuery({
    queryKey: ['birthdays'],
    queryFn: () =>
      apiFetch<{
        birthdays: Array<{ id: number; username: string; fullName: string; isToday: boolean }>;
      }>('/api/users/birthdays'),
    enabled: Boolean(user && showRightSidebar),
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
          isVerified?: boolean;
        }>;
      }>('/api/users/suggestions'),
    enabled: Boolean(user && showRightSidebar),
  });

  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () =>
      apiFetch<{
        friends: Array<{
          id: number;
          username: string;
          fullName: string;
          avatarUrl: string;
          isOnline: boolean;
          isVerified?: boolean;
        }>;
      }>('/api/friends'),
    enabled: Boolean(user && showRightSidebar),
  });

  const addFriendMutation = useMutation({
    mutationFn: (targetUserId: number) =>
      apiFetch<{ status?: string; counts?: UserFollowCountsPatch[] }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      }),
    onSuccess: (res, targetUserId) => {
      const nextStatus: FollowStatusValue =
        res.status === 'accepted' ? 'friends' : 'outgoing';
      patchAuthorFollowInCaches(queryClient, targetUserId, nextStatus);
      if (res.counts && res.counts.length > 0) {
        patchUserCountsInCaches(queryClient, res.counts, user?.id);
      }
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['creator-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['creator-insights'] });
    },
  });

  const openChatMutation = useMutation({
    mutationFn: (participantId: number) =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [participantId] }),
      }),
    onSuccess: (d) => navigate('messages', { conversationId: d.conversationId }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markUnreadMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/notifications/${id}/unread`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const deleteNotifMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  useEffect(() => {
    if (openNotifMenuId === null) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('[data-notif-menu="true"]')) {
        setOpenNotifMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenNotifMenuId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openNotifMenuId]);

  const handleSignOut = async () => {
    await Promise.allSettled([
      getOrCreateSupabaseClient()?.auth.signOut(),
      fetch(resolveApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: getFetchCredentials(),
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }),
    ]);
    signOutState();
    queryClient.clear();
  };

  const unreadNotifs = notificationsQuery.data?.unreadCount || 0;
  const unreadMsgs = (conversationsQuery.data?.conversations || []).reduce(
    (sum, c) => sum + (c.unreadCount || 0),
    0
  );

  const centerNavItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'reels', label: 'Reels', icon: FacebookReelsIcon },
    { id: 'video', label: 'Videos', icon: WatchVideoIcon },
  ];

  const leftItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
    bg?: string;
  }> = [
    { id: 'reels', label: 'Reels', icon: FacebookReelsIcon, color: 'text-[#F43F5E]' },
    { id: 'video', label: 'Videos', icon: WatchVideoIcon, color: 'text-[var(--fb-blue)]' },
    { id: 'saved', label: 'Saved', icon: Bookmark, color: 'text-[#A033FF]' },
    { id: 'downloads', label: 'Downloads', icon: HardDriveDownload, color: 'text-[#31A24C]' },
  ];

  const visibleLeft = leftItems;
  const isAdmin =
    user?.role === 'super_admin' || user?.role === 'admin' || user?.role === 'moderator';

  const leftDashboardPress = useSecretAdminLongPress(isAdmin, () => navigate('admin'));
  const accountDashboardPress = useSecretAdminLongPress(isAdmin, () => {
    setAccountOpen(false);
    navigate('admin');
  });

  const submitSearch = (qStr: string) => {
    const trimmed = qStr.trim();
    if (!trimmed) return;
    setSearchInput(trimmed);
    setSearchFocused(false);
    setMobileSearchOpen(false);
    navigate('search', { searchQuery: trimmed });
  };

  const handleHomeNavClick = () => {
    setMobileSearchOpen(false);
    if (activeNav === 'home') {
      triggerHomeTap();
    } else {
      navigate('home');
    }
  };

  const isMainAdmin = user?.role === 'super_admin';

  const handleBrandLogoTap = () => {
    if (!isMainAdmin) {
      handleHomeNavClick();
      return;
    }
    const now = Date.now();
    const prev = brandTapRef.current;
    const nextCount = now - prev.lastTs <= 2200 ? prev.count + 1 : 1;
    brandTapRef.current = { count: nextCount, lastTs: now };
    if (nextCount >= 5) {
      brandTapRef.current = { count: 0, lastTs: 0 };
      apiFetch<{ allowed: boolean }>('/api/admin/panel-access', { method: 'POST' })
        .then((res) => {
          if (res?.allowed) {
            setMobileSearchOpen(false);
            navigate('admin');
          } else {
            handleHomeNavClick();
          }
        })
        .catch(() => {
          handleHomeNavClick();
        });
      return;
    }
    handleHomeNavClick();
  };

  const warmRoute = (nav: NavSection) => {
    prefetchRoute(nav, queryClient, {
      username: nav === 'profile' ? user?.username : undefined,
      isAuthenticated: Boolean(user),
      homeFilter: useAppStore.getState().homeFeedFilter,
      viewerId: user?.id ?? null,
    });
  };

  // Prevent background page scroll and support Escape dismissal while the mobile search sheet is open
  useEffect(() => {
    if (!mobileSearchOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSearchOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileSearchOpen]);

  const viewTransitionClass =
    activeNav === 'create'
      ? 'animate-view-sheet'
      : lastNavDirection > 0
        ? 'animate-view-right'
        : lastNavDirection < 0
          ? 'animate-view-left'
          : 'animate-view-fade';
  const viewTransitionKey =
    activeNav === 'profile' ? `profile-${profileUsername || user?.username || 'me'}` : activeNav;

  const isAndroidApk = isAndroidNativeApp();
  const handleReconnectLive = () => {
    const liveUrl = getBuildTimeLiveServerUrl();
    if (isAndroidApk && !isBundledCapacitorOrigin() && liveUrl) {
      window.location.replace(liveUrl);
      return;
    }
    window.location.reload();
  };
  const isReels = activeNav === 'video' || activeNav === 'reels';
  const isCreate = activeNav === 'create';
  const isAdminView = activeNav === 'admin';
  const isOwnProfile =
    activeNav === 'profile' && (!profileUsername || profileUsername === user?.username);
  const showMobileBottomNav =
    !isAdminView &&
    !isCreate &&
    !isWatchPlayerOpen &&
    (activeNav === 'home' ||
      activeNav === 'video' ||
      activeNav === 'messages' ||
      activeNav === 'notifications' ||
      isOwnProfile);
  const bottomNavVisible =
    activeNav === 'messages' || activeNav === 'video' ? true : topNavHidden;
  const showBackNavControls = !showMobileBottomNav && !isReels && !isCreate && !isAdminView;

  // Hide top navigation cleanly when scrolling down and bring it back when scrolling up
  useEffect(() => {
    const keepVisible =
      isReels ||
      isCreate ||
      isAdminView ||
      mobileSearchOpen ||
      notifOpen ||
      accountOpen ||
      menuOpen ||
      searchFocused;
    const setFeedTabsHidden = useAppStore.getState().setFeedTabsHidden;
    if (keepVisible) {
      setTopNavHidden(false);
      setFeedTabsHidden(false);
      return;
    }

    lastHeaderScrollYRef.current = typeof window !== 'undefined' ? Math.max(0, window.scrollY) : 0;
    const syncTimer = window.setTimeout(() => {
      lastHeaderScrollYRef.current = typeof window !== 'undefined' ? Math.max(0, window.scrollY) : 0;
    }, 90);

    let scrollRaf: number | null = null;
    const handleScroll = () => {
      if (scrollRaf !== null) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        const y = Math.max(0, window.scrollY);
        const delta = y - lastHeaderScrollYRef.current;

        if (y <= 16) {
          setTopNavHidden(false);
          setFeedTabsHidden(false);
          lastHeaderScrollYRef.current = y;
          return;
        }

        if (delta > 4 && y > 24) {
          setTopNavHidden(true);
          setFeedTabsHidden(true);
          lastHeaderScrollYRef.current = y;
        } else if (delta < -4) {
          setTopNavHidden(false);
          setFeedTabsHidden(true);
          lastHeaderScrollYRef.current = y;
        }
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.clearTimeout(syncTimer);
      if (scrollRaf !== null) window.cancelAnimationFrame(scrollRaf);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [
    activeNav,
    isReels,
    isCreate,
    isAdminView,
    mobileSearchOpen,
    notifOpen,
    accountOpen,
    menuOpen,
    searchFocused,
    setTopNavHidden,
  ]);

  // Horizontal swipe gesture on mobile to jump smoothly across bottom navigation tabs
  const swipeOrder: NavSection[] = ['home', 'reels', 'video', 'messages', 'profile'];
  const canSwipeNav =
    !isWatchPlayerOpen &&
    !mobileSearchOpen &&
    !notifOpen &&
    !accountOpen &&
    !menuOpen &&
    (activeNav === 'home' ||
      activeNav === 'reels' ||
      activeNav === 'video' ||
      activeNav === 'notifications' ||
      isOwnProfile);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    ignored: boolean;
    axis: 'none' | 'x' | 'y';
  } | null>(null);

  const isInsideHorizontalScroller = (target: EventTarget | null): boolean => {
    let el = target as HTMLElement | null;
    while (el && el !== document.body) {
      const tag = el.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'VIDEO' && el.hasAttribute('controls'))
      ) {
        return true;
      }
      if (el.getAttribute('role') === 'dialog' || el.dataset.noSwipe === 'true') {
        return true;
      }
      if (el.scrollWidth > el.clientWidth + 6) {
        const style = window.getComputedStyle(el);
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
          return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 768 || !canSwipeNav || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      time: Date.now(),
      ignored: isInsideHorizontalScroller(e.target),
      axis: 'none',
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start || start.ignored || !canSwipeNav || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.axis === 'none') {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.1) {
        start.axis = 'y';
        setSwipeDragX(0);
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        start.axis = 'x';
      } else {
        return;
      }
    }

    if (start.axis !== 'x') return;
    const currentIdx = swipeOrder.indexOf(activeNav);
    if (currentIdx === -1) return;
    const atStartEdge = currentIdx === 0 && dx > 0;
    const atEndEdge = currentIdx === swipeOrder.length - 1 && dx < 0;
    const factor = atStartEdge || atEndEdge ? 0.1 : 0.3;
    const clamped = Math.max(-72, Math.min(72, dx * factor));
    setSwipeDragX(clamped);
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    setSwipeDragX(0);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setSwipeDragX(0);
    if (!start || start.ignored || !canSwipeNav || start.axis === 'y' || e.changedTouches.length !== 1) {
      return;
    }
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Math.max(1, Date.now() - start.time);
    const isStandardSwipe = Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25;
    const isQuickFlick = Math.abs(dx) >= 34 && dt < 260 && Math.abs(dx) > Math.abs(dy) * 1.4;
    if (!isStandardSwipe && !isQuickFlick) return;

    const currentIdx = swipeOrder.indexOf(activeNav);
    if (currentIdx === -1) return;
    const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
    if (nextIdx < 0 || nextIdx >= swipeOrder.length) return;
    const nextTab = swipeOrder[nextIdx];
    warmRoute(nextTab);
    if (nextTab === 'profile') {
      if (user) {
        navigate('profile', { username: user.username });
      } else {
        navigate('menu');
      }
    } else {
      navigate(nextTab);
    }
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      className={`min-h-[100dvh] w-full bg-[var(--fb-canvas)] text-[var(--fb-ink)] ${
        isAndroidApk ? 'max-w-full overflow-x-clip' : ''
      }`}
    >
      {/* MOBILE TOP BAR — Slides away on scroll down and returns on scroll up */}
      {!isReels && !isCreate && !isAdminView && (
        <>
          <header
            aria-hidden={topNavHidden}
            className={`fixed left-0 right-0 top-0 z-40 w-full border-b border-[var(--fb-border)] bg-[var(--fb-surface)]/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,opacity] fb-header-shadow md:hidden ${
              topNavHidden
                ? 'pointer-events-none delay-150 -translate-y-full opacity-0'
                : 'delay-0 translate-y-0 opacity-100'
            }`}
          >
            <div className="flex h-[var(--mobile-header-h)] w-full items-center justify-between px-3">
              {mobileSearchOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitSearch(searchInput);
                  }}
                  className="flex w-full items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fb-ink-muted)]" />
                    <input
                      ref={mobileSearchInputRef}
                      type="search"
                      autoFocus
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Search jabutefy"
                      aria-label="Search jabutefy"
                      className="w-full rounded-full bg-[var(--fb-surface-alt)] py-1.5 pl-9 pr-8 text-[0.9375rem] text-[var(--fb-ink)] placeholder:text-[var(--fb-ink-muted)] focus:outline-none"
                    />
                    {searchInput.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput('');
                          mobileSearchInputRef.current?.focus();
                        }}
                        aria-label="Clear search"
                        className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--fb-button)] text-[var(--fb-ink)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileSearchOpen(false)}
                    className="flex h-[44px] shrink-0 items-center px-1.5 text-[0.875rem] font-semibold text-[var(--fb-blue)] active:opacity-70"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    {showBackNavControls ? (
                      <button
                        type="button"
                        onClick={goBack}
                        aria-label="Go back"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--fb-ink)] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[var(--fb-surface-alt)]"
                      >
                        <ArrowLeft className="h-[21px] w-[21px] stroke-[2.2]" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={toggleMobileMenu}
                        aria-label="Open menu"
                        aria-expanded={false}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--fb-ink)] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[var(--fb-surface-alt)]"
                      >
                        <Menu className="h-[22px] w-[22px] stroke-[2.2]" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleBrandLogoTap}
                      aria-label="jabutefy Home"
                      className="flex items-center transition-transform active:scale-[0.97]"
                    >
                      <KithWordmark className="h-[34px]" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onPointerEnter={() => warmRoute('create')}
                      onTouchStart={() => warmRoute('create')}
                      onClick={() => openCreate({ mode: 'post' })}
                      aria-label="Create post"
                      className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--fb-ink)] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[var(--fb-surface-alt)]"
                    >
                      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-[6px] border-[1.9px] border-current">
                        <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onPointerEnter={() => warmRoute('search')}
                      onTouchStart={() => warmRoute('search')}
                      onClick={() => {
                        warmRoute('search');
                        setMobileSearchOpen(true);
                      }}
                      aria-label="Search"
                      className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--fb-ink)] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[var(--fb-surface-alt)]"
                    >
                      <Search className="h-[21px] w-[21px] stroke-[2.2]" />
                    </button>
                    <button
                      type="button"
                      onPointerEnter={() => warmRoute('notifications')}
                      onTouchStart={() => warmRoute('notifications')}
                      onClick={() => {
                        if (!user) {
                          openAuthModal('Sign in to view your notifications');
                          return;
                        }
                        navigate('notifications');
                      }}
                      aria-label="Notifications"
                      className="relative flex h-10 w-10 items-center justify-center rounded-full text-[var(--fb-ink)] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[var(--fb-surface-alt)]"
                    >
                      <Bell className="h-[21px] w-[21px] stroke-[2.2]" />
                      {unreadNotifs > 0 && (
                        <span className="absolute right-0.5 top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[0.6875rem] font-bold text-white font-mono-tabular">
                          {unreadNotifs > 9 ? '9+' : unreadNotifs}
                        </span>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </header>

          {/* MOBILE FULL-SCREEN INSTANT SEARCH & DISCOVERY SHEET */}
          {mobileSearchOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Search jabutefy"
              data-no-swipe="true"
              className="animate-search-sheet fixed inset-x-0 bottom-0 top-[calc(var(--mobile-header-h)+env(safe-area-inset-top,0px))] z-50 overflow-y-auto bg-[var(--fb-surface)] pb-[env(safe-area-inset-bottom,16px)] md:hidden"
            >
              <QuickSearchPanel
                query={searchInput}
                active={mobileSearchOpen}
                variant="sheet"
                onSubmitQuery={submitSearch}
                onSelectUser={(username) => {
                  setMobileSearchOpen(false);
                  navigate('profile', { username });
                }}
              />
            </div>
          )}
        </>
      )}

      {/* DESKTOP TOP STICKY BAR — Full-width 3-zone bar, hides on scroll down and returns on scroll up */}
      <header
        aria-hidden={topNavHidden}
        className={`fixed left-0 right-0 top-0 z-40 hidden h-14 w-full border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-4 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,opacity] fb-header-shadow md:block ${
          topNavHidden
            ? 'pointer-events-none -translate-y-full opacity-0'
            : 'translate-y-0 opacity-100'
        }`}
      >
        <div className="flex h-full w-full items-center justify-between gap-4">
          {/* LEFT: Sidebar Toggle + Optional Back + Wordmark Logo & Search Pill */}
          <div className="flex w-[320px] shrink-0 items-center gap-2 lg:w-[370px] xl:w-[400px]">
            {showBackNavControls && navHistoryCount > 0 && (
              <button
                type="button"
                onClick={goBack}
                aria-label="Go back"
                title="Back"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#050505] transition-colors hover:bg-[#F0F2F5] active:scale-95 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setLeftNavExpanded((v) => !v)}
              aria-label={leftNavExpanded ? 'Collapse navigation sidebar' : 'Expand navigation sidebar'}
              aria-expanded={leftNavExpanded}
              title={leftNavExpanded ? 'Icons only' : 'Show menu labels'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#050505] transition-colors hover:bg-[#F0F2F5] active:scale-95 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={handleBrandLogoTap}
              aria-label="jabutefy Home"
              className="flex shrink-0 items-center transition-transform active:scale-95"
            >
              <KithWordmark className="h-[34px] lg:h-[38px]" />
            </button>

            <div className="relative flex-1">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (desktopSearchRef.current?.selectActive()) return;
                  submitSearch(searchInput);
                }}
                className="relative max-w-[240px]"
              >
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B] dark:text-[#B0B3B8]" />
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => {
                    warmRoute('search');
                    setSearchFocused(true);
                  }}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSearchFocused(true);
                      desktopSearchRef.current?.moveSelection(1);
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSearchFocused(true);
                      desktopSearchRef.current?.moveSelection(-1);
                    } else if (e.key === 'Escape') {
                      setSearchFocused(false);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="Search jabutefy"
                  aria-label="Search jabutefy"
                  className="w-full rounded-full bg-[#F0F2F5] py-2 pl-9 pr-8 text-[0.9375rem] text-[#050505] placeholder:text-[#65676B] focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:placeholder:text-[#B0B3B8]"
                />
                {searchInput.length > 0 && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearchInput('');
                    }}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[#CED0D4] text-[#050505] hover:bg-[#BCC0C4] dark:bg-[#4E4F50] dark:text-[#E4E6EB]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </form>

              {searchFocused && (
                <div className="animate-popover-in absolute left-0 top-11 z-50 w-80 overflow-hidden rounded-xl bg-white shadow-[0_12px_28px_rgba(0,0,0,0.2)] dark:border dark:border-[#3E4042] dark:bg-[#242526]">
                  <QuickSearchPanel
                    ref={desktopSearchRef}
                    query={searchInput}
                    active={searchFocused}
                    variant="popover"
                    useMouseDown
                    onSubmitQuery={submitSearch}
                    onSelectUser={(username) => {
                      setSearchFocused(false);
                      navigate('profile', { username });
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* CENTER: Primary Wide Icon Tabs with Bottom Blue Bar */}
          <nav className="flex h-full flex-1 max-w-[640px] items-center justify-center gap-1" aria-label="Primary">
            {centerNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onPointerEnter={() => warmRoute(item.id)}
                  onClick={() => (item.id === 'home' ? handleHomeNavClick() : navigate(item.id))}
                  className={`relative flex h-full flex-1 max-w-[112px] items-center justify-center transition-[color,background-color,transform] duration-150 active:scale-[0.96] ${
                    isActive
                      ? 'text-[#0866FF]'
                      : 'my-1 h-[calc(100%-8px)] rounded-lg text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <Icon
                    className={`h-[26px] w-[26px] ${
                      isActive ? 'stroke-[2.3]' : 'stroke-[1.75]'
                    }`}
                  />
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-sm bg-[#0866FF]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* RIGHT: 40px Circular Action Buttons */}
          <div className="flex w-[280px] shrink-0 items-center justify-end gap-2 lg:w-[320px]">
            <button
              type="button"
              aria-label="Create"
              title="Create"
              onPointerEnter={() => warmRoute('create')}
              onClick={() => openCreate({ mode: 'post' })}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-[transform,background-color] duration-150 active:scale-95 ${
                isCreate
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]'
              }`}
            >
              <Plus className="h-5 w-5 stroke-[2.4]" />
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Menu"
                onClick={() => {
                  setMenuOpen((v) => !v);
                  setNotifOpen(false);
                  setAccountOpen(false);
                }}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  menuOpen
                    ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                    : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]'
                }`}
              >
                <LayoutGrid className="h-5 w-5" />
              </button>
              {menuOpen && (
                <div className="animate-popover-in absolute right-0 top-12 z-50 w-80 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-canvas)] p-3 shadow-[0_12px_28px_rgba(7,19,48,0.22)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.65)]">
                  <p className="mb-2.5 px-1 text-[1.125rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                    Menu
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {leftItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            navigate(item.id);
                            setMenuOpen(false);
                          }}
                          className="flex flex-col items-start gap-1.5 rounded-lg bg-[var(--fb-surface)] p-3 text-left text-[0.8125rem] font-semibold text-[var(--fb-ink)] fb-card-shadow hover:bg-[var(--fb-surface-alt)]"
                        >
                          <Icon className={`h-5 w-5 ${item.color} ${item.bg || ''}`} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              aria-label="Messenger"
              onClick={() => navigate('messages')}
              className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                activeNav === 'messages'
                  ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                  : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]'
              }`}
            >
              <MessengerBoltIcon className="h-5 w-5" />
              {unreadMsgs > 0 && (
                <span className="absolute -right-1 -top-1 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[0.75rem] font-bold text-white font-mono-tabular">
                  {unreadMsgs > 9 ? '9+' : unreadMsgs}
                </span>
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  if (!user) {
                    openAuthModal('Sign in to view your notifications');
                    return;
                  }
                  setNotifOpen((v) => !v);
                  setMenuOpen(false);
                  setAccountOpen(false);
                }}
                className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  notifOpen
                    ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                    : 'bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]'
                }`}
              >
                <Bell className="h-5 w-5 fill-current" />
                {unreadNotifs > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[0.75rem] font-bold text-white font-mono-tabular">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-popover-in absolute right-0 top-12 z-50 w-[360px] rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] shadow-[0_12px_28px_rgba(7,19,48,0.22)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.65)]">
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-[1.125rem] font-bold tracking-[-0.015em] text-[var(--fb-ink)]">
                      Notifications
                    </span>
                    {unreadNotifs > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllReadMutation.mutate()}
                        className="text-[0.8125rem] font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-96 overflow-y-auto px-2 pb-2">
                    {(notificationsQuery.data?.notifications || []).length === 0 ? (
                      <p className="p-6 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                        You&apos;re all caught up.
                      </p>
                    ) : (
                      (notificationsQuery.data?.notifications || []).map((n, idx, list) => (
                        <div
                          key={n.id}
                          className="relative flex items-center gap-1 rounded-lg pr-1 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (!n.isRead) markReadMutation.mutate(n.id);
                              setNotifOpen(false);
                              setOpenNotifMenuId(null);
                              const target = resolveNotificationRoute(n);
                              navigate(target.nav, target.opts);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2.5 text-left"
                          >
                            <Avatar
                              src={n.actor?.avatarUrl}
                              name={n.actor?.fullName || 'jabutefy'}
                              size="lg"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[0.875rem] leading-snug text-[#050505] dark:text-[#E4E6EB]">
                                {n.message}
                              </p>
                              <p
                                className={`mt-0.5 text-[0.75rem] font-medium ${
                                  !n.isRead
                                    ? 'text-[#0866FF] dark:text-[#5AA7FF]'
                                    : 'text-[#65676B] dark:text-[#B0B3B8]'
                                }`}
                              >
                                {formatRelativeTime(n.createdAt)}
                              </p>
                            </div>
                          </button>

                          {!n.isRead && (
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0866FF]" />
                          )}

                          <div className="relative shrink-0" data-notif-menu="true">
                            <button
                              type="button"
                              aria-label="Notification options"
                              aria-expanded={openNotifMenuId === n.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenNotifMenuId((prev) => (prev === n.id ? null : n.id));
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#E4E6EB] hover:text-[#050505] dark:text-[#B0B3B8] dark:hover:bg-[#4E4F50] dark:hover:text-[#E4E6EB]"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {openNotifMenuId === n.id && (
                              <div
                                role="menu"
                                className={`animate-popover-in absolute right-0 z-50 w-48 overflow-hidden rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] py-1 shadow-[0_10px_24px_rgba(7,19,48,0.2)] dark:shadow-[0_14px_30px_rgba(0,0,0,0.65)] ${
                                  list.length > 2 && idx >= list.length - 2
                                    ? 'bottom-full mb-1'
                                    : 'top-full mt-1'
                                }`}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenNotifMenuId(null);
                                    if (n.isRead) {
                                      markUnreadMutation.mutate(n.id);
                                    } else {
                                      markReadMutation.mutate(n.id);
                                    }
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[var(--fb-ink)] hover:bg-[var(--fb-surface-alt)]"
                                >
                                  {n.isRead ? (
                                    <MailOpen className="h-3.5 w-3.5 text-[var(--fb-ink-muted)]" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5 text-[var(--fb-blue)]" />
                                  )}
                                  <span>{n.isRead ? 'Mark as unread' : 'Mark as read'}</span>
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenNotifMenuId(null);
                                    deleteNotifMutation.mutate(n.id);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem] font-medium text-[#F4212E] hover:bg-[#F4212E]/10"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Remove notification</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {user ? (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Account"
                  onClick={() => {
                    setAccountOpen((v) => !v);
                    setNotifOpen(false);
                    setMenuOpen(false);
                  }}
                  className="relative rounded-full transition-transform active:scale-95"
                >
                  <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-[#E4E6EB] text-[#050505] dark:border-[#242526] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]">
                    <ChevronDown className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                </button>

                {accountOpen && (
                  <div className="animate-popover-in absolute right-0 top-12 z-50 w-80 rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-3 shadow-[0_12px_28px_rgba(7,19,48,0.22)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.65)]">
                    <div className="mb-2 rounded-lg bg-[var(--fb-surface-alt)] p-1">
                      <button
                        type="button"
                        onClick={() => {
                          navigate('profile', { username: user.username });
                          setAccountOpen(false);
                        }}
                        className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-[var(--fb-button)]"
                      >
                        <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
                        <div className="min-w-0">
                          <p className="inline-flex max-w-full items-center gap-1 truncate text-[1rem] font-bold text-[var(--fb-ink)]">
                            <span className="truncate">{user.fullName}</span>
                            {user.isVerified && <VerifiedBadge size="sm" />}
                          </p>
                          <p className="text-[0.8125rem] text-[#0866FF] dark:text-[#5AA7FF]">
                            See your profile
                          </p>
                        </div>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigate('settings');
                        setAccountOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[0.9375rem] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        <Settings className="h-5 w-5" />
                      </span>
                      <span>Settings &amp; privacy</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        openPrivacyCenter('summary');
                      }}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[0.9375rem] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]">
                        <Shield className="h-5 w-5" />
                      </span>
                      <span>Privacy Center &amp; Legal</span>
                    </button>

                    <button
                      type="button"
                      onPointerEnter={() => warmRoute('dashboard')}
                      onPointerDown={accountDashboardPress.onPointerDown}
                      onPointerUp={accountDashboardPress.onPointerUp}
                      onPointerLeave={accountDashboardPress.onPointerLeave}
                      onPointerCancel={accountDashboardPress.onPointerCancel}
                      onClick={() => {
                        if (accountDashboardPress.consumeIfFired()) return;
                        navigate('dashboard');
                        setAccountOpen(false);
                      }}
                      className="flex w-full select-none items-center gap-3 rounded-lg p-2 text-[0.9375rem] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]">
                        <BarChart3 className="h-5 w-5" />
                      </span>
                      <span>Dashboard</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleDarkMode}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[0.9375rem] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                      </span>
                      <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
                    </button>

                    <div className="flex w-full items-center justify-between gap-2 rounded-lg p-2">
                      <span className="flex items-center gap-3 text-[0.9375rem] font-semibold">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                          <Type className="h-5 w-5" />
                        </span>
                        <span>Text size</span>
                      </span>
                      <div
                        role="group"
                        aria-label="Text size"
                        className="flex items-center gap-0.5 rounded-lg bg-[#F0F2F5] p-0.5 dark:bg-[#3A3B3C]"
                      >
                        {UI_SCALE_OPTIONS.map((opt) => {
                          const active = uiScale === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              title={opt.label}
                              aria-label={opt.label}
                              aria-pressed={active}
                              onClick={() => setUiScale(opt.value)}
                              className={`min-h-[28px] min-w-[28px] rounded-md px-1.5 text-xs font-bold transition-colors ${
                                active
                                  ? 'bg-[var(--fb-surface)] text-[var(--fb-blue)] fb-card-shadow'
                                  : 'text-[var(--fb-ink-muted)] hover:text-[var(--fb-ink)]'
                              }`}
                            >
                              {opt.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[0.9375rem] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        <LogOut className="h-5 w-5" />
                      </span>
                      <span>Log out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('Sign in to continue')}
                className="ml-1 rounded-full bg-[#0866FF] px-4 py-2 text-[0.875rem] font-semibold text-white transition-colors hover:bg-[#075CE6]"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Full-Screen Shell (edge-to-edge on Videos/Reels & Create page) */}
      {isReels || isCreate ? (
        <main
          key={viewTransitionKey}
          style={
            swipeDragX !== 0
              ? { transform: `translate3d(${swipeDragX}px, 0, 0)`, transition: 'none' }
              : undefined
          }
          className={`${viewTransitionClass} w-full md:pb-0 md:pt-14 ${
            showMobileBottomNav
              ? 'pb-[calc(42px+env(safe-area-inset-bottom,0px))]'
              : isCreate || activeNav === 'reels'
                ? 'pb-0'
                : 'pb-[env(safe-area-inset-bottom,0px)]'
          }`}
        >
          {children}
        </main>
      ) : (
      <div
        className={`flex w-full justify-between gap-0 sm:gap-3 sm:px-3 md:pb-4 md:pt-[64px] lg:gap-5 lg:px-5 ${
          showMobileBottomNav
            ? 'pb-[calc(42px+env(safe-area-inset-bottom,0px))]'
            : 'pb-[env(safe-area-inset-bottom,0px)]'
        } ${!isAdminView ? 'pt-[calc(var(--mobile-header-h)+env(safe-area-inset-top,0px))] md:pt-[64px]' : 'pt-0'}`}
      >
        {/* Left Sidebar (Desktop) — Expanded with labels by default, toggles to icon rail */}
        <aside
          className={`hidden shrink-0 transition-[width] duration-200 md:block ${
            leftNavExpanded ? 'w-[244px]' : 'w-[60px]'
          }`}
        >
          <div className="sticky top-[64px] space-y-1">
            {user && (
              <button
                type="button"
                title={user.fullName}
                onClick={() => navigate('profile', { username: user.username })}
                className={`flex w-full items-center rounded-xl py-2 transition-colors hover:bg-[#E4E6EB]/70 dark:hover:bg-[#3A3B3C] ${
                  leftNavExpanded ? 'gap-3 px-2.5 text-left' : 'justify-center px-0'
                }`}
              >
                <Avatar src={user.avatarUrl} name={user.fullName} size="sm" />
                {leftNavExpanded && (
                  <span className="inline-flex min-w-0 items-center gap-1 truncate text-[0.9375rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    <span className="truncate">{user.fullName}</span>
                    {user.isVerified && <VerifiedBadge size="xs" />}
                  </span>
                )}
              </button>
            )}

            {visibleLeft.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onPointerEnter={() => warmRoute(item.id)}
                  onClick={() => navigate(item.id)}
                  className={`flex w-full items-center rounded-xl py-2.5 text-[0.9375rem] font-semibold transition-colors ${
                    leftNavExpanded ? 'gap-3 px-2.5 text-left' : 'justify-center px-0'
                  } ${
                    isActive
                      ? 'bg-[#E4E6EB] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                      : 'text-[#050505] hover:bg-[#E4E6EB]/70 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                    <Icon className={`h-[24px] w-[24px] ${item.color} ${item.bg || ''}`} />
                  </span>
                  {leftNavExpanded && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}

            <button
              type="button"
              title="Dashboard"
              aria-label="Dashboard"
              onPointerEnter={() => warmRoute('dashboard')}
              onPointerDown={leftDashboardPress.onPointerDown}
              onPointerUp={leftDashboardPress.onPointerUp}
              onPointerLeave={leftDashboardPress.onPointerLeave}
              onPointerCancel={leftDashboardPress.onPointerCancel}
              onClick={() => {
                if (leftDashboardPress.consumeIfFired()) return;
                navigate('dashboard');
              }}
              className={`flex w-full select-none items-center rounded-xl py-2.5 text-[0.9375rem] font-semibold transition-colors ${
                leftNavExpanded ? 'gap-3 px-2.5 text-left' : 'justify-center px-0'
              } ${
                activeNav === 'dashboard'
                  ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                  : 'text-[#050505] hover:bg-[#E4E6EB]/70 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                <BarChart3 className="h-6 w-6 text-[#0866FF]" />
              </span>
              {leftNavExpanded && <span className="truncate">Dashboard</span>}
            </button>

            {leftNavExpanded && (
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-3 pt-4 text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('privacy')}
                  className="hover:text-[var(--fb-ink)] hover:underline"
                >
                  Privacy
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('terms')}
                  className="hover:text-[var(--fb-ink)] hover:underline"
                >
                  Terms
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('storage')}
                  className="hover:text-[var(--fb-ink)] hover:underline"
                >
                  Storage
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => openPrivacyCenter('controls')}
                  className="hover:text-[var(--fb-ink)] hover:underline"
                >
                  Your Data
                </button>
                <span aria-hidden="true">·</span>
                <span>jabutefy © {new Date().getFullYear()}</span>
              </div>
            )}
          </div>
        </aside>

        {/* Center Column — spacious modern layout expanding when sidebar is collapsed */}
        <main
          className={`min-w-0 flex-1 ${
            activeNav === 'messages' || activeNav === 'admin'
              ? 'w-full'
              : activeNav === 'dashboard'
                ? 'mx-auto w-full max-w-[1160px]'
                : activeNav === 'profile'
                  ? 'mx-auto w-full max-w-[1220px]'
                  : leftNavExpanded
                    ? 'mx-auto w-full max-w-[920px]'
                    : 'mx-auto w-full max-w-[1080px]'
          }`}
        >
          <div
            key={viewTransitionKey}
            style={
              swipeDragX !== 0
                ? { transform: `translate3d(${swipeDragX}px, 0, 0)`, transition: 'none' }
                : undefined
            }
            className={viewTransitionClass}
          >
            {!isOnline && (
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--fb-border)] bg-[var(--fb-surface)] px-3 py-2 text-[0.8125rem] text-[var(--fb-ink)] sm:rounded-xl sm:border">
                <div className="flex min-w-0 items-center gap-2">
                  <WifiOff className="h-4 w-4 shrink-0 text-[#F57C00]" />
                  <span className="truncate font-medium">You&apos;re offline</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {activeNav !== 'downloads' && (
                    <button
                      type="button"
                      onClick={() => navigate('downloads')}
                      className="rounded-lg bg-[var(--fb-blue)] px-3 py-1.5 text-[0.8125rem] font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)]"
                    >
                      Offline Downloads
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReconnectLive}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--fb-button)] px-2.5 py-1.5 text-[0.8125rem] font-semibold text-[var(--fb-ink)] transition-colors hover:bg-[var(--fb-button-hover)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              </div>
            )}
            {children}
          </div>
        </main>

        {/* Right Sidebar (Desktop) */}
        {activeNav !== 'messages' && activeNav !== 'admin' && activeNav !== 'dashboard' && (
          <aside className="hidden w-[290px] shrink-0 lg:block">
            <div className="sticky top-[70px] space-y-4">
              {/* Sponsored */}
              {(sponsoredQuery.data?.items || []).length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between px-2">
                    <h2 className="text-[1rem] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                      Sponsored
                    </h2>
                  </div>
                  {(sponsoredQuery.data?.items || []).length === 0 ? (
                    <p className="px-2 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                      No active sponsored placements.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {(sponsoredQuery.data?.items || []).map((sp) => (
                        <a
                          key={sp.id}
                          href={sp.targetUrl || '#'}
                          target={sp.targetUrl ? '_blank' : undefined}
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 rounded-lg p-2 hover:bg-[#E4E6EB]/70 dark:hover:bg-[#3A3B3C]"
                        >
                          {sp.imageUrl && (
                            <img
                              src={sp.imageUrl}
                              alt={sp.title}
                              referrerPolicy="no-referrer"
                              className="h-20 w-24 shrink-0 rounded-lg object-cover bg-[#E4E6EB]"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-[0.875rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                              {sp.title}
                            </p>
                            <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                              {sp.subtitle}
                            </p>
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Birthdays */}
              {(birthdaysQuery.data?.birthdays || []).length > 0 && (
                <div className="border-t border-[#CED0D4] pt-3 dark:border-[#3E4042]">
                  <h2 className="mb-1.5 px-2 text-[1rem] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    Birthdays
                  </h2>
                  {(birthdaysQuery.data?.birthdays || []).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => navigate('profile', { username: b.username })}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-left text-[0.875rem] hover:bg-[#E4E6EB]/70 dark:hover:bg-[#3A3B3C]"
                    >
                      <Gift className="h-6 w-6 shrink-0 text-[#0866FF]" />
                      <span className="leading-snug">
                        <strong>{b.fullName}</strong>{' '}
                        {b.isToday ? 'has a birthday today.' : 'has an upcoming birthday.'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* People You May Know */}
              {(suggestionsQuery.data?.suggestions || []).length > 0 && (
                <div className="border-t border-[#CED0D4] pt-3 dark:border-[#3E4042]">
                  <div className="mb-2 flex items-center justify-between px-2">
                    <h2 className="text-[1rem] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                      People you may know
                    </h2>
                  </div>
                  <div className="space-y-1.5">
                    {(suggestionsQuery.data?.suggestions || []).slice(0, 3).map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-lg p-2 hover:bg-[#E4E6EB]/50 dark:hover:bg-[#3A3B3C]/60"
                      >
                        <button
                          type="button"
                          onClick={() => navigate('profile', { username: s.username })}
                          className="flex items-center gap-2.5 text-left min-w-0"
                        >
                          <Avatar src={s.avatarUrl} name={s.fullName} size="md" />
                          <div className="min-w-0">
                            <p className="inline-flex max-w-full items-center gap-1 truncate text-[0.875rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                              <span className="truncate">{s.fullName}</span>
                              {s.isVerified && <VerifiedBadge size="xs" />}
                            </p>
                            <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                              {s.mutualCount ? `${s.mutualCount} mutual friends` : `@${s.username}`}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => addFriendMutation.mutate(s.id)}
                          className="shrink-0 rounded-md bg-[#0866FF] px-3 py-1.5 text-[0.8125rem] font-semibold text-white hover:bg-[#075CE6]"
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Contacts */}
              <div className="border-t border-[#CED0D4] pt-3 dark:border-[#3E4042]">
                <h2 className="mb-1.5 px-2 text-[1rem] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  Contacts
                </h2>
                {(friendsQuery.data?.friends || []).length === 0 ? (
                  <p className="px-2 text-[0.8125rem] text-[#65676B] dark:text-[#B0B3B8]">
                    Add friends to chat and see when they&apos;re active.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {(friendsQuery.data?.friends || []).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => openChatMutation.mutate(f.id)}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[#E4E6EB]/70 dark:hover:bg-[#3A3B3C]"
                      >
                        <Avatar
                          src={f.avatarUrl}
                          name={f.fullName}
                          size="sm"
                          isOnline={f.isOnline}
                        />
                        <span className="inline-flex min-w-0 items-center gap-1 truncate text-[0.875rem] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                          <span className="truncate">{f.fullName}</span>
                          {f.isVerified && <VerifiedBadge size="xs" />}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
      )}

      {/* MOBILE BOTTOM NAVIGATION — Tight strip with clean background, opposite slide/fade + hide delay */}
      {showMobileBottomNav && (
      <nav
        aria-label="Mobile navigation"
        aria-hidden={!bottomNavVisible}
        className={`fixed bottom-0 left-0 right-0 z-40 flex w-full items-center justify-around border-t border-[var(--fb-border)]/50 bg-[var(--fb-surface)]/92 px-2 py-0 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,opacity] md:hidden ${
          bottomNavVisible
            ? 'delay-0 translate-y-0 opacity-100'
            : 'pointer-events-none delay-150 translate-y-full opacity-0'
        }`}
      >
        {[
          {
            id: 'home' as NavSection,
            label: 'Home',
            icon: Home,
          },
          {
            id: 'reels' as NavSection,
            label: 'Reels',
            icon: FacebookReelsIcon,
          },
          {
            id: 'video' as NavSection,
            label: 'Videos',
            icon: WatchVideoIcon,
          },
          {
            id: 'messages' as NavSection,
            label: 'Messages',
            icon: MessengerBoltIcon,
            badge: unreadMsgs,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeNav === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              title={tab.label}
              aria-label={tab.label}
              onPointerEnter={() => warmRoute(tab.id)}
              onTouchStart={() => warmRoute(tab.id)}
              onClick={() => (tab.id === 'home' ? handleHomeNavClick() : navigate(tab.id))}
              className={`relative flex h-[34px] min-h-[34px] flex-1 items-center justify-center border-0 bg-transparent p-0 outline-none transition-[transform,color] duration-100 active:scale-90 focus:outline-none focus-visible:outline-2 focus-visible:outline-[var(--fb-blue)] [-webkit-tap-highlight-color:transparent] ${
                isActive
                  ? 'text-[var(--fb-blue)] drop-shadow-[0_1px_2px_rgba(255,255,255,0.85)] dark:drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]'
                  : 'text-[#0E1B36] drop-shadow-[0_1px_2px_rgba(255,255,255,0.85)] dark:text-[#E4E6EB] dark:drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]'
              }`}
            >
              <span className="relative flex items-center justify-center bg-transparent">
                <Icon
                  className={`h-[1.45rem] w-[1.45rem] ${
                    isActive ? 'stroke-[2.3]' : 'stroke-[2]'
                  }`}
                />
                {tab.badge && tab.badge > 0 ? (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[0.625rem] font-bold text-white font-mono-tabular">
                    {tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          title="Profile"
          aria-label="Profile"
          onPointerEnter={() => warmRoute('profile')}
          onTouchStart={() => warmRoute('profile')}
          onClick={() => {
            if (!user) {
              openAuthModal('Sign in to view your profile');
              return;
            }
            navigate('profile', { username: user.username });
          }}
          className={`relative flex h-[34px] min-h-[34px] flex-1 items-center justify-center border-0 bg-transparent p-0 outline-none transition-[transform,color] duration-100 active:scale-90 focus:outline-none focus-visible:outline-2 focus-visible:outline-[var(--fb-blue)] [-webkit-tap-highlight-color:transparent] ${
            isOwnProfile
              ? 'text-[var(--fb-blue)] drop-shadow-[0_1px_2px_rgba(255,255,255,0.85)] dark:drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]'
              : 'text-[#0E1B36] drop-shadow-[0_1px_2px_rgba(255,255,255,0.85)] dark:text-[#E4E6EB] dark:drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]'
          }`}
        >
          {user?.avatarUrl ? (
            <Avatar
              src={user.avatarUrl}
              name={user.fullName || 'Me'}
              size="xs"
              className={`h-[24px] w-[24px] text-[0.625rem] ${
                isOwnProfile ? 'ring-2 ring-[var(--fb-blue)]' : ''
              }`}
            />
          ) : (
            <User
              className={`h-[1.45rem] w-[1.45rem] ${
                isOwnProfile ? 'stroke-[2.3]' : 'stroke-[2]'
              }`}
            />
          )}
        </button>
      </nav>
      )}

      <FloatingMiniPlayer />
      <LiveToastStack />
    </div>
  );
}
