import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getOrCreateSupabaseClient } from '../lib/supabase';
import { apiFetch } from '../lib/api';
import { useAppStore, type SelfUser } from '../store/useAppStore';
import { Card, Modal } from './ui/Primitives';

export function SettingsView() {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const signOutState = useAppStore((s) => s.signOutState);
  const queryClient = useQueryClient();

  const [savedBanner, setSavedBanner] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  const blocksQuery = useQuery({
    queryKey: ['blocks'],
    queryFn: () =>
      apiFetch<{ blocked: Array<{ id: number; username: string; fullName: string }> }>('/api/blocks'),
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
      setPwMsg('Password updated.');
      setCurrentPassword('');
      setNewPassword('');
    },
    onError: (err: any) => setPwMsg(err.message || 'Could not update password'),
  });

  const deleteAccountMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/me', { method: 'DELETE' }),
    onSuccess: async () => {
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
    },
  });

  if (!user) return null;

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-[#E4E6EB]">
              Settings & Privacy
            </h1>
            <p className="text-sm text-slate-500">
              All privacy controls are enforced directly on the backend API.
            </p>
          </div>
          {savedBanner && (
            <span className="text-xs font-semibold text-emerald-600">Changes saved</span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-[#3A3B3C]">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-[#E4E6EB]">{user.email}</p>
            <p className="text-xs text-slate-500">
              {user.emailVerified ? 'Email verified' : 'Email not yet verified'}
            </p>
          </div>
          {!user.emailVerified && (
            <button
              type="button"
              onClick={() => verifyEmailMutation.mutate()}
              className="rounded-lg bg-[#E7F3FF] px-3 py-1.5 text-xs font-semibold text-[#1877F2]"
            >
              Verify Email
            </button>
          )}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-[#E4E6EB]">Privacy Controls</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-[#B0B3B8]">
              Default post visibility
            </label>
            <select
              value={user.privacyPosts}
              onChange={(e) => updateSettings.mutate({ privacyPosts: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="public">Public</option>
              <option value="friends">Friends</option>
              <option value="only_me">Only me</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-[#B0B3B8]">
              Who can send friend requests
            </label>
            <select
              value={user.privacyFriendRequests}
              onChange={(e) => updateSettings.mutate({ privacyFriendRequests: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="everyone">Everyone</option>
              <option value="friends_of_friends">Friends of friends</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-[#B0B3B8]">
              Who can view your friends list
            </label>
            <select
              value={user.privacyFriendsList}
              onChange={(e) => updateSettings.mutate({ privacyFriendsList: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="public">Everyone</option>
              <option value="friends">Friends</option>
              <option value="only_me">Only me</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-[#B0B3B8]">
              Who can comment on your posts
            </label>
            <select
              value={user.privacyComments}
              onChange={(e) => updateSettings.mutate({ privacyComments: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends only</option>
            </select>
          </div>
        </div>

        <div className="space-y-2.5 pt-2">
          <label className="flex items-center justify-between text-sm">
            <span>Allow my profile to appear in search results</span>
            <input
              type="checkbox"
              checked={user.privacySearchable}
              onChange={(e) => updateSettings.mutate({ privacySearchable: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between text-sm">
            <span>Show active online status to friends</span>
            <input
              type="checkbox"
              checked={user.showOnlineStatus}
              onChange={(e) => updateSettings.mutate({ showOnlineStatus: e.target.checked })}
            />
          </label>
        </div>
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-[#E4E6EB]">
          Notification Preferences
        </h2>
        {(
          [
            ['notifyLikes', 'Post reactions'],
            ['notifyComments', 'Comments and replies'],
            ['notifyFriendRequests', 'Friend requests'],
            ['notifyMessages', 'Direct messages'],
          ] as const
        ).map(([field, label]) => (
          <label key={field} className="flex items-center justify-between text-sm">
            <span>{label}</span>
            <input
              type="checkbox"
              checked={user[field]}
              onChange={(e) => updateSettings.mutate({ [field]: e.target.checked })}
            />
          </label>
        ))}
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-[#E4E6EB]">Password</h2>
        {pwMsg && <p className="text-xs text-[#1877F2]">{pwMsg}</p>}
        <input
          type="password"
          placeholder="Current password (if set)"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
        />
        <input
          type="password"
          placeholder="New password (min 8 characters)"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
        />
        <button
          type="button"
          disabled={newPassword.length < 8}
          onClick={() => changePasswordMutation.mutate()}
          className="rounded-lg bg-[#1877F2] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Update Password
        </button>
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="text-base font-bold text-slate-900 dark:text-[#E4E6EB]">Blocked Users</h2>
        {(blocksQuery.data?.blocked || []).length === 0 ? (
          <p className="text-sm text-slate-500">You have not blocked anyone.</p>
        ) : (
          (blocksQuery.data?.blocked || []).map((b) => (
            <div key={b.id} className="flex items-center justify-between text-sm">
              <span>
                {b.fullName} (@{b.username})
              </span>
              <button
                type="button"
                onClick={() => unblockMutation.mutate(b.id)}
                className="rounded-lg bg-[#F0F2F5] px-3 py-1 text-xs font-semibold"
              >
                Unblock
              </button>
            </div>
          ))
        )}
      </Card>

      <Card className="flex items-center justify-between p-5 border-red-200 dark:border-red-900/40">
        <div>
          <h2 className="text-base font-bold text-red-600">Deactivate Account</h2>
          <p className="text-xs text-slate-500">Disable your account and hide your profile.</p>
        </div>
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
        >
          Delete Account
        </button>
      </Card>

      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Confirm Account Deletion">
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-[#B0B3B8]">
            Are you sure you want to deactivate your account? Your profile will be hidden immediately.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="rounded-lg bg-[#F0F2F5] px-4 py-2 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => deleteAccountMutation.mutate()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Confirm Delete
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
