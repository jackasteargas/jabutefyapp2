import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatRelativeTime } from '../ui/Primitives';
import { AdminDataTable, type TableColumn } from './AdminDataTable';

interface FilterRule {
  id: number;
  name: string;
  description: string;
  enabled: boolean;
  targetTypes: string[];
  ruleType: 'keyword' | 'regex' | 'domain_link' | 'spam_velocity' | 'media_policy' | 'ai_safety';
  pattern: string;
  action: 'flag_for_review' | 'auto_hide' | 'auto_delete' | 'block_upload';
  severity: 'low' | 'medium' | 'high' | 'critical';
  hitCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
}

interface QueueItem {
  id: number;
  targetType: string;
  targetId: number;
  authorId: number | null;
  authorUsername: string;
  authorName: string;
  ruleName: string;
  reason: string;
  matchedSnippet: string;
  severity: string;
  status: string;
  createdAt: string;
}

export function AdminAutoFilterPanel({
  canManageFilters,
  canManageQueue,
}: {
  canManageFilters: boolean;
  canManageQueue: boolean;
}) {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<'queue' | 'rules'>(canManageQueue ? 'queue' : 'rules');
  const [queueStatus, setQueueStatus] = useState('pending');
  const [queueTarget, setQueueTarget] = useState('all');
  const [ruleSearch, setRuleSearch] = useState('');
  const [queueSearch, setQueueSearch] = useState('');
  const [scanResult, setScanResult] = useState<string | null>(null);

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<FilterRule | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ruleType, setRuleType] = useState<FilterRule['ruleType']>('keyword');
  const [pattern, setPattern] = useState('');
  const [action, setAction] = useState<FilterRule['action']>('auto_hide');
  const [severity, setSeverity] = useState<FilterRule['severity']>('medium');
  const [targetTypes, setTargetTypes] = useState<string[]>(['post', 'video', 'reel', 'comment']);

  const rulesQuery = useQuery({
    queryKey: ['admin', 'filters'],
    queryFn: () => apiFetch<{ rules: FilterRule[] }>('/api/admin/filters'),
    enabled: canManageFilters,
  });

  const queueQuery = useQuery({
    queryKey: ['admin', 'moderation-queue', queueStatus, queueTarget],
    queryFn: () =>
      apiFetch<{ items: QueueItem[] }>(
        `/api/admin/moderation-queue?status=${encodeURIComponent(queueStatus)}&targetType=${encodeURIComponent(queueTarget)}`
      ),
    enabled: canManageQueue,
  });

  const saveRuleMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name,
        description,
        ruleType,
        pattern,
        action,
        severity,
        targetTypes,
      };
      if (editingRule) {
        return apiFetch(`/api/admin/filters/${editingRule.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/admin/filters', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'filters'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
      setRuleModalOpen(false);
      setEditingRule(null);
    },
  });

  const toggleRuleMutation = useMutation({
    mutationFn: (r: FilterRule) =>
      apiFetch(`/api/admin/filters/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !r.enabled }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'filters'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/admin/filters/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'filters'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const scanMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ scannedPosts: number; scannedComments: number; flaggedCount: number }>(
        '/api/admin/filters/scan',
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      setScanResult(
        `Scanned ${res.scannedPosts} posts/videos/reels and ${res.scannedComments} comments — ${res.flaggedCount} flagged.`
      );
      queryClient.invalidateQueries({ queryKey: ['admin', 'moderation-queue'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const resolveQueueMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'approve' | 'remove' }) =>
      apiFetch(`/api/admin/moderation-queue/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'moderation-queue'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'posts'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'comments'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] });
    },
  });

  const openNewRule = () => {
    setEditingRule(null);
    setName('');
    setDescription('');
    setRuleType('keyword');
    setPattern('');
    setAction('auto_hide');
    setSeverity('medium');
    setTargetTypes(['post', 'video', 'reel', 'comment']);
    setRuleModalOpen(true);
  };

  const openEditRule = (r: FilterRule) => {
    setEditingRule(r);
    setName(r.name);
    setDescription(r.description);
    setRuleType(r.ruleType);
    setPattern(r.pattern);
    setAction(r.action);
    setSeverity(r.severity);
    setTargetTypes(r.targetTypes || ['post', 'video', 'reel', 'comment']);
    setRuleModalOpen(true);
  };

  const toggleTargetType = (t: string) => {
    setTargetTypes((prev) =>
      prev.includes(t) ? (prev.length > 1 ? prev.filter((x) => x !== t) : prev) : [...prev, t]
    );
  };

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    const list = rulesQuery.data?.rules || [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.pattern.toLowerCase().includes(q) ||
        r.ruleType.toLowerCase().includes(q)
    );
  }, [rulesQuery.data?.rules, ruleSearch]);

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    const list = queueQuery.data?.items || [];
    if (!q) return list;
    return list.filter(
      (item) =>
        item.reason.toLowerCase().includes(q) ||
        item.matchedSnippet.toLowerCase().includes(q) ||
        item.authorUsername.toLowerCase().includes(q) ||
        item.ruleName.toLowerCase().includes(q)
    );
  }, [queueQuery.data?.items, queueSearch]);

  const ruleColumns: TableColumn<FilterRule>[] = [
    {
      key: 'enabled',
      label: 'Active',
      render: (r) => (
        <button
          type="button"
          onClick={() => toggleRuleMutation.mutate(r)}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
            r.enabled ? 'bg-[#0866FF]' : 'bg-[#CED0D4] dark:bg-[#3A3B3C]'
          }`}
          aria-label={r.enabled ? 'Disable rule' : 'Enable rule'}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
              r.enabled ? 'translate-x-4.5' : 'translate-x-1'
            }`}
          />
        </button>
      ),
    },
    {
      key: 'name',
      label: 'Rule Name',
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <div>
          <p className="font-semibold text-[#050505] dark:text-[#E4E6EB]">{r.name}</p>
          <p className="text-xs text-[#65676B]">{r.ruleType} · {r.pattern.slice(0, 50) || '(policy)'}</p>
        </div>
      ),
    },
    {
      key: 'targets',
      label: 'Applies To',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {(r.targetTypes || []).map((t) => (
            <span
              key={t}
              className="rounded bg-[#F0F2F5] px-1.5 py-0.5 text-[0.75rem] font-semibold uppercase text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            >
              {t}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'action',
      label: 'Action',
      render: (r) => (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${
            r.action === 'block_upload' || r.action === 'auto_delete'
              ? 'bg-red-100 text-[#E41E3F] dark:bg-red-950/40'
              : r.action === 'auto_hide'
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-blue-100 text-[#0866FF] dark:bg-blue-950/40 dark:text-blue-300'
          }`}
        >
          {r.action.replace(/_/g, ' ')}
        </span>
      ),
    },
    {
      key: 'hitCount',
      label: 'Hits',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.hitCount,
      render: (r) => <span className="font-mono-tabular font-semibold">{r.hitCount}</span>,
    },
    {
      key: 'actions',
      label: 'Manage',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => openEditRule(r)}
            className="rounded-md border border-[#CED0D4] px-2 py-1 text-xs font-semibold hover:bg-[#F0F2F5] dark:border-[#3E4042] dark:hover:bg-[#3A3B3C]"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => deleteRuleMutation.mutate(r.id)}
            className="rounded-md p-1.5 text-[#E41E3F] hover:bg-[#FFF0F2] dark:hover:bg-red-950/30"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  const queueColumns: TableColumn<QueueItem>[] = [
    {
      key: 'target',
      label: 'Content',
      render: (item) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-[#E7F3FF] px-1.5 py-0.5 text-[0.6875rem] font-bold uppercase text-[#0866FF] dark:bg-[#0866FF]/20">
              {item.targetType}
            </span>
            <span className="font-mono text-xs font-semibold">#{item.targetId}</span>
            <span className="text-xs text-[#65676B]">by @{item.authorUsername}</span>
          </div>
          {item.matchedSnippet && (
            <p className="mt-1 max-w-md truncate text-xs text-[#050505] dark:text-[#E4E6EB]">
              “{item.matchedSnippet}”
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'reason',
      label: 'Matched Rule & Reason',
      render: (item) => (
        <div>
          <p className="text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]">{item.ruleName}</p>
          <p className="text-xs text-[#65676B]">{item.reason}</p>
        </div>
      ),
    },
    {
      key: 'severity',
      label: 'Severity',
      render: (item) => (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.75rem] font-bold uppercase ${
            item.severity === 'critical' || item.severity === 'high'
              ? 'bg-red-100 text-[#E41E3F] dark:bg-red-950/40'
              : item.severity === 'medium'
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <AlertTriangle className="h-3 w-3" />
          {item.severity}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: 'Flagged',
      sortable: true,
      sortValue: (item) => item.createdAt,
      render: (item) => <span className="text-xs text-[#65676B]">{formatRelativeTime(item.createdAt)}</span>,
    },
    {
      key: 'actions',
      label: 'Decision',
      align: 'right',
      render: (item) =>
        item.status === 'pending' ? (
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => resolveQueueMutation.mutate({ id: item.id, action: 'approve' })}
              className="inline-flex items-center gap-1 rounded-md bg-[#31A24C] px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
            </button>
            <button
              type="button"
              onClick={() => resolveQueueMutation.mutate({ id: item.id, action: 'remove' })}
              className="inline-flex items-center gap-1 rounded-md bg-[#E41E3F] px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        ) : (
          <span className="text-xs font-semibold capitalize text-[#65676B]">{item.status}</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#3E4042] dark:bg-[#242526]">
        <div className="flex items-center gap-2">
          {canManageQueue && (
            <button
              type="button"
              onClick={() => setSubTab('queue')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold ${
                subTab === 'queue'
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-[#F0F2F5] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
              }`}
            >
              <ShieldAlert className="h-4 w-4" />
              Moderation Queue
            </button>
          )}
          {canManageFilters && (
            <button
              type="button"
              onClick={() => setSubTab('rules')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold ${
                subTab === 'rules'
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-[#F0F2F5] text-[#050505] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
              }`}
            >
              <Bot className="h-4 w-4" />
              Automated Filter Rules
            </button>
          )}
        </div>

        {canManageFilters && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={scanMutation.isPending}
              onClick={() => scanMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CED0D4] px-3 py-2 text-xs font-semibold text-[#050505] hover:bg-[#F0F2F5] disabled:opacity-50 dark:border-[#3E4042] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanMutation.isPending ? 'animate-spin' : ''}`} />
              {scanMutation.isPending ? 'Scanning...' : 'Scan Existing Content'}
            </button>
            <button
              type="button"
              onClick={openNewRule}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0866FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0756D6]"
            >
              <Plus className="h-4 w-4" /> New Filter Rule
            </button>
          </div>
        )}
      </div>

      {scanResult && (
        <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-[#0866FF] dark:border-blue-900 dark:bg-blue-950/30">
          <span>{scanResult}</span>
          <button type="button" onClick={() => setScanResult(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {subTab === 'queue' && canManageQueue && (
        <AdminDataTable
          rows={filteredQueue}
          columns={queueColumns}
          isLoading={queueQuery.isLoading}
          searchValue={queueSearch}
          onSearchChange={setQueueSearch}
          searchPlaceholder="Search flagged items..."
          emptyMessage="Moderation queue is clear."
          filters={
            <div className="flex flex-wrap gap-2">
              <select
                value={queueStatus}
                onChange={(e) => setQueueStatus(e.target.value)}
                className="rounded-lg border border-[#CED0D4] px-2.5 py-1.5 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
              >
                <option value="pending">Pending Review</option>
                <option value="approved">Approved</option>
                <option value="removed">Removed</option>
                <option value="all">All Statuses</option>
              </select>
              <select
                value={queueTarget}
                onChange={(e) => setQueueTarget(e.target.value)}
                className="rounded-lg border border-[#CED0D4] px-2.5 py-1.5 text-xs font-semibold dark:border-[#3E4042] dark:bg-[#3A3B3C]"
              >
                <option value="all">All Types</option>
                <option value="post">Posts</option>
                <option value="video">Videos</option>
                <option value="reel">Reels</option>
                <option value="comment">Comments</option>
              </select>
            </div>
          }
        />
      )}

      {subTab === 'rules' && canManageFilters && (
        <AdminDataTable
          rows={filteredRules}
          columns={ruleColumns}
          isLoading={rulesQuery.isLoading}
          searchValue={ruleSearch}
          onSearchChange={setRuleSearch}
          searchPlaceholder="Search rules or patterns..."
          emptyMessage="No automated filter rules configured yet."
        />
      )}

      {ruleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#242526]">
            <div className="mb-4 flex items-center justify-between border-b border-[#E4E6EB] pb-3 dark:border-[#3E4042]">
              <h3 className="text-lg font-bold">
                {editingRule ? 'Edit Automated Filter Rule' : 'Create Automated Filter Rule'}
              </h3>
              <button type="button" onClick={() => setRuleModalOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B]">Rule Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Block Scam Links in Reels"
                  className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B]">Apply To</label>
                <div className="flex flex-wrap gap-2">
                  {(['post', 'video', 'reel', 'comment'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTargetType(t)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase ${
                        targetTypes.includes(t)
                          ? 'bg-[#0866FF] text-white'
                          : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#3A3B3C]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#65676B]">Filter Type</label>
                  <select
                    value={ruleType}
                    onChange={(e) => setRuleType(e.target.value as FilterRule['ruleType'])}
                    className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="keyword">Blocked Keywords</option>
                    <option value="regex">Regex Pattern</option>
                    <option value="domain_link">Blocked Domains</option>
                    <option value="media_policy">Media / Reel Policy</option>
                    <option value="spam_velocity">Spam Velocity (count/sec)</option>
                    <option value="ai_safety">AI Safety (Gemini)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#65676B]">Automated Action</label>
                  <select
                    value={action}
                    onChange={(e) => setAction(e.target.value as FilterRule['action'])}
                    className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                  >
                    <option value="flag_for_review">Flag for Review</option>
                    <option value="auto_hide">Auto-Hide from Feed</option>
                    <option value="auto_delete">Auto-Delete</option>
                    <option value="block_upload">Block Upload Immediately</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B]">
                  Pattern / Policy{' '}
                  <span className="font-normal">
                    (comma-separated keywords/domains, regex, `maxDurationSec:90`, `5/60`, or AI prompt)
                  </span>
                </label>
                <textarea
                  rows={3}
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  placeholder="e.g. spamword1, spamword2"
                  className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#65676B]">Severity</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as FilterRule['severity'])}
                  className="w-full rounded-lg border border-[#CED0D4] px-3 py-2 text-sm dark:border-[#3E4042] dark:bg-[#3A3B3C]"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 border-t border-[#E4E6EB] pt-3 dark:border-[#3E4042]">
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="rounded-lg border border-[#CED0D4] px-4 py-2 text-sm font-semibold dark:border-[#3E4042]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!name.trim() || saveRuleMutation.isPending}
                  onClick={() => saveRuleMutation.mutate()}
                  className="rounded-lg bg-[#0866FF] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {saveRuleMutation.isPending ? 'Saving...' : 'Save Rule'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

