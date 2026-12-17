import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Crown, Plus, Shield, Trash2, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { AdminDataTable, type TableColumn } from './AdminDataTable';

interface TeamMember {
  id: number;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string;
  role: string;
  isMainAdmin: boolean;
  roleLabel: string;
  permissions: string[];
  notes: string;
  online: boolean;
  status: string;
  createdAt: string;
}

interface PermissionMeta {
  key: string;
  label: string;
  group: string;
  description: string;
  mainAdminOnly?: boolean;
}

interface RolePreset {
  label: string;
  description: string;
  permissions: string[];
}

interface TeamResponse {
  members: TeamMember[];
  catalog: PermissionMeta[];
  presets: Record<string, RolePreset>;
}

export function AdminTeamManager() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);

  const [identifier, setIdentifier] = useState('');
  const [role, setRole] = useState<'admin' | 'moderator'>('moderator');
  const [roleLabel, setRoleLabel] = useState('Content Moderator');
  const [selectedPerms, setSelectedPerms] = useState<string[]>([
    'overview.view',
    'content.view',
    'content.delete',
    'comments.view',
    'comments.delete',
    'moderation.manage',
    'reports.manage',
  ]);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  const teamQuery = useQuery({
    queryKey: ['admin', 'team'],
    queryFn: () => apiFetch<TeamResponse>('/api/admin/team'),
  });

  const saveMemberMutation = useMutation({
    mutationFn: async () => {
      if (editingMember) {
        return apiFetch(`/api/admin/team/${editingMember.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            role,
            roleLabel,
            permissions: selectedPerms,
            notes,
          }),
        });
      }
      return apiFetch('/api/admin/team', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          role,
          roleLabel,
          permissions: selectedPerms,
          notes,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'team'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
      setModalOpen(false);
      setEditingMember(null);
      setFormError('');
    },
    onError: (err: Error) => {
      setFormError(err.message || 'Failed to save team member');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: number) =>
      apiFetch(`/api/admin/team/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'team'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const catalog = teamQuery.data?.catalog || [];
  const presets = teamQuery.data?.presets || {};

  const groupedCatalog = useMemo(() => {
    const groups = new Map<string, PermissionMeta[]>();
    for (const item of catalog) {
      if (item.mainAdminOnly) continue;
      const arr = groups.get(item.group) || [];
      arr.push(item);
      groups.set(item.group, arr);
    }
    return Array.from(groups.entries());
  }, [catalog]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = teamQuery.data?.members || [];
    if (!q) return list;
    return list.filter(
      (m) =>
        m.username.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.roleLabel.toLowerCase().includes(q) ||
        `${m.firstName} ${m.lastName}`.toLowerCase().includes(q)
    );
  }, [teamQuery.data?.members, search]);

  const openAddModal = () => {
    setEditingMember(null);
    setIdentifier('');
    setRole('moderator');
    const preset = presets.content_moderator;
    setRoleLabel(preset?.label || 'Content Moderator');
    setSelectedPerms(preset?.permissions || []);
    setNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (m: TeamMember) => {
    setEditingMember(m);
    setIdentifier(m.username);
    setRole(m.role === 'admin' ? 'admin' : 'moderator');
    setRoleLabel(m.roleLabel);
    setSelectedPerms(m.permissions.filter((p) => p !== 'team.manage'));
    setNotes(m.notes || '');
    setFormError('');
    setModalOpen(true);
  };

  const applyPreset = (key: string) => {
    const preset = presets[key];
    if (!preset) return;
    setRole(key === 'full_admin' ? 'admin' : 'moderator');
    setRoleLabel(preset.label);
    setSelectedPerms([...preset.permissions]);
  };

  const togglePerm = (perm: string) => {
    setSelectedPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const columns: TableColumn<TeamMember>[] = [
    {
      key: 'member',
      label: 'Admin / Operator',
      sortable: true,
      sortValue: (m) => m.username,
      render: (m) => (
        <div className="flex items-center gap-2.5">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E4E6EB] text-xs font-bold text-[#050505] dark:bg-[#3A3B3C] dark:text-white">
            {(m.firstName?.[0] || m.username[0] || 'A').toUpperCase()}
            {m.online && (
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#31A24C] dark:border-[#242526]" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-1.5 font-semibold text-[#050505] dark:text-[#E4E6EB]">
              <span>{`${m.firstName} ${m.lastName}`.trim() || m.username}</span>
              {m.isMainAdmin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                  <Crown className="h-3 w-3" /> Main Admin
                </span>
              )}
            </div>
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
              @{m.username} · {m.email}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'roleLabel',
      label: 'Control Profile',
      sortable: true,
      sortValue: (m) => m.roleLabel,
      render: (m) => (
        <div>
          <span className="inline-flex items-center gap-1 rounded-md bg-[#E7F3FF] px-2 py-0.5 text-xs font-semibold text-[#0866FF] dark:bg-[#0866FF]/20 dark:text-[#66A3FF]">
            <Shield className="h-3 w-3" /> {m.roleLabel}
          </span>
          {m.notes && <p className="mt-0.5 text-[0.75rem] text-[#65676B]">{m.notes}</p>}
        </div>
      ),
    },
    {
      key: 'permissions',
      label: 'Assigned Controls',
      render: (m) =>
        m.isMainAdmin ? (
          <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
            Full Platform Access (All 15 controls)
          </span>
        ) : (
          <div className="flex max-w-md flex-wrap gap-1">
            {m.permissions.length === 0 ? (
              <span className="text-xs text-[#65676B]">No permissions assigned</span>
            ) : (
              m.permissions.map((p) => (
                <span
                  key={p}
                  className="rounded bg-[#F0F2F5] px-1.5 py-0.5 font-mono text-[0.75rem] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
                >
                  {p}
                </span>
              ))
            )}
          </div>
        ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (m) =>
        m.isMainAdmin ? (
          <span className="text-xs text-[#65676B]">Protected</span>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => openEditModal(m)}
              className="rounded-lg border border-[#CED0D4] px-2.5 py-1 text-xs font-semibold text-[#050505] hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              Edit Controls
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirm(`Revoke admin access for @${m.username}?`)) {
                  revokeMutation.mutate(m.id);
                }
              }}
              className="rounded-lg p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
              title="Revoke admin access"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
        <div>
          <h2 className="text-lg font-bold text-[#050505] dark:text-[#E4E6EB]">
            Admin Team & Granular Controls
          </h2>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
            Main Admin can add people to the dashboard and choose exactly which controls each person has.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0756D6]"
        >
          <UserPlus className="h-4 w-4" />
          Add Admin / Operator
        </button>
      </div>

      <AdminDataTable
        rows={filteredMembers}
        columns={columns}
        isLoading={teamQuery.isLoading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search admin team..."
        emptyMessage="No admin team members found."
      />

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#242526]">
            <div className="mb-4 flex items-center justify-between border-b border-[#E4E6EB] pb-3 dark:border-[#3E4042]">
              <h3 className="text-lg font-bold text-[#050505] dark:text-[#E4E6EB]">
                {editingMember ? `Edit Controls: @${editingMember.username}` : 'Add Person to Admin Team'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full p-1.5 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              {!editingMember && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#65676B]">
                    Username or Email of existing user
                  </label>
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. jane_doe or jane@example.com"
                    className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#65676B]">
                  Quick Role Presets
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {Object.entries(presets).map(([key, preset]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyPreset(key)}
                      className={`rounded-lg border p-2 text-left text-xs transition ${
                        roleLabel === preset.label
                          ? 'border-[#0866FF] bg-[#E7F3FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                          : 'border-[#E4E6EB] hover:bg-[#F7F8FA] dark:border-[#3E4042] dark:hover:bg-[#3A3B3C]'
                      }`}
                    >
                      <p className="font-bold">{preset.label}</p>
                      <p className="mt-0.5 line-clamp-2 text-[0.75rem] opacity-80">{preset.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#65676B]">Role Title</label>
                  <input
                    type="text"
                    value={roleLabel}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#65676B]">Notes (optional)</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Night shift reels moderator"
                    className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#65676B]">
                    Granular Permissions ({selectedPerms.length} selected)
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {groupedCatalog.map(([group, items]) => (
                    <div
                      key={group}
                      className="rounded-xl border border-[#E4E6EB] p-3 dark:border-[#3E4042]"
                    >
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#65676B]">
                        {group}
                      </p>
                      <div className="space-y-2">
                        {items.map((perm) => {
                          const checked = selectedPerms.includes(perm.key);
                          return (
                            <label
                              key={perm.key}
                              className="flex cursor-pointer items-start gap-2 text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePerm(perm.key)}
                                className="mt-0.5 h-4 w-4 rounded border-[#CED0D4] text-[#0866FF]"
                              />
                              <div>
                                <p className="font-semibold text-[#050505] dark:text-[#E4E6EB]">
                                  {perm.label}
                                </p>
                                <p className="text-[0.75rem] text-[#65676B]">{perm.description}</p>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {formError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-[#E41E3F] dark:bg-red-950/40">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 border-t border-[#E4E6EB] pt-3 dark:border-[#3E4042]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#CED0D4] px-4 py-2 text-sm font-semibold dark:border-[#3E4042]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saveMemberMutation.isPending || (!editingMember && !identifier.trim())}
                  onClick={() => saveMemberMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  {saveMemberMutation.isPending ? 'Saving...' : 'Save Controls'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

