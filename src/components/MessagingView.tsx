import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCheck,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Send,
  SmilePlus,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { extractFirstHttpUrl } from './ui/RichText';
import { Avatar, Card, Modal, formatRelativeTime } from './ui/Primitives';

const CHAT_REACTIONS = ['❤️', '😆', '😮', '😢', '😡', '👍'] as const;
const URL_SPLIT_RE = /(https?:\/\/[^\s<>()]+)/gi;

function trimUrlTrailing(rawUrl: string): { url: string; trailing: string } {
  let url = rawUrl;
  let trailing = '';
  while (url.length > 0 && /[.,!?;:)\]'"]$/.test(url)) {
    const ch = url[url.length - 1];
    if (ch === ')' && (url.match(/\(/g)?.length || 0) >= (url.match(/\)/g)?.length || 0)) {
      break;
    }
    trailing = ch + trailing;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

function renderMessageTextWithLinks(text: string, isMine: boolean) {
  const parts = text.split(URL_SPLIT_RE);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      const { url, trailing } = trimUrlTrailing(part);
      let safeHref = '';
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          safeHref = parsed.toString();
        }
      } catch {
        safeHref = '';
      }
      if (safeHref) {
        return (
          <React.Fragment key={`${idx}-${safeHref}`}>
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={`underline underline-offset-2 decoration-[1.5px] break-all font-medium transition-opacity hover:opacity-80 ${
                isMine ? 'text-white decoration-white/80' : 'text-[#0866FF] dark:text-[#60A5FA]'
              }`}
            >
              {url}
            </a>
            {trailing}
          </React.Fragment>
        );
      }
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

interface LinkPreviewData {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

function MessageLinkPreviewCard({ url, isMine }: { url: string; isMine: boolean }) {
  const { data } = useQuery({
    queryKey: ['link-preview', url],
    queryFn: () =>
      apiFetch<{ preview: LinkPreviewData }>(
        `/api/links/preview?url=${encodeURIComponent(url)}`
      ),
    staleTime: 1000 * 60 * 10,
    retry: false,
  });

  const preview = data?.preview;
  if (!preview || (!preview.title && !preview.description && !preview.image)) return null;

  let host = url;
  try {
    host = new URL(preview.url || url).hostname.replace(/^www\./i, '');
  } catch {
    host = url;
  }

  return (
    <a
      href={preview.url || url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`mt-2 block w-full max-w-[280px] overflow-hidden rounded-xl border transition-opacity hover:opacity-95 ${
        isMine
          ? 'border-white/20 bg-white/10 text-white'
          : 'border-slate-200/80 bg-white text-slate-900 dark:border-white/10 dark:bg-[#242526] dark:text-[#E4E6EB]'
      }`}
    >
      {preview.image && (
        <div className="h-32 w-full overflow-hidden bg-black/5 dark:bg-white/5">
          <img
            src={preview.image}
            alt={preview.title || host}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      )}
      <div className="flex items-start justify-between gap-2 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[10px] font-semibold uppercase tracking-wide ${
              isMine ? 'text-white/75' : 'text-slate-500 dark:text-[#B0B3B8]'
            }`}
          >
            {preview.siteName || host}
          </p>
          {preview.title && (
            <p className="mt-0.5 line-clamp-2 text-xs font-bold leading-snug">
              {preview.title}
            </p>
          )}
          {preview.description && (
            <p
              className={`mt-0.5 line-clamp-2 text-[11px] leading-snug ${
                isMine ? 'text-white/80' : 'text-slate-500 dark:text-[#B0B3B8]'
              }`}
            >
              {preview.description}
            </p>
          )}
        </div>
        <ExternalLink
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
            isMine ? 'text-white/70' : 'text-slate-400'
          }`}
        />
      </div>
    </a>
  );
}

interface ConvSummary {
  id: number;
  isGroup: boolean;
  title: string;
  members: Array<{
    id: number;
    username: string;
    fullName: string;
    avatarUrl: string;
    isOnline: boolean;
  }>;
  lastMessage: {
    id: number;
    senderId: number;
    body: string;
    attachmentName: string;
    createdAt: string;
  } | null;
  unreadCount: number;
}

