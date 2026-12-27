import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  HardDrive,
  KeyRound,
  Lock,
  PauseCircle,
  Scale,
  Shield,
  ShieldAlert,
  Sliders,
  SlidersHorizontal,
  Trash2,
  Type,
  UserX,
} from 'lucide-react';
import { getOrCreateSupabaseClient } from '../lib/supabase';
import { apiFetch } from '../lib/api';
import { UI_SCALE_OPTIONS } from '../lib/mobileRuntime';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushStatus,
  type PushSupportState,
} from '../lib/pushClient';
import { useAppStore, type PrivacySectionId, type SelfUser } from '../store/useAppStore';
import { Card, Modal } from './ui/Primitives';

interface UserPreferencesData {
  autoplay?: boolean;
  ambientMode?: boolean;
  subtitlesEnabled?: boolean;
}

export function SettingsView() {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const openPrivacyCenter = useAppStore((s) => s.openPrivacyCenter);
  const signOutState = useAppStore((s) => s.signOutState);
  const queryClient = useQueryClient();

  const [savedBanner, setSavedBanner] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState<{
    state: PushSupportState;
    subscribed: boolean;
    platform: 'web' | 'android' | 'ios';
  } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getPushStatus().then((status) => {
      if (active) setPushStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleTogglePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);
    try {
      if (pushStatus?.subscribed) {
        await disablePushNotifications();
        setPushFeedback('Device push notifications turned off.');
      } else {
        const res = await enablePushNotifications();
        if (!res.ok) {
          setPushFeedback(res.reason || 'Unable to enable push notifications.');
        } else {
          setPushFeedback('Device push notifications enabled.');
        }
      }
      const next = await getPushStatus();
      setPushStatus(next);
    } finally {
      setPushBusy(false);
    }
  };

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  // Deactivate & Delete confirmation modals
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [deactivateAck, setDeactivateAck] = useState(false);
  const [deactivateErr, setDeactivateErr] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  const blocksQuery = useQuery({
    queryKey: ['blocks'],
    queryFn: () =>
      apiFetch<{ blocked: Array<{ id: number; username: string; fullName: string }> }>('/api/blocks'),
    enabled: advancedOpen,
  });

  const prefsQuery = useQuery({
    queryKey: ['user-preferences'],
    queryFn: () => apiFetch<{ preferences: UserPreferencesData | null }>('/api/auth/preferences'),
    enabled: advancedOpen,
  });

  const updateSettings = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch<{ user: SelfUser }>('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (d) => {
      setUser(d.user);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2000);
    },
  });

  const updatePrefsMutation = useMutation({
    mutationFn: (payload: Partial<UserPreferencesData>) =>
      apiFetch<{ preferences: UserPreferencesData }>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (d) => {
      queryClient.setQueryData(['user-preferences'], { preferences: d.preferences });
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2000);
    },
  });

  const unblockMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/blocks/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['blocks'] }),
  });

  const verifyEmailMutation = useMutation({
    mutationFn: () => apiFetch<{ user: SelfUser }>('/api/auth/verify-email', { method: 'POST' }),
    onSuccess: (d) => setUser(d.user),
  });

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    onSuccess: () => {
      setPwMsg({ text: 'Password updated successfully.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
    onError: (err: any) =>
      setPwMsg({ text: err?.message || 'Could not update password.', isError: true }),
  });

  const performLocalSignOut = async () => {
    await Promise.allSettled([
      getOrCreateSupabaseClient()?.auth.signOut(),
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }),
    ]);
    signOutState();
    queryClient.clear();
  };

  const deactivateAccountMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/auth/deactivate', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: deactivatePassword }),
      }),
    onSuccess: async () => {
      setDeactivateOpen(false);
      await performLocalSignOut();
    },
    onError: (err: any) => {
      setDeactivateErr(err?.message || 'Unable to deactivate account right now.');
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/me', { method: 'DELETE' }),
    onSuccess: async () => {
      setDeleteOpen(false);
      await performLocalSignOut();
    },
    onError: (err: any) => {
      setDeleteErr(err?.message || 'Unable to delete account right now.');
    },
  });

  if (!user) return null;

  const prefs = prefsQuery.data?.preferences || {};
  const canSubmitPassword =
    newPassword.length >= 8 && newPassword === confirmPassword && !changePasswordMutation.isPending;

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-[var(--fb-ink)]">Settings &amp; Privacy</h1>
            <p className="text-sm text-[var(--fb-ink-muted)]">
              Manage your privacy, notifications, and account preferences.
            </p>
          </div>
          {savedBanner && (
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Changes saved
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--fb-border)] p-3.5">
          <div>
            <p className="text-sm font-semibold text-[var(--fb-ink)]">{user.email}</p>
            <p className="text-xs text-[var(--fb-ink-muted)]">
              {user.emailVerified ? 'Email verified' : 'Email not yet verified'}
            </p>
          </div>
          {!user.emailVerified && (
            <button
              type="button"
              onClick={() => verifyEmailMutation.mutate()}
              className="rounded-lg bg-[#E7F3FF] px-3 py-1.5 text-xs font-semibold text-[#1877F2] dark:bg-[#263951] dark:text-[#5AA7FF]"
            >
              Verify Email
            </button>
          )}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]">
              <Type className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--fb-ink)]">Display &amp; Text Size</h2>
              <p className="text-xs text-[var(--fb-ink-muted)]">
                Adjust post, comment, and menu size across the app.
              </p>
            </div>
          </div>
        </div>

        <div
          role="group"
          aria-label="UI display size"
          className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--fb-surface-alt)] p-1.5 sm:grid-cols-4"
        >
          {UI_SCALE_OPTIONS.map((opt) => {
            const active = uiScale === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setUiScale(opt.value);
                  setSavedBanner(true);
                  setTimeout(() => setSavedBanner(false), 2000);
                }}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-3 py-2 text-center transition-colors ${
                  active
                    ? 'bg-[var(--fb-surface)] text-[var(--fb-blue)] fb-card-shadow'
                    : 'text-[var(--fb-ink)] hover:bg-[var(--fb-surface)]/60'
                }`}
              >
                <span className="whitespace-nowrap text-[0.875rem] font-bold">{opt.label}</span>
                <span className="mt-0.5 whitespace-nowrap text-[0.75rem] font-medium text-[var(--fb-ink-muted)]">
                  {opt.value === 'medium' ? 'Default' : opt.hint}
                </span>
              </button>
            );
          })}
        </div>

        <div className="border-t border-[var(--fb-border)] pt-3.5">
          <p className="text-[length:var(--apk-post-author-size)] font-bold text-[var(--fb-ink)]">
            Preview Post
          </p>
          <p className="mt-0.5 text-[length:var(--apk-post-meta-size)] text-[var(--fb-ink-muted)]">
            Just now · Public
          </p>
          <p className="mt-1.5 text-[length:var(--apk-post-text-size)] leading-[1.48] text-[var(--fb-ink)]">
            Text across feeds, comments, and menus updates immediately as you pick a size.
          </p>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-base font-bold text-[var(--fb-ink)]">Privacy Controls</h2>
          <p className="mt-0.5 text-xs text-[var(--fb-ink-muted)]">
            Your choices apply immediately across feeds and search. jabutefy never sells your personal data.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[var(--fb-ink-muted)]">
              Default post visibility
            </label>
            <select
              value={user.privacyPosts}
              onChange={(e) => updateSettings.mutate({ privacyPosts: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] dark:bg-[#16181C] dark:text-[#E7E9EA]"
            >
              <option value="public">Public</option>
              <option value="friends">Friends</option>
              <option value="only_me">Only me</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--fb-ink-muted)]">
              Who can send friend requests
            </label>
            <select
              value={user.privacyFriendRequests}
              onChange={(e) => updateSettings.mutate({ privacyFriendRequests: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] dark:bg-[#16181C] dark:text-[#E7E9EA]"
            >
              <option value="everyone">Everyone</option>
              <option value="friends_of_friends">Friends of friends</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--fb-ink-muted)]">
              Who can view your friends list
            </label>
            <select
              value={user.privacyFriendsList}
              onChange={(e) => updateSettings.mutate({ privacyFriendsList: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] dark:bg-[#16181C] dark:text-[#E7E9EA]"
            >
              <option value="public">Everyone</option>
              <option value="friends">Friends</option>
              <option value="only_me">Only me</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--fb-ink-muted)]">
              Who can comment on your posts
            </label>
            <select
              value={user.privacyComments}
              onChange={(e) => updateSettings.mutate({ privacyComments: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] dark:bg-[#16181C] dark:text-[#E7E9EA]"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends only</option>
            </select>
          </div>
        </div>

        <div className="space-y-2.5 pt-2">
          <label className="flex items-center justify-between text-sm text-[var(--fb-ink)]">
            <span>Allow my profile to appear in search results</span>
            <input
              type="checkbox"
              checked={user.privacySearchable}
              onChange={(e) => updateSettings.mutate({ privacySearchable: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between text-sm text-[var(--fb-ink)]">
            <span>Show active online status to friends</span>
            <input
              type="checkbox"
              checked={user.showOnlineStatus}
              onChange={(e) => updateSettings.mutate({ showOnlineStatus: e.target.checked })}
            />
          </label>
        </div>
      </Card>

      <Card className="overflow-hidden p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]">
              <Shield className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--fb-ink)]">
                Privacy Center &amp; Legal Notes
              </h2>
              <p className="text-xs text-[var(--fb-ink-muted)]">
                Plain-language policies on your data, visibility, local storage, and safety.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 divide-y divide-[var(--fb-border)] rounded-xl border border-[var(--fb-border)]">
          {(
            [
              {
                tab: 'summary' as PrivacySectionId,
                title: 'Privacy at a Glance',
                subtitle: 'What jabutefy collects, what stays private, and what we never sell',
                icon: Shield,
              },
              {
                tab: 'privacy' as PrivacySectionId,
                title: 'Privacy Policy',
                subtitle: 'Full policy on account data, posts, messages, retention, and your rights',
                icon: Lock,
              },
              {
                tab: 'controls' as PrivacySectionId,
                title: 'How Your Data & Controls Work',
                subtitle: 'Guide to post audiences, search discovery, blocking, and insights',
                icon: SlidersHorizontal,
              },
              {
                tab: 'storage' as PrivacySectionId,
                title: 'Cookies, Local Storage & Offline Media',
                subtitle: 'Essential login sessions, theme preferences, and downloaded videos',
                icon: HardDrive,
              },
              {
                tab: 'terms' as PrivacySectionId,
                title: 'Terms of Use & Community Safety',
                subtitle: 'Content ownership, community standards, reporting, and support',
                icon: Scale,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => openPrivacyCenter(item.tab)}
                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--fb-surface-alt)]/70"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Icon className="h-4.5 w-4.5 shrink-0 text-[var(--fb-blue)]" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--fb-ink)]">{item.title}</p>
                    <p className="truncate text-xs text-[var(--fb-ink-muted)]">{item.subtitle}</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--fb-ink-muted)]" />
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--fb-ink-muted)]">
          Questions about your account data or privacy rights? Contact{' '}
          <span className="font-semibold text-[var(--fb-ink)]">privacy@jabutefy.com</span>.
        </p>
      </Card>

      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--fb-border)] pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]">
              <Bell className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--fb-ink)]">Push &amp; Alert Preferences</h2>
              <p className="text-xs text-[var(--fb-ink-muted)]">
                {pushStatus?.state === 'granted' && pushStatus.subscribed
                  ? 'Device alerts are active even when the app is closed.'
                  : pushStatus?.state === 'denied'
                    ? 'Notifications are blocked in device or browser settings.'
                    : pushStatus?.state === 'unconfigured'
                      ? 'Device push keys are not configured on this server yet.'
                      : pushStatus?.state === 'unsupported'
                        ? 'Background push is not supported in this browser.'
                        : 'Get real-time background alerts for messages, replies, and reactions.'}
              </p>
            </div>
          </div>
          {pushStatus && pushStatus.state !== 'unsupported' && pushStatus.state !== 'unconfigured' && (
            <button
              type="button"
              disabled={pushBusy || pushStatus.state === 'denied'}
              onClick={() => void handleTogglePush()}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                pushStatus.subscribed
                  ? 'bg-[var(--fb-button)] text-[var(--fb-ink)] hover:bg-[var(--fb-button-hover)]'
                  : 'bg-[var(--fb-blue)] text-white hover:bg-[var(--fb-blue-hover)]'
              }`}
            >
              {pushBusy
                ? 'Updating...'
                : pushStatus.subscribed
                  ? 'Turn off device push'
                  : 'Enable device push'}
            </button>
          )}
        </div>
        {pushFeedback && (
          <p className="text-xs font-medium text-[var(--fb-blue)]">{pushFeedback}</p>
        )}
        {(
          [
            ['notifyLikes', 'Post reactions'],
            ['notifyComments', 'Comments and replies'],
            ['notifyFriendRequests', 'Friend requests'],
            ['notifyMessages', 'Direct messages'],
          ] as const
        ).map(([field, label]) => (
          <label
            key={field}
            className="flex items-center justify-between text-sm text-[var(--fb-ink)]"
          >
            <span>{label}</span>
            <input
              type="checkbox"
              checked={user[field]}
              onChange={(e) => updateSettings.mutate({ [field]: e.target.checked })}
            />
          </label>
        ))}
      </Card>

      {/* ADVANCED SETTINGS — Password, playback preferences, blocked accounts, deactivate & delete */}
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          aria-expanded={advancedOpen}
          className="flex w-full items-center justify-between gap-3 p-5 text-left transition-colors hover:bg-[var(--fb-surface-alt)]/70"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fb-blue-soft)] text-[var(--fb-blue)]">
              <Sliders className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--fb-ink)]">Advanced Settings</h2>
              <p className="text-xs text-[var(--fb-ink-muted)]">
                Password security, media playback, blocked accounts, deactivation &amp; deletion
              </p>
            </div>
          </div>
          {advancedOpen ? (
            <ChevronUp className="h-5 w-5 shrink-0 text-[var(--fb-ink-muted)]" />
          ) : (
            <ChevronDown className="h-5 w-5 shrink-0 text-[var(--fb-ink-muted)]" />
          )}
        </button>

        {advancedOpen && (
          <div className="space-y-6 border-t border-[var(--fb-border)] p-5">
            {/* Password Management */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--fb-blue)]" />
                <h3 className="text-sm font-bold text-[var(--fb-ink)]">Change Password</h3>
              </div>
              {pwMsg && (
                <p
                  className={`text-xs font-medium ${
                    pwMsg.isError
                      ? 'text-[#E41E3F]'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {pwMsg.text}
                </p>
              )}
              <div className="space-y-2.5">
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="Current password (if set)"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] placeholder:text-slate-400 focus:border-[var(--fb-blue)] focus:outline-none dark:bg-[#16181C] dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="New password (min 8 characters)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] placeholder:text-slate-400 focus:border-[var(--fb-blue)] focus:outline-none dark:bg-[#16181C] dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] placeholder:text-slate-400 focus:border-[var(--fb-blue)] focus:outline-none dark:bg-[#16181C] dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
                />
                {confirmPassword.length > 0 && newPassword !== confirmPassword && (
                  <p className="text-xs text-[#E41E3F]">Passwords do not match.</p>
                )}
              </div>
              <button
                type="button"
                disabled={!canSubmitPassword}
                onClick={() => changePasswordMutation.mutate()}
                className="rounded-lg bg-[var(--fb-blue)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)] disabled:opacity-45"
              >
                {changePasswordMutation.isPending ? 'Updating...' : 'Update Password'}
              </button>
            </section>

            {/* Playback & Media Preferences */}
            <section className="space-y-2.5 border-t border-[var(--fb-border)] pt-5">
              <h3 className="text-sm font-bold text-[var(--fb-ink)]">
                Playback &amp; Experience
              </h3>
              <label className="flex items-center justify-between text-sm text-[var(--fb-ink)]">
                <span>Autoplay videos while scrolling</span>
                <input
                  type="checkbox"
                  checked={prefs.autoplay ?? true}
                  onChange={(e) => updatePrefsMutation.mutate({ autoplay: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-sm text-[var(--fb-ink)]">
                <span>Ambient cinema glow in video player</span>
                <input
                  type="checkbox"
                  checked={prefs.ambientMode ?? true}
                  onChange={(e) => updatePrefsMutation.mutate({ ambientMode: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-sm text-[var(--fb-ink)]">
                <span>Show captions automatically when available</span>
                <input
                  type="checkbox"
                  checked={prefs.subtitlesEnabled ?? false}
                  onChange={(e) =>
                    updatePrefsMutation.mutate({ subtitlesEnabled: e.target.checked })
                  }
                />
              </label>
            </section>

            {/* Blocked Accounts */}
            <section className="space-y-2.5 border-t border-[var(--fb-border)] pt-5">
              <div className="flex items-center gap-2">
                <UserX className="h-4 w-4 text-[var(--fb-ink-muted)]" />
                <h3 className="text-sm font-bold text-[var(--fb-ink)]">Blocked Accounts</h3>
              </div>
              {(blocksQuery.data?.blocked || []).length === 0 ? (
                <p className="text-xs text-[var(--fb-ink-muted)]">
                  You have not blocked anyone.
                </p>
              ) : (
                <div className="space-y-2">
                  {(blocksQuery.data?.blocked || []).map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded-lg border border-[var(--fb-border)] px-3 py-2 text-sm"
                    >
                      <span className="text-[var(--fb-ink)]">
                        {b.fullName} <span className="text-[var(--fb-ink-muted)]">@{b.username}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => unblockMutation.mutate(b.id)}
                        className="rounded-lg bg-[var(--fb-button)] px-3 py-1 text-xs font-semibold text-[var(--fb-ink)] hover:bg-[var(--fb-button-hover)]"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Account Ownership: Deactivate vs Permanent Delete */}
            <section className="space-y-3 border-t border-[var(--fb-border)] pt-5">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#E41E3F]" />
                <h3 className="text-sm font-bold text-[var(--fb-ink)]">Account Ownership</h3>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--fb-border)] p-3.5">
                <div>
                  <p className="text-sm font-semibold text-[var(--fb-ink)]">
                    Deactivate account
                  </p>
                  <p className="text-xs text-[var(--fb-ink-muted)]">
                    Temporarily hide your profile and posts until you decide to sign back in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeactivateErr(null);
                    setDeactivatePassword('');
                    setDeactivateAck(false);
                    setDeactivateOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>Deactivate</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300/60 bg-red-50/40 p-3.5 dark:border-red-900/50 dark:bg-red-950/20">
                <div>
                  <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                    Delete account permanently
                  </p>
                  <p className="text-xs text-[var(--fb-ink-muted)]">
                    Permanently close your account and remove your profile details.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteErr(null);
                    setDeleteConfirmText('');
                    setDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Account</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </Card>

      {/* Deactivate Confirmation Modal */}
      <Modal
        open={deactivateOpen}
        onClose={() => setDeactivateOpen(false)}
        title="Confirm Account Deactivation"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--fb-ink-muted)]">
            Deactivating pauses your profile and hides your posts from others. You can reactivate
            by logging back in later.
          </p>
          {deactivateErr && <p className="text-xs font-medium text-[#E41E3F]">{deactivateErr}</p>}
          <input
            type="password"
            autoComplete="current-password"
            placeholder="Current password (if set)"
            value={deactivatePassword}
            onChange={(e) => setDeactivatePassword(e.target.value)}
            className="w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] placeholder:text-slate-400 focus:border-[var(--fb-blue)] focus:outline-none dark:bg-[#16181C] dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
          />
          <label className="flex items-start gap-2 text-xs text-[var(--fb-ink)]">
            <input
              type="checkbox"
              checked={deactivateAck}
              onChange={(e) => setDeactivateAck(e.target.checked)}
              className="mt-0.5"
            />
            <span>I understand my profile will be hidden until I reactivate it.</span>
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeactivateOpen(false)}
              className="rounded-lg bg-[var(--fb-button)] px-4 py-2 text-sm font-semibold text-[var(--fb-ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!deactivateAck || deactivateAccountMutation.isPending}
              onClick={() => deactivateAccountMutation.mutate()}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-45"
            >
              {deactivateAccountMutation.isPending ? 'Deactivating...' : 'Confirm Deactivate'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Permanent Delete Confirmation Modal */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Confirm Permanent Account Deletion"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--fb-ink-muted)]">
            This permanently closes your account and clears your profile information. Type{' '}
            <span className="font-bold text-[var(--fb-ink)]">DELETE</span> below to confirm.
          </p>
          {deleteErr && <p className="text-xs font-medium text-[#E41E3F]">{deleteErr}</p>}
          <input
            type="text"
            placeholder="Type DELETE to confirm"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            className="w-full rounded-lg border border-[var(--fb-border)] bg-white px-3 py-2 text-sm text-[#071330] placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:bg-[#16181C] dark:text-[#E7E9EA] dark:placeholder:text-[#71767B]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="rounded-lg bg-[var(--fb-button)] px-4 py-2 text-sm font-semibold text-[var(--fb-ink)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                deleteConfirmText.trim().toUpperCase() !== 'DELETE' ||
                deleteAccountMutation.isPending
              }
              onClick={() => deleteAccountMutation.mutate()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-45"
            >
              {deleteAccountMutation.isPending ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
