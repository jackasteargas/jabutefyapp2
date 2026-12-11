import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import {
  Bell,
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Flag,
  Gift,
  HardDriveDownload,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { resolveNotificationRoute } from '../lib/notificationRoute';
import { prefetchRoute } from '../lib/routePrefetch';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useAppStore, type NavSection } from '../store/useAppStore';
import { KithLogo, KithWordmark } from './AuthGate';
import { Avatar, ListRowsSkeleton, formatRelativeTime } from './ui/Primitives';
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

export function MobileMenuView() {
  const user = useAppStore((s) => s.user);
  const darkMode = useAppStore((s) => s.darkMode);
  const toggleDarkMode = useAppStore((s) => s.toggleDarkMode);
  const navigate = useAppStore((s) => s.navigate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const signOutState = useAppStore((s) => s.signOutState);
  const queryClient = useQueryClient();

  const isAdmin =
    user?.role === 'super_admin' || user?.role === 'admin' || user?.role === 'moderator';

  const handleSignOut = async () => {
    await supabase?.auth.signOut().catch(() => {});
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
      id: 'events',
      label: 'Events',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F3425F]/12 text-[#F3425F]">
          <Calendar className="h-5 w-5" />
        </span>
      ),
    },
    {
      id: 'reels',
      label: 'Reels',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F43F5E]/12 text-[#F43F5E]">
          <Clapperboard className="h-5 w-5" />
        </span>
      ),
    },
    {
      id: 'groups',
      label: 'Groups',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1877F2] text-white">
          <Users className="h-4 w-4" />
        </span>
      ),
    },
    {
      id: 'video',
      label: 'Videos',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0866FF]/12 text-[#0866FF]">
          <Video className="h-5 w-5" />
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
      id: 'memories',
      label: 'Memories',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1877F2]/12 text-[#1877F2]">
          <Clock className="h-5 w-5" />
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
    {
      id: 'pages',
      label: 'Pages',
      icon: (
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F57C00]/12 text-[#F57C00]">
          <Flag className="h-5 w-5 fill-current" />
        </span>
      ),
    },
  ];

  return (
    <div className="px-3 py-3 sm:px-0">
      {/* Header matching Screenshot 1 right panel */}
      <div className="flex items-center justify-between pb-3">
        <h1 className="text-[21px] font-bold tracking-[-0.02em] text-[#050505] dark:text-[#E4E6EB]">
          Menu
        </h1>
        <button
          type="button"
          onClick={() => navigate('search', { searchQuery: '' })}
          aria-label="Search"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] text-[#050505] hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
        >
          <Search className="h-5 w-5" />
        </button>
      </div>

      {/* User profile shortcut row */}
      {user && (
        <button
          type="button"
          onClick={() => navigate('profile', { username: user.username })}
          className="mb-3.5 flex w-full items-center gap-3 rounded-xl bg-white p-3 text-left fb-card-shadow transition-colors hover:bg-[#F5F6F7] dark:bg-[#242526] dark:hover:bg-[#3A3B3C]"
        >
          <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] font-bold text-[#050505] dark:text-[#E4E6EB]">
              {user.fullName}
            </p>
            <p className="text-[13px] text-[#65676B] dark:text-[#B0B3B8]">See your profile</p>
          </div>
        </button>
      )}

      {/* 2-Column Crisp White Shortcut Tile Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onPointerEnter={() => prefetchRoute(tile.id, queryClient, { isAuthenticated: Boolean(user) })}
            onTouchStart={() => prefetchRoute(tile.id, queryClient, { isAuthenticated: Boolean(user) })}
            onClick={() => navigate(tile.id)}
            className="flex flex-col items-start gap-2 rounded-xl bg-white p-3.5 text-left fb-card-shadow transition-[transform,background-color] duration-150 active:scale-[0.97] hover:bg-[#F5F6F7] dark:bg-[#242526] dark:hover:bg-[#3A3B3C]"
          >
            {tile.icon}
            <div>
              <p className="text-[14px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                {tile.label}
              </p>
              {tile.subtitle && (
                <p className="text-[12px] text-[#65676B] dark:text-[#B0B3B8]">{tile.subtitle}</p>
              )}
            </div>
          </button>
        ))}

        {isAdmin && (
          <button
            type="button"
            onClick={() => navigate('admin')}
            className="flex flex-col items-start gap-2 rounded-xl bg-white p-3.5 text-left fb-card-shadow transition-colors hover:bg-[#F5F6F7] dark:bg-[#242526] dark:hover:bg-[#3A3B3C]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0866FF]/12 text-[#0866FF]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <p className="text-[14px] font-semibold text-[#0866FF] dark:text-[#5AA7FF]">
              Admin Panel
            </p>
          </button>
        )}
      </div>

      {/* Settings, Appearance & Log Out */}
      <div className="mt-4 space-y-2 border-t border-[#CED0D4] pt-3 dark:border-[#3E4042]">
        <button
          type="button"
          onClick={() => navigate('settings')}
          className="flex w-full items-center gap-3 rounded-xl bg-white px-3.5 py-3 text-left text-[15px] font-semibold text-[#050505] fb-card-shadow dark:bg-[#242526] dark:text-[#E4E6EB]"
        >
          <Settings className="h-5 w-5 text-[#65676B] dark:text-[#B0B3B8]" />
          <span>Settings &amp; privacy</span>
        </button>

        <button
          type="button"
          onClick={toggleDarkMode}
          className="flex w-full items-center justify-between rounded-xl bg-white px-3.5 py-3 text-left text-[15px] font-semibold text-[#050505] fb-card-shadow dark:bg-[#242526] dark:text-[#E4E6EB]"
        >
          <span className="flex items-center gap-3">
            {darkMode ? (
              <Sun className="h-5 w-5 text-[#F7B125]" />
            ) : (
              <Moon className="h-5 w-5 text-[#65676B]" />
            )}
            <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
          </span>
          <span className="text-xs font-medium text-[#65676B] dark:text-[#B0B3B8]">
            {darkMode ? 'On' : 'Off'}
          </span>
        </button>

        {user ? (
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#E4E6EB] py-2.5 text-[15px] font-semibold text-[#050505] transition-colors hover:bg-[#D8DADF] dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:hover:bg-[#4E4F50]"
          >
            <LogOut className="h-4 w-4" />
            <span>Log out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal('Sign in to continue')}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#0866FF] py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#075CE6]"
          >
            <span>Sign in</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function MobileNotificationsView() {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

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

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const items = notificationsQuery.data?.notifications || [];
  const unread = notificationsQuery.data?.unreadCount || 0;

  return (
    <div className="min-h-[60vh] bg-white fb-card-shadow dark:bg-[#242526] sm:rounded-lg">
      <div className="flex items-center justify-between px-4 py-3.5">
        <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[#050505] dark:text-[#E4E6EB]">
          Notifications
        </h1>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => markAllReadMutation.mutate()}
            className="text-[13px] font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
          >
            Mark all as read
          </button>
        )}
      </div>

      {notificationsQuery.isLoading ? (
        <ListRowsSkeleton rows={6} />
      ) : items.length === 0 ? (
        <p className="px-4 py-12 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
          No notifications yet. You&apos;re all caught up.
        </p>
      ) : (
        <div className="divide-y divide-[#E4E6EB]/60 dark:divide-[#3E4042]">
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.isRead) markReadMutation.mutate(n.id);
                const target = resolveNotificationRoute(n);
                navigate(target.nav, target.opts);
              }}
              className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] ${
                !n.isRead ? 'bg-[#EBF5FF] dark:bg-[#263951]/50' : ''
              }`}
            >
              <Avatar
                src={n.actor?.avatarUrl}
                name={n.actor?.fullName || 'jabutefy'}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] leading-snug text-[#050505] dark:text-[#E4E6EB]">
                  {n.message}
                </p>
                <p
                  className={`mt-0.5 text-[12px] font-medium ${
                    !n.isRead
                      ? 'text-[#0866FF] dark:text-[#5AA7FF]'
                      : 'text-[#65676B] dark:text-[#B0B3B8]'
                  }`}
                >
                  {formatRelativeTime(n.createdAt)}
                </p>
              </div>
              {!n.isRead && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0866FF]" />}
            </button>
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
  const navigate = useAppStore((s) => s.navigate);
  const triggerHomeTap = useAppStore((s) => s.triggerHomeTap);
  const openCreate = useAppStore((s) => s.openCreate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const toggleMobileMenu = useAppStore((s) => s.toggleMobileMenu);
  const signOutState = useAppStore((s) => s.signOutState);
  const queryClient = useQueryClient();
  const isLargeDesktop = useMediaQuery('(min-width: 1024px)');

  const [searchInput, setSearchInput] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileHeaderHidden, setMobileHeaderHidden] = useState(false);
  const [seeMore, setSeeMore] = useState(false);
  const [leftNavExpanded, setLeftNavExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const desktopSearchRef = useRef<QuickSearchHandle | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileBottomNavHidden, setMobileBottomNavHidden] = useState(false);
  const lastScrollYRef = useRef(0);
  const headerHiddenRef = useRef(false);
  const scrollRafRef = useRef<number | null>(null);
  const videoScrollAnchorRef = useRef(0);
  const videoLastYRef = useRef(0);
  const bottomNavHiddenRef = useRef(false);
  const bottomNavLastToggleRef = useRef(0);
  const videoScrollRafRef = useRef<number | null>(null);
  const showRightSidebar =
    isLargeDesktop &&
    activeNav !== 'video' &&
    activeNav !== 'reels' &&
    activeNav !== 'create' &&
    activeNav !== 'messages' &&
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
        }>;
      }>('/api/friends'),
    enabled: Boolean(user && showRightSidebar),
  });

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: () =>
      apiFetch<{
        groups: Array<{ id: number; name: string; memberCount: number; myStatus: string | null }>;
      }>('/api/groups'),
    enabled: showRightSidebar,
  });

  const addFriendMutation = useMutation({
    mutationFn: (targetUserId: number) =>
      apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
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

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const handleSignOut = async () => {
    await supabase?.auth.signOut().catch(() => {});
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
    { id: 'reels', label: 'Reels', icon: Clapperboard },
    { id: 'video', label: 'Videos', icon: Video },
    { id: 'groups', label: 'Groups', icon: Users },
  ];

  const leftItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
    bg?: string;
  }> = [
    { id: 'reels', label: 'Reels', icon: Clapperboard, color: 'text-[#F43F5E]' },
    { id: 'video', label: 'Videos', icon: Video, color: 'text-[#0866FF]' },
    { id: 'memories', label: 'Memories', icon: Clock, color: 'text-[#1877F2]' },
    { id: 'saved', label: 'Saved', icon: Bookmark, color: 'text-[#A033FF]' },
    { id: 'groups', label: 'Groups', icon: Users, color: 'text-white', bg: 'bg-[#1877F2] rounded-full p-1' },
    { id: 'downloads', label: 'Downloads', icon: HardDriveDownload, color: 'text-[#31A24C]' },
    { id: 'pages', label: 'Pages', icon: Flag, color: 'text-[#F57C00]' },
    { id: 'events', label: 'Events', icon: Calendar, color: 'text-[#F3425F]' },
  ];

  const visibleLeft = seeMore ? leftItems : leftItems.slice(0, 6);
  const isAdmin =
    user?.role === 'super_admin' || user?.role === 'admin' || user?.role === 'moderator';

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
      headerHiddenRef.current = false;
      setMobileHeaderHidden(false);
      triggerHomeTap();
    } else {
      navigate('home');
    }
  };

  const warmRoute = (nav: NavSection) => {
    prefetchRoute(nav, queryClient, {
      username: nav === 'profile' ? user?.username : undefined,
      isAuthenticated: Boolean(user),
    });
  };

  // Auto-hide the fixed mobile top bar while scrolling down; reveal immediately on upward scroll
  useEffect(() => {
    headerHiddenRef.current = false;
    setMobileHeaderHidden(false);
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;

    if (
      mobileSearchOpen ||
      activeNav === 'video' ||
      activeNav === 'reels' ||
      activeNav === 'create' ||
      activeNav === 'admin'
    ) {
      return;
    }

    const onScroll = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        if (window.innerWidth >= 768) {
          if (headerHiddenRef.current) {
            headerHiddenRef.current = false;
            setMobileHeaderHidden(false);
          }
          return;
        }
        const y = Math.max(0, window.scrollY);
        const delta = y - lastScrollYRef.current;
        if (y < 24) {
          if (headerHiddenRef.current) {
            headerHiddenRef.current = false;
            setMobileHeaderHidden(false);
          }
          lastScrollYRef.current = y;
        } else if (delta > 10 && y > 56) {
          if (!headerHiddenRef.current) {
            headerHiddenRef.current = true;
            setMobileHeaderHidden(true);
          }
          lastScrollYRef.current = y;
        } else if (delta < -6) {
          if (headerHiddenRef.current) {
            headerHiddenRef.current = false;
            setMobileHeaderHidden(false);
          }
          lastScrollYRef.current = y;
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [activeNav, mobileSearchOpen]);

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

  const isReels = activeNav === 'video' || activeNav === 'reels';
  const isCreate = activeNav === 'create';
  const isDashboard = activeNav === 'admin';
  const isOwnProfile =
    activeNav === 'profile' && (!profileUsername || profileUsername === user?.username);
  // Smoothly fade out mobile bottom nav when scrolling down in Videos; fade back in on scroll up
  useEffect(() => {
    bottomNavHiddenRef.current = false;
    bottomNavLastToggleRef.current = 0;
    setMobileBottomNavHidden(false);
    const readClampedY = () => {
      const raw = window.scrollY || document.documentElement.scrollTop || 0;
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      return { y: Math.min(max, Math.max(0, raw)), max };
    };
    const initial = typeof window !== 'undefined' ? readClampedY().y : 0;
    videoScrollAnchorRef.current = initial;
    videoLastYRef.current = initial;

    if (activeNav !== 'video' || isWatchPlayerOpen) {
      return;
    }

    const setHidden = (next: boolean, y: number, now: number) => {
      bottomNavHiddenRef.current = next;
      bottomNavLastToggleRef.current = now;
      videoScrollAnchorRef.current = y;
      setMobileBottomNavHidden(next);
    };

    const onScroll = () => {
      if (videoScrollRafRef.current !== null) return;
      videoScrollRafRef.current = window.requestAnimationFrame(() => {
        videoScrollRafRef.current = null;
        if (window.innerWidth >= 768) {
          if (bottomNavHiddenRef.current) {
            setHidden(false, 0, performance.now());
          }
          return;
        }
        const { y, max } = readClampedY();
        const step = y - videoLastYRef.current;
        if (step === 0) return;

        // Reset direction anchor whenever scroll direction reverses
        if (
          (step > 0 && videoLastYRef.current < videoScrollAnchorRef.current) ||
          (step < 0 && videoLastYRef.current > videoScrollAnchorRef.current)
        ) {
          videoScrollAnchorRef.current = videoLastYRef.current;
        }
        const travel = y - videoScrollAnchorRef.current;
        videoLastYRef.current = y;
        const now = performance.now();

        if (y <= 20) {
          if (bottomNavHiddenRef.current) {
            setHidden(false, y, now);
          }
          return;
        }

        if (now - bottomNavLastToggleRef.current < 120) {
          return;
        }

        if (travel > 16 && y > 36) {
          if (!bottomNavHiddenRef.current) {
            setHidden(true, y, now);
          }
        } else if (travel < -12 && y < max - 4) {
          if (bottomNavHiddenRef.current) {
            setHidden(false, y, now);
          }
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (videoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(videoScrollRafRef.current);
        videoScrollRafRef.current = null;
      }
    };
  }, [activeNav, isWatchPlayerOpen]);

  const showMobileBottomNav =
    !isDashboard &&
    !isCreate &&
    !isWatchPlayerOpen &&
    (activeNav === 'home' ||
      activeNav === 'video' ||
      activeNav === 'notifications' ||
      isOwnProfile);

  // Horizontal swipe gesture on mobile to jump between bottom navigation tabs
  const swipeOrder: NavSection[] = ['home', 'reels', 'video', 'notifications', 'profile'];
  const touchStartRef = useRef<{ x: number; y: number; ignored: boolean } | null>(null);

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
      const style = window.getComputedStyle(el);
      if (
        (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
        el.scrollWidth > el.clientWidth + 6
      ) {
        return true;
      }
      el = el.parentElement;
    }
    return false;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 768 || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      ignored: isInsideHorizontalScroller(e.target),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignored || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 68 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    const currentIdx = swipeOrder.indexOf(activeNav);
    if (currentIdx === -1) return;
    const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
    if (nextIdx < 0 || nextIdx >= swipeOrder.length) return;
    const nextTab = swipeOrder[nextIdx];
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
      onTouchEnd={handleTouchEnd}
      className="min-h-[100dvh] w-full bg-[#F0F2F5] text-[#050505] dark:bg-[#18191A] dark:text-[#E4E6EB]"
    >
      {/* MOBILE TOP BAR — Full-bleed edge-to-edge header covering top safe-area with smooth scroll auto-hide */}
      {!isReels && !isCreate && !isDashboard && (
        <>
          <header
            style={{
              transform:
                mobileHeaderHidden && !mobileSearchOpen
                  ? 'translate3d(0, -100%, 0)'
                  : 'translate3d(0, 0, 0)',
              transition: 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="fixed left-0 right-0 top-0 z-40 w-full border-b border-black/[0.06] bg-white/95 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md will-change-transform dark:border-white/[0.08] dark:bg-[#242526]/95 md:hidden"
          >
            <div className="flex h-[44px] w-full items-center justify-between px-3">
              {mobileSearchOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitSearch(searchInput);
                  }}
                  className="flex w-full items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B] dark:text-[#B0B3B8]" />
                    <input
                      ref={mobileSearchInputRef}
                      type="search"
                      autoFocus
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Search jabutefy"
                      aria-label="Search jabutefy"
                      className="w-full rounded-full bg-[#F0F2F5] py-1.5 pl-9 pr-8 text-[15px] text-[#050505] placeholder:text-[#65676B] focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:placeholder:text-[#B0B3B8]"
                    />
                    {searchInput.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput('');
                          mobileSearchInputRef.current?.focus();
                        }}
                        aria-label="Clear search"
                        className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[#CED0D4] text-[#050505] dark:bg-[#4E4F50] dark:text-[#E4E6EB]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileSearchOpen(false)}
                    className="flex h-[44px] shrink-0 items-center px-1.5 text-[14px] font-semibold text-[#0866FF] active:opacity-70 dark:text-[#5AA7FF]"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleMobileMenu}
                      aria-label={activeNav === 'menu' ? 'Close menu' : 'Open menu'}
                      aria-expanded={activeNav === 'menu'}
                      className={`flex h-10 w-10 items-center justify-center rounded-full transition-[transform,background-color] duration-150 active:scale-95 ${
                        activeNav === 'menu'
                          ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                          : 'text-[#050505] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]'
                      }`}
                    >
                      <Menu className="h-[22px] w-[22px] stroke-[2.2]" />
                    </button>
                    <button
                      type="button"
                      onClick={handleHomeNavClick}
                      aria-label="jabutefy Home"
                      className="flex items-center transition-transform active:scale-[0.97]"
                    >
                      <KithWordmark className="text-[23px]" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onPointerEnter={() => warmRoute('create')}
                      onTouchStart={() => warmRoute('create')}
                      onClick={() => openCreate({ mode: 'post' })}
                      aria-label="Create post"
                      className="flex h-10 w-10 items-center justify-center rounded-full text-[#050505] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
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
                      className="flex h-10 w-10 items-center justify-center rounded-full text-[#050505] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
                    >
                      <Search className="h-[21px] w-[21px] stroke-[2.2]" />
                    </button>
                    <button
                      type="button"
                      onPointerEnter={() => warmRoute('messages')}
                      onTouchStart={() => warmRoute('messages')}
                      onClick={() => navigate('messages')}
                      aria-label="Messages"
                      className="relative flex h-10 w-10 items-center justify-center rounded-full text-[#050505] transition-[transform,background-color] duration-150 active:scale-95 hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
                    >
                      <MessengerBoltIcon className="h-[22px] w-[22px]" />
                      {unreadMsgs > 0 && (
                        <span className="absolute right-0.5 top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[10px] font-bold text-white font-mono-tabular">
                          {unreadMsgs > 9 ? '9+' : unreadMsgs}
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
              className="animate-search-sheet fixed inset-x-0 bottom-0 top-[calc(44px+env(safe-area-inset-top,0px))] z-50 overflow-y-auto bg-white pb-[env(safe-area-inset-bottom,16px)] dark:bg-[#242526] md:hidden"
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
                onSelectGroup={(groupId) => {
                  setMobileSearchOpen(false);
                  navigate('groups', { groupId });
                }}
              />
            </div>
          )}
        </>
      )}

      {/* DESKTOP TOP STICKY BAR — Full-width 3-zone bar */}
      <header className="fixed left-0 right-0 top-0 z-40 hidden h-14 w-full bg-white px-4 fb-header-shadow dark:border-b dark:border-[#3E4042] dark:bg-[#242526] md:block">
        <div className="flex h-full w-full items-center justify-between gap-4">
          {/* LEFT: Sidebar Toggle + Circular Logo & Search Pill */}
          <div className="flex w-[280px] shrink-0 items-center gap-2 lg:w-[320px]">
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
              onClick={handleHomeNavClick}
              aria-label="jabutefy Home"
              className="shrink-0 transition-transform active:scale-95"
            >
              <KithLogo size={38} />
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
                  className="w-full rounded-full bg-[#F0F2F5] py-2 pl-9 pr-8 text-[15px] text-[#050505] placeholder:text-[#65676B] focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB] dark:placeholder:text-[#B0B3B8]"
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
                    onSelectGroup={(groupId) => {
                      setSearchFocused(false);
                      navigate('groups', { groupId });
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
                <div className="animate-popover-in absolute right-0 top-12 z-50 w-80 rounded-xl bg-[#F0F2F5] p-3 shadow-[0_12px_28px_rgba(0,0,0,0.2)] dark:border dark:border-[#3E4042] dark:bg-[#1C1D1E]">
                  <p className="mb-2.5 px-1 text-[18px] font-bold tracking-[-0.015em] text-[#050505] dark:text-[#E4E6EB]">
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
                          className="flex flex-col items-start gap-1.5 rounded-lg bg-white p-3 text-left text-[13px] font-semibold text-[#050505] fb-card-shadow hover:bg-[#F5F6F7] dark:bg-[#242526] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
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
                <span className="absolute -right-1 -top-1 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[11px] font-bold text-white font-mono-tabular">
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
                  <span className="absolute -right-1 -top-1 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[11px] font-bold text-white font-mono-tabular">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-popover-in absolute right-0 top-12 z-50 w-[360px] rounded-xl bg-white shadow-[0_12px_28px_rgba(0,0,0,0.2)] dark:border dark:border-[#3E4042] dark:bg-[#242526]">
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-[18px] font-bold tracking-[-0.015em] text-[#050505] dark:text-[#E4E6EB]">
                      Notifications
                    </span>
                    {unreadNotifs > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllReadMutation.mutate()}
                        className="text-[13px] font-semibold text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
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
                      (notificationsQuery.data?.notifications || []).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.isRead) markReadMutation.mutate(n.id);
                            setNotifOpen(false);
                            const target = resolveNotificationRoute(n);
                            navigate(target.nav, target.opts);
                          }}
                          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                        >
                          <Avatar
                            src={n.actor?.avatarUrl}
                            name={n.actor?.fullName || 'jabutefy'}
                            size="lg"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] leading-snug text-[#050505] dark:text-[#E4E6EB]">
                              {n.message}
                            </p>
                            <p
                              className={`mt-0.5 text-[12px] font-medium ${
                                !n.isRead
                                  ? 'text-[#0866FF] dark:text-[#5AA7FF]'
                                  : 'text-[#65676B] dark:text-[#B0B3B8]'
                              }`}
                            >
                              {formatRelativeTime(n.createdAt)}
                            </p>
                          </div>
                          {!n.isRead && (
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0866FF]" />
                          )}
                        </button>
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
                  <div className="animate-popover-in absolute right-0 top-12 z-50 w-80 rounded-xl bg-white p-3 shadow-[0_12px_28px_rgba(0,0,0,0.2)] dark:border dark:border-[#3E4042] dark:bg-[#242526]">
                    <div className="mb-2 rounded-lg p-1 shadow-[0_2px_12px_rgba(0,0,0,0.12)] dark:bg-[#2B2C2E]">
                      <button
                        type="button"
                        onClick={() => {
                          navigate('profile', { username: user.username });
                          setAccountOpen(false);
                        }}
                        className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                      >
                        <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-[16px] font-bold text-[#050505] dark:text-[#E4E6EB]">
                            {user.fullName}
                          </p>
                          <p className="text-[13px] text-[#0866FF] dark:text-[#5AA7FF]">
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
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[15px] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        <Settings className="h-5 w-5" />
                      </span>
                      <span>Settings &amp; privacy</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        navigate('admin');
                        setAccountOpen(false);
                      }}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[15px] font-semibold text-[#0866FF] hover:bg-[#F0F2F5] dark:text-[#5AA7FF] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF5FF] dark:bg-[#263951]">
                        <ShieldCheck className="h-5 w-5" />
                      </span>
                      <span>Professional dashboard</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleDarkMode}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[15px] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                        {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                      </span>
                      <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-[15px] font-semibold hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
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
                className="ml-1 rounded-full bg-[#0866FF] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#075CE6]"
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
          className={`${viewTransitionClass} w-full md:pb-0 md:pt-14 ${
            showMobileBottomNav
              ? 'pb-[calc(44px+env(safe-area-inset-bottom,0px))]'
              : isCreate || activeNav === 'reels'
                ? 'pb-0'
                : 'pb-[env(safe-area-inset-bottom,0px)]'
          }`}
        >
          {children}
        </main>
      ) : (
      <div
        className={`flex w-full justify-between gap-0 sm:gap-3 sm:px-2 md:pb-4 md:pt-[64px] lg:gap-4 lg:px-3 ${
          showMobileBottomNav
            ? 'pb-[calc(44px+env(safe-area-inset-bottom,0px))]'
            : 'pb-[env(safe-area-inset-bottom,0px)]'
        } ${!isDashboard ? 'pt-[calc(44px+env(safe-area-inset-top,0px))] md:pt-[64px]' : 'pt-0'}`}
      >
        {/* Left Sidebar (Desktop) — Icons-only rail by default like YouTube, toggles to text */}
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
                  <span className="truncate text-[14.5px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                    {user.fullName}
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
                  className={`flex w-full items-center rounded-xl py-2.5 text-[14.5px] font-semibold transition-colors ${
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

            {leftNavExpanded && (
              <button
                type="button"
                onClick={() => setSeeMore((v) => !v)}
                className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[14.5px] font-semibold text-[#050505] hover:bg-[#E4E6EB]/70 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C]">
                  {seeMore ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                </span>
                <span>{seeMore ? 'See less' : 'See more'}</span>
              </button>
            )}

            <button
              type="button"
              title="Professional dashboard"
              aria-label="Professional dashboard"
              onClick={() => navigate('admin')}
              className={`flex w-full items-center rounded-xl py-2.5 text-[14.5px] font-semibold transition-colors ${
                leftNavExpanded ? 'gap-3 px-2.5 text-left' : 'justify-center px-0'
              } ${
                activeNav === 'admin'
                  ? 'bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                  : 'text-[#050505] hover:bg-[#E4E6EB]/70 dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]'
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                <ShieldCheck className="h-6 w-6 text-[#0866FF]" />
              </span>
              {leftNavExpanded && <span className="truncate">Professional dashboard</span>}
            </button>

            {leftNavExpanded && (
              <p className="px-3 pt-4 text-[11.5px] text-[#65676B] dark:text-[#B0B3B8]">
                Privacy · Terms · jabutefy © {new Date().getFullYear()}
              </p>
            )}
          </div>
        </aside>

        {/* Center Column — spacious modern layout expanding when sidebar is collapsed */}
        <main
          className={`min-w-0 flex-1 ${
            activeNav === 'messages' || activeNav === 'admin'
              ? 'w-full'
              : activeNav === 'profile'
                ? 'mx-auto w-full max-w-[1120px]'
                : leftNavExpanded
                  ? 'mx-auto w-full max-w-[820px]'
                  : 'mx-auto w-full max-w-[960px]'
          }`}
        >
          <div key={viewTransitionKey} className={viewTransitionClass}>
            {children}
          </div>
        </main>

        {/* Right Sidebar (Desktop) */}
        {activeNav !== 'messages' && activeNav !== 'admin' && (
          <aside className="hidden w-[290px] shrink-0 lg:block">
            <div className="sticky top-[70px] space-y-4">
              {/* Sponsored */}
              {((sponsoredQuery.data?.items || []).length > 0 || isAdmin) && (
                <div>
                  <div className="mb-2 flex items-center justify-between px-2">
                    <h2 className="text-[16px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                      Sponsored
                    </h2>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => navigate('admin')}
                        className="text-[13px] font-medium text-[#0866FF] hover:underline dark:text-[#5AA7FF]"
                      >
                        Manage
                      </button>
                    )}
                  </div>
                  {(sponsoredQuery.data?.items || []).length === 0 ? (
                    <p className="px-2 text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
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
                            <p className="truncate text-[14px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                              {sp.title}
                            </p>
                            <p className="truncate text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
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
                  <h2 className="mb-1.5 px-2 text-[16px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    Birthdays
                  </h2>
                  {(birthdaysQuery.data?.birthdays || []).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => navigate('profile', { username: b.username })}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-left text-[14px] hover:bg-[#E4E6EB]/70 dark:hover:bg-[#3A3B3C]"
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
                    <h2 className="text-[16px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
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
                            <p className="truncate text-[14px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                              {s.fullName}
                            </p>
                            <p className="truncate text-[12px] text-[#65676B] dark:text-[#B0B3B8]">
                              {s.mutualCount ? `${s.mutualCount} mutual friends` : `@${s.username}`}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => addFriendMutation.mutate(s.id)}
                          className="shrink-0 rounded-md bg-[#0866FF] px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-[#075CE6]"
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
                <h2 className="mb-1.5 px-2 text-[16px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  Contacts
                </h2>
                {(friendsQuery.data?.friends || []).length === 0 ? (
                  <p className="px-2 text-[13px] text-[#65676B] dark:text-[#B0B3B8]">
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
                        <span className="truncate text-[14px] font-semibold text-[#050505] dark:text-[#E4E6EB]">
                          {f.fullName}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Group Conversations / Communities */}
              {(groupsQuery.data?.groups || []).length > 0 && (
                <div className="border-t border-[#CED0D4] pt-3 dark:border-[#3E4042]">
                  <h2 className="mb-1.5 px-2 text-[16px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    Groups
                  </h2>
                  <div className="space-y-0.5">
                    {(groupsQuery.data?.groups || []).slice(0, 3).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => navigate('groups', { groupId: g.id })}
                        className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-[14px] hover:bg-[#E4E6EB]/70 dark:hover:bg-[#3A3B3C]"
                      >
                        <span className="truncate font-semibold text-[#050505] dark:text-[#E4E6EB]">
                          {g.name}
                        </span>
                        <span className="text-[12px] text-[#65676B] font-mono-tabular dark:text-[#B0B3B8]">
                          {g.memberCount}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
      )}

      {/* MOBILE BOTTOM NAVIGATION — Hidden on Reels, secondary pages & Watch player; scroll-fades on Videos */}
      {showMobileBottomNav && (
      <nav
        aria-label="Mobile navigation"
        aria-hidden={mobileBottomNavHidden}
        className={`fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 bg-white/95 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-2px_10px_rgba(0,0,0,0.04)] backdrop-blur-md transition-[opacity,transform] will-change-[opacity,transform] motion-reduce:transition-none dark:bg-[#242526]/95 dark:shadow-[0_-2px_12px_rgba(0,0,0,0.28)] md:hidden ${
          mobileBottomNavHidden
            ? 'pointer-events-none opacity-0 [transform:translate3d(0,18px,0)_scale(0.98)] duration-[300ms] ease-[cubic-bezier(0.32,0,0.2,1)]'
            : 'pointer-events-auto opacity-100 [transform:translate3d(0,0,0)_scale(1)] duration-[400ms] ease-[cubic-bezier(0.16,1,0.3,1)]'
        }`}
      >
        {[
          {
            id: 'home' as NavSection,
            label: 'Home',
            icon: Home,
            enterDelay: 'delay-[0ms]',
          },
          {
            id: 'reels' as NavSection,
            label: 'Reels',
            icon: Clapperboard,
            enterDelay: 'delay-[24ms]',
          },
          {
            id: 'video' as NavSection,
            label: 'Videos',
            icon: Video,
            enterDelay: 'delay-[48ms]',
          },
          {
            id: 'notifications' as NavSection,
            label: 'Notifications',
            icon: Bell,
            badge: unreadNotifs,
            enterDelay: 'delay-[72ms]',
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeNav === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              tabIndex={mobileBottomNavHidden ? -1 : 0}
              title={tab.label}
              aria-label={tab.label}
              onPointerEnter={() => warmRoute(tab.id)}
              onTouchStart={() => warmRoute(tab.id)}
              onClick={() => (tab.id === 'home' ? handleHomeNavClick() : navigate(tab.id))}
              className="relative flex h-[44px] min-h-[44px] items-end justify-center pb-1.5 pt-1 transition-transform duration-100 active:scale-90"
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-3.5 py-1 transition-[opacity,transform,background-color] will-change-[opacity,transform] motion-reduce:transition-none ${
                  mobileBottomNavHidden
                    ? 'delay-0 duration-[220ms] ease-[cubic-bezier(0.32,0,0.2,1)] opacity-0 [transform:translate3d(0,7px,0)_scale(0.92)]'
                    : `${tab.enterDelay} duration-[360ms] ease-[cubic-bezier(0.16,1,0.3,1)] opacity-100 [transform:translate3d(0,0,0)_scale(1)]`
                } ${isActive ? 'bg-[#F0F2F5] dark:bg-[#3A3B3C]' : ''}`}
              >
                <Icon
                  className={`h-[22px] w-[22px] ${
                    isActive
                      ? 'stroke-[2.3] text-[#050505] dark:text-[#E4E6EB]'
                      : 'stroke-[1.9] text-[#65676B] dark:text-[#B0B3B8]'
                  }`}
                />
                {tab.badge && tab.badge > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E41E3F] px-1 text-[9px] font-bold text-white font-mono-tabular">
                    {tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          tabIndex={mobileBottomNavHidden ? -1 : 0}
          title="Profile"
          aria-label="Profile"
          onPointerEnter={() => warmRoute('profile')}
          onTouchStart={() => warmRoute('profile')}
          onClick={() =>
            user ? navigate('profile', { username: user.username }) : navigate('menu')
          }
          className="relative flex h-[44px] min-h-[44px] items-end justify-center pb-1.5 pt-1 transition-transform duration-100 active:scale-90"
        >
          <span
            className={`flex items-center justify-center rounded-full px-3 py-0.5 transition-[opacity,transform,background-color] will-change-[opacity,transform] motion-reduce:transition-none ${
              mobileBottomNavHidden
                ? 'delay-0 duration-[220ms] ease-[cubic-bezier(0.32,0,0.2,1)] opacity-0 [transform:translate3d(0,7px,0)_scale(0.92)]'
                : 'delay-[96ms] duration-[360ms] ease-[cubic-bezier(0.16,1,0.3,1)] opacity-100 [transform:translate3d(0,0,0)_scale(1)]'
            } ${activeNav === 'profile' ? 'bg-[#F0F2F5] dark:bg-[#3A3B3C]' : ''}`}
          >
            <span
              className={`rounded-full ${
                activeNav === 'profile'
                  ? 'ring-2 ring-[#050505] dark:ring-[#E4E6EB]'
                  : 'ring-[1.5px] ring-[#CED0D4] dark:ring-[#3E4042]'
              }`}
            >
              <Avatar
                src={user?.avatarUrl}
                name={user?.fullName || 'Me'}
                size="xs"
                className="h-[22px] w-[22px] text-[9px]"
              />
            </span>
          </span>
        </button>
      </nav>
      )}

      <FloatingMiniPlayer />
      <LiveToastStack />
    </div>
  );
}