interface MessageReactionSummary {
  emoji: string;
  count: number;
  reactedByMe?: boolean;
}

interface MessageItem {
  id: number;
  conversationId: number;
  senderId: number;
  sender?: { id: number; fullName: string; avatarUrl: string };
  body: string;
  attachmentUrl: string;
  attachmentName: string;
  attachmentType: string;
  reactions?: MessageReactionSummary[];
  createdAt: string;
}

export function MessagingView({
  typingUsers,
  sendTyping,
}: {
  typingUsers: Record<number, number[]>;
  sendTyping: (conversationId: number, recipientIds: number[], isTyping: boolean) => void;
}) {
  const me = useAppStore((s) => s.user);
  const selectedConversationId = useAppStore((s) => s.selectedConversationId);
  const navigate = useAppStore((s) => s.navigate);
  const queryClient = useQueryClient();

  const [convSearch, setConvSearch] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<{
    url: string;
    name: string;
    type: string;
  } | null>(null);
  const [uploadingPct, setUploadingPct] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [selectedFriends, setSelectedFriends] = useState<number[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [reactPickerMsgId, setReactPickerMsgId] = useState<number | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const convsQuery = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiFetch<{ conversations: ConvSummary[] }>('/api/conversations'),
  });

  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () =>
      apiFetch<{
        friends: Array<{ id: number; username: string; fullName: string; avatarUrl: string }>;
      }>('/api/friends'),
  });

  const conversations = convsQuery.data?.conversations || [];
  const activeConvId = selectedConversationId || conversations[0]?.id || null;
  const activeConv = conversations.find((c) => c.id === activeConvId) || null;

  const msgsQuery = useQuery({
    queryKey: ['messages', activeConvId, msgSearch],
    queryFn: () =>
      apiFetch<{
        messages: MessageItem[];
        readReceipts: Array<{ userId: number; lastReadMessageId: number }>;
      }>(`/api/conversations/${activeConvId}/messages?q=${encodeURIComponent(msgSearch)}`),
    enabled: Boolean(activeConvId),
  });

  const messagesList = msgsQuery.data?.messages || [];

  useEffect(() => {
    if (activeConvId && messagesList.length > 0) {
      const lastId = messagesList[messagesList.length - 1].id;
      apiFetch(`/api/conversations/${activeConvId}/read`, {
        method: 'POST',
        body: JSON.stringify({ lastReadMessageId: lastId }),
      })
        .then(() => queryClient.invalidateQueries({ queryKey: ['conversations'] }))
        .catch(() => {});
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeConvId, messagesList.length]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  const sendMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/conversations/${activeConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: draft,
          attachmentUrl: attachment?.url || '',
          attachmentName: attachment?.name || '',
          attachmentType: attachment?.type || '',
        }),
      }),
    onSuccess: () => {
      setDraft('');
      setAttachment(null);
      setUploadError('');
      queryClient.invalidateQueries({ queryKey: ['messages', activeConvId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const deleteMsgMutation = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/messages/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', activeConvId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const reactMsgMutation = useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: number; emoji: string }) =>
      apiFetch(`/api/messages/${messageId}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      }),
    onSuccess: () => {
      setReactPickerMsgId(null);
      queryClient.invalidateQueries({ queryKey: ['messages', activeConvId] });
    },
  });

  const createConvMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ conversationId: number }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({
          participantIds: selectedFriends,
          isGroup: selectedFriends.length > 1,
          title: groupTitle,
        }),
      }),
    onSuccess: (d) => {
      setNewChatOpen(false);
      setSelectedFriends([]);
      setGroupTitle('');
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      navigate('messages', { conversationId: d.conversationId });
    },
  });

  const handleAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingPct(1);
    try {
      const uploaded = await uploadMediaWithProgress(
        file,
        (pct) => setUploadingPct(pct),
        undefined,
        { purpose: 'message' }
      );
      setAttachment({ url: uploaded.url, name: file.name, type: uploaded.mimeType || file.type });
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to upload attachment. Please try again.');
    } finally {
      setUploadingPct(null);
    }
  };

  const getConvLabel = (c: ConvSummary) => {
    if (c.isGroup && c.title) return c.title;
    const others = c.members.filter((m) => m.id !== me?.id);
    return others.map((o) => o.fullName).join(', ') || 'Conversation';
  };

  const filteredConvs = conversations.filter((c) =>
    getConvLabel(c).toLowerCase().includes(convSearch.toLowerCase())
  );

  const activeTyping = activeConvId
    ? (typingUsers[activeConvId] || []).filter((id) => id !== me?.id)
    : [];
  const activePeerOnline = activeConv
    ? activeConv.members.some((m) => m.id !== me?.id && m.isOnline)
    : false;
  const showMobileThread = Boolean(selectedConversationId && activeConv);

  const isImageAttachment = (type: string, url: string) =>
    type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(url);

  return (
    <Card
      flushMobile
      className="grid h-[calc(100dvh-44px-env(safe-area-inset-top,0px))] min-h-[480px] grid-cols-1 overflow-hidden border border-slate-200/80 shadow-sm dark:border-white/10 md:h-[calc(100vh-8.5rem)] md:grid-cols-12"
    >
      {/* Left Conversation List */}
      <div
        className={`${
          showMobileThread ? 'hidden md:flex' : 'flex'
        } min-h-0 flex-col border-b border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#1C1D1E] md:col-span-4 md:border-b-0 md:border-r`}
      >
        <div className="flex items-center justify-between px-4 py-3.5">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-[#E4E6EB]">
            Messages
          </h1>
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            aria-label="New conversation"
            title="New message"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF5FF] text-[#0866FF] transition-colors hover:bg-[#DCEEFF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]"
          >
            <Plus className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="px-3.5 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Search messages"
              className="w-full rounded-full bg-[#F0F2F5] py-2 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/30 dark:bg-[#2C2D2E] dark:text-[#E4E6EB] dark:placeholder:text-[#8E9297]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
          {filteredConvs.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-[#E4E6EB]">
                No conversations yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#8E9297]">
                Start a chat with a friend using the + button.
              </p>
            </div>
          ) : (
            filteredConvs.map((c) => {
              const peer = c.members.find((m) => m.id !== me?.id) || c.members[0];
              const isSelected = c.id === activeConvId;
              const hasUnread = c.unreadCount > 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate('messages', { conversationId: c.id })}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-[#EBF5FF] dark:bg-[#0866FF]/15'
                      : 'hover:bg-[#F2F3F5] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Avatar
                    src={peer?.avatarUrl}
                    name={getConvLabel(c)}
                    size="md"
                    isOnline={Boolean(peer?.isOnline)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`truncate text-sm ${
                          hasUnread ? 'font-bold' : 'font-semibold'
                        } text-slate-900 dark:text-[#E4E6EB]`}
                      >
                        {getConvLabel(c)}
                      </p>
                      {c.lastMessage && (
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {formatRelativeTime(c.lastMessage.createdAt)}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p
                        className={`truncate text-xs ${
                          hasUnread
                            ? 'font-semibold text-slate-900 dark:text-white'
                            : 'text-slate-500 dark:text-[#B0B3B8]'
                        }`}
                      >
                        {c.lastMessage
                          ? c.lastMessage.body || c.lastMessage.attachmentName || 'Sent an attachment'
                          : 'No messages yet'}
                      </p>
                      {hasUnread && (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#0866FF] px-1.5 text-[11px] font-bold text-white font-mono-tabular">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Conversation */}
      <div
        className={`${
          showMobileThread ? 'flex' : 'hidden md:flex'
        } min-h-0 flex-col bg-[#F7F8FA] dark:bg-[#151617] md:col-span-8`}
      >
        {!activeConv ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EBF5FF] text-[#0866FF] dark:bg-[#0866FF]/15 dark:text-[#60A5FA]">
              <Send className="h-6 w-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-[#E4E6EB]">
              Your messages
            </h2>
            <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-[#B0B3B8]">
              Select a conversation from the left or start a new chat with your friends.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3.5 py-2.5 dark:border-white/10 dark:bg-[#1C1D1E] sm:px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Back to chats"
                  onClick={() => navigate('messages', { conversationId: null })}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#3A3B3C] md:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <Avatar
                  src={activeConv.members.find((m) => m.id !== me?.id)?.avatarUrl}
                  name={getConvLabel(activeConv)}
                  size="sm"
                  isOnline={activePeerOnline}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-[#E4E6EB]">
                    {getConvLabel(activeConv)}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-[#B0B3B8]">
                    {activeTyping.length > 0 ? (
                      <span className="text-[#0866FF] dark:text-[#60A5FA]">Typing...</span>
                    ) : activePeerOnline ? (
                      <span className="text-emerald-600 dark:text-emerald-400">Active now</span>
                    ) : activeConv.isGroup ? (
                      `${activeConv.members.length} members`
                    ) : (
                      'Offline'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {searchOpen ? (
                  <div className="flex items-center gap-1 rounded-full bg-[#F0F2F5] px-2.5 py-1 dark:bg-[#2C2D2E]">
                    <Search className="h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={msgSearch}
                      onChange={(e) => setMsgSearch(e.target.value)}
                      placeholder="Find in chat..."
                      autoFocus
                      className="w-28 bg-transparent text-xs focus:outline-none dark:text-[#E4E6EB] sm:w-40"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setMsgSearch('');
                        setSearchOpen(false);
                      }}
                      className="rounded-full p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                      aria-label="Close search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    aria-label="Search in conversation"
                    title="Search in conversation"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-[#F0F2F5] hover:text-slate-800 dark:text-[#B0B3B8] dark:hover:bg-white/10"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3 sm:px-5">
              {messagesList.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="text-sm font-medium text-slate-500 dark:text-[#B0B3B8]">
                    {msgSearch ? 'No messages match your search.' : 'Say hello to start the conversation!'}
                  </p>
                </div>
              ) : (
                messagesList.map((m) => {
                  const mine = m.senderId === me?.id;
                  const readByOther = (msgsQuery.data?.readReceipts || []).some(
                    (r) => r.userId !== me?.id && r.lastReadMessageId >= m.id
                  );
                  const reactions = m.reactions || [];
                  const pickerOpen = reactPickerMsgId === m.id;
                  const firstUrl = m.body ? extractFirstHttpUrl(m.body) : null;
                  const isImg = m.attachmentUrl
                    ? isImageAttachment(m.attachmentType, m.attachmentUrl)
                    : false;

                  return (
                    <div
                      key={m.id}
                      className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                    >
                      {!mine && (
                        <Avatar
                          src={m.sender?.avatarUrl}
                          name={m.sender?.fullName || 'Member'}
                          size="xs"
                        />
                      )}
                      <div
                        className={`group relative flex max-w-[82%] flex-col sm:max-w-[72%] ${
                          mine ? 'items-end' : 'items-start'
                        }`}
                      >
                        {pickerOpen && (
                          <div
                            className={`absolute bottom-full z-20 mb-1.5 flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-lg dark:border-white/15 dark:bg-[#242526] ${
                              mine ? 'right-0' : 'left-0'
                            }`}
                          >
                            {CHAT_REACTIONS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() =>
                                  reactMsgMutation.mutate({ messageId: m.id, emoji })
                                }
                                className="flex h-8 w-8 items-center justify-center rounded-full text-lg transition-transform hover:scale-125 active:scale-95"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}

                        <div
                          className={`flex items-center gap-1.5 ${
                            mine ? 'flex-row-reverse' : 'flex-row'
                          }`}
                        >
                          <div
                            onDoubleClick={() =>
                              reactMsgMutation.mutate({ messageId: m.id, emoji: '❤️' })
                            }
                            className={`overflow-hidden rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.05)] select-text ${
                              mine
                                ? 'rounded-br-md bg-[#0866FF] text-white'
                                : 'rounded-bl-md border border-slate-200/70 bg-white text-slate-900 dark:border-white/10 dark:bg-[#242526] dark:text-[#E4E6EB]'
                            }`}
                          >
                            {m.body && (
                              <p className="whitespace-pre-wrap break-words">
                                {renderMessageTextWithLinks(m.body, mine)}
                              </p>
                            )}

                            {firstUrl && <MessageLinkPreviewCard url={firstUrl} isMine={mine} />}

                            {m.attachmentUrl && (
                              <div className={m.body || firstUrl ? 'mt-2' : ''}>
                                {isImg ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({
                                        url: m.attachmentUrl,
                                        name: m.attachmentName || 'Photo',
                                      })
                                    }
                                    className="group/img relative block overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-white/60"
                                    aria-label="View full image"
                                  >
                                    <img
                                      src={m.attachmentUrl}
                                      alt={m.attachmentName || 'Shared photo'}
                                      loading="lazy"
                                      className="max-h-64 w-auto rounded-xl object-cover transition-transform duration-200 group-hover/img:scale-[1.02]"
                                    />
                                    <span className="pointer-events-none absolute inset-0 bg-black/0 transition-colors group-hover/img:bg-black/15" />
                                  </button>
                                ) : (
                                  <a
                                    href={m.attachmentUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium underline underline-offset-2 ${
                                      mine
                                        ? 'bg-white/15 text-white hover:bg-white/25'
                                        : 'bg-[#F0F2F5] text-slate-800 hover:bg-slate-200 dark:bg-white/10 dark:text-[#E4E6EB]'
                                    }`}
                                  >
                                    <FileText className="h-4 w-4 shrink-0" />
                                    <span className="max-w-[200px] truncate">
                                      {m.attachmentName || 'Attachment'}
                                    </span>
                                  </a>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Quick React & Delete triggers */}
                          <div className="flex items-center gap-0.5 opacity-80 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() =>
                                setReactPickerMsgId((curr) => (curr === m.id ? null : m.id))
                              }
                              aria-label="React to message"
                              title="React"
                              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-[#E4E6EB]"
                            >
                              <SmilePlus className="h-3.5 w-3.5" />
                            </button>
                            {mine && (
                              <button
                                type="button"
                                onClick={() => deleteMsgMutation.mutate(m.id)}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/30"
                                title="Delete message"
                                aria-label="Delete message"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {reactions.length > 0 && (
                          <div className="z-10 -mt-1.5 flex flex-wrap items-center gap-1 px-1">
                            {reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() =>
                                  reactMsgMutation.mutate({ messageId: m.id, emoji: r.emoji })
                                }
                                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold shadow-xs transition-transform active:scale-90 ${
                                  r.reactedByMe
                                    ? 'border-[#0866FF]/40 bg-[#EBF5FF] text-[#0866FF] dark:bg-[#263951] dark:text-[#5AA7FF]'
                                    : 'border-black/10 bg-white text-[#050505] dark:border-white/15 dark:bg-[#242526] dark:text-[#E4E6EB]'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                {r.count > 1 && <span className="font-mono-tabular">{r.count}</span>}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="mt-1 flex items-center gap-1 px-1 text-[11px] text-slate-400">
                          <span>{formatRelativeTime(m.createdAt)}</span>
                          {mine && readByOther && (
                            <CheckCheck className="h-3.5 w-3.5 text-[#0866FF] dark:text-[#60A5FA]" />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Upload Status / Attachment Preview */}
            {(uploadError || uploadingPct !== null || attachment) && (
              <div className="border-t border-slate-200/70 bg-white px-4 py-2 dark:border-white/10 dark:bg-[#1C1D1E]">
                {uploadError && (
                  <div className="flex items-center justify-between rounded-lg bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 dark:bg-red-950/30 dark:text-red-300">
                    <span>{uploadError}</span>
                    <button type="button" onClick={() => setUploadError('')} aria-label="Dismiss error">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {uploadingPct !== null && (
                  <div className="flex items-center gap-2.5 text-xs font-medium text-slate-600 dark:text-[#B0B3B8]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#0866FF]" />
                    <span>Uploading… {uploadingPct}%</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                      <div
                        className="h-full bg-[#0866FF] transition-all"
                        style={{ width: `${Math.min(100, uploadingPct)}%` }}
                      />
                    </div>
                  </div>
                )}
                {attachment && uploadingPct === null && (
                  <div className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 bg-[#F7F8FA] p-1.5 pr-3 dark:border-white/10 dark:bg-[#2C2D2E]">
                    {isImageAttachment(attachment.type, attachment.url) ? (
                      <img
                        src={attachment.url}
                        alt={attachment.name}
                        className="h-11 w-11 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#EBF5FF] text-[#0866FF]">
                        <FileText className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0 max-w-[180px]">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-[#E4E6EB]">
                        {attachment.name}
                      </p>
                      <p className="text-[11px] text-slate-500">Ready to send</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      aria-label="Remove attachment"
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-slate-600 hover:bg-red-100 hover:text-red-600 dark:bg-white/10 dark:text-[#E4E6EB]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if ((!draft.trim() && !attachment) || uploadingPct !== null) return;
                sendMutation.mutate();
                sendTyping(
                  activeConv.id,
                  activeConv.members.map((m) => m.id),
                  false
                );
              }}
              className="flex items-center gap-1.5 border-t border-slate-200/80 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-[#1C1D1E] sm:gap-2 sm:px-4"
            >
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                onChange={handleAttach}
                className="hidden"
              />
              <input
                ref={fileInputRef}
                type="file"
                onChange={handleAttach}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                disabled={uploadingPct !== null}
                aria-label="Send photo"
                title="Send photo"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#0866FF] transition-colors hover:bg-[#EBF5FF] disabled:opacity-50 dark:text-[#60A5FA] dark:hover:bg-[#0866FF]/15"
              >
                <ImageIcon className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingPct !== null}
                aria-label="Attach file"
                title="Attach file"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-[#F0F2F5] disabled:opacity-50 dark:text-[#B0B3B8] dark:hover:bg-white/10"
              >
                <Paperclip className="h-4.5 w-4.5" />
              </button>
              <input
                type="text"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  sendTyping(
                    activeConv.id,
                    activeConv.members.map((m) => m.id),
                    e.target.value.length > 0
                  );
                }}
                placeholder="Write a message..."
                className="flex-1 rounded-full bg-[#F0F2F5] px-4 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/30 dark:bg-[#2C2D2E] dark:text-[#E4E6EB] dark:placeholder:text-[#8E9297]"
              />
              <button
                type="submit"
                disabled={
                  sendMutation.isPending ||
                  uploadingPct !== null ||
                  (!draft.trim() && !attachment)
                }
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0866FF] text-white shadow-sm transition-colors hover:bg-[#0654D4] disabled:opacity-45"
              >
                {sendMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </form>
          </>
        )}
      </div>

      {/* Full-Screen Photo Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/92 p-4 backdrop-blur-xs"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Full image preview"
        >
          <div className="absolute right-4 top-4 flex items-center gap-2">
            <a
              href={lightboxImage.url}
              download={lightboxImage.name || 'image'}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
              title="Open / Download image"
              aria-label="Open or download image"
            >
              <Download className="h-5 w-5" />
            </a>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
              aria-label="Close image preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.name || 'Full size image'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
          />
          {lightboxImage.name && (
            <p className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 truncate max-w-[80vw] rounded-full bg-black/60 px-3.5 py-1 text-xs font-medium text-white/90">
              {lightboxImage.name}
            </p>
          )}
        </div>
      )}

      <Modal open={newChatOpen} onClose={() => setNewChatOpen(false)} title="New Conversation">
        <div className="space-y-4">
          {selectedFriends.length > 1 && (
            <input
              type="text"
              placeholder="Group chat name (optional)"
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-[#3A3B3C] dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          )}
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {(friendsQuery.data?.friends || []).length === 0 ? (
              <p className="text-sm text-slate-500">Add friends first to start a conversation.</p>
            ) : (
              (friendsQuery.data?.friends || []).map((f) => {
                const checked = selectedFriends.includes(f.id);
                return (
                  <label
                    key={f.id}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50 dark:border-[#3A3B3C] dark:hover:bg-white/5"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={f.avatarUrl} name={f.fullName} size="sm" />
                      <span className="text-sm font-medium text-slate-900 dark:text-[#E4E6EB]">
                        {f.fullName}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedFriends((prev) =>
                          checked ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                        )
                      }
                    />
                  </label>
                );
              })
            )}
          </div>
          <button
            type="button"
            disabled={selectedFriends.length === 0 || createConvMutation.isPending}
            onClick={() => createConvMutation.mutate()}
            className="w-full rounded-lg bg-[#0866FF] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0654D4] disabled:opacity-50"
          >
            Start Chat
          </button>
        </div>
      </Modal>
    </Card>
  );
}
