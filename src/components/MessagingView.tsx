import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCheck, FileText, Paperclip, Plus, Search, Send, SmilePlus, Trash2 } from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Card, Modal, formatRelativeTime } from './ui/Primitives';

const CHAT_REACTIONS = ['❤️', '😆', '😮', '😢', '😡', '👍'] as const;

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
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<{
    url: string;
    name: string;
    type: string;
  } | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [selectedFriends, setSelectedFriends] = useState<number[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [reactPickerMsgId, setReactPickerMsgId] = useState<number | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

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
    if (!file) return;
    const uploaded = await uploadMediaWithProgress(file, undefined, undefined, { purpose: 'message' });
    setAttachment({ url: uploaded.url, name: file.name, type: uploaded.mimeType });
  };

  const getConvLabel = (c: ConvSummary) => {
    if (c.isGroup && c.title) return c.title;
    const others = c.members.filter((m) => m.id !== me?.id);
    return others.map((o) => o.fullName).join(', ') || 'Conversation';
  };

  const filteredConvs = conversations.filter((c) =>
    getConvLabel(c).toLowerCase().includes(convSearch.toLowerCase())
  );

  const activeTyping = activeConvId ? (typingUsers[activeConvId] || []).filter((id) => id !== me?.id) : [];

  const showMobileThread = Boolean(selectedConversationId && activeConv);

  return (
    <Card
      flushMobile
      className="grid h-[calc(100dvh-44px-env(safe-area-inset-top,0px))] min-h-[460px] grid-cols-1 overflow-hidden md:h-[calc(100vh-8.5rem)] md:grid-cols-12"
    >
      {/* Left Conversation List */}
      <div
        className={`${
          showMobileThread ? 'hidden md:flex' : 'flex'
        } min-h-0 flex-col border-b border-slate-200 dark:border-[#3A3B3C] md:col-span-4 md:border-b-0 md:border-r`}
      >
        <div className="flex items-center justify-between p-3.5">
          <h1 className="text-lg font-bold text-slate-900 dark:text-[#E4E6EB]">Chats</h1>
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            aria-label="New conversation"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F0F2F5] text-slate-700 hover:bg-slate-200 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Search conversations"
              className="w-full rounded-full bg-[#F0F2F5] py-2 pl-9 pr-3 text-sm focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
          {filteredConvs.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-500">
              No conversations yet. Start a chat with a friend.
            </p>
          ) : (
            filteredConvs.map((c) => {
              const peer = c.members.find((m) => m.id !== me?.id) || c.members[0];
              const isSelected = c.id === activeConvId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate('messages', { conversationId: c.id })}
                  className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-[#E7F3FF] dark:bg-[#263951]'
                      : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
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
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-[#E4E6EB]">
                        {getConvLabel(c)}
                      </p>
                      {c.unreadCount > 0 && (
                        <span className="rounded-full bg-[#1877F2] px-1.5 py-0.5 text-[0.75rem] font-bold text-white font-mono-tabular">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500 dark:text-[#B0B3B8]">
                      {c.lastMessage
                        ? c.lastMessage.body || c.lastMessage.attachmentName
                        : 'No messages yet'}
                    </p>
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
        } min-h-0 flex-col md:col-span-8`}
      >
        {!activeConv ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <h2 className="text-base font-semibold text-slate-900 dark:text-[#E4E6EB]">
              Select a conversation
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Choose an existing thread or start a new message with your friends.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-3 dark:border-[#3A3B3C] sm:px-4">
              <div className="flex items-center gap-2.5 min-w-0">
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
                  isOnline={activeConv.members.some((m) => m.id !== me?.id && m.isOnline)}
                />
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-[#E4E6EB]">
                    {getConvLabel(activeConv)}
                  </p>
                  {activeTyping.length > 0 && (
                    <p className="text-xs text-[#1877F2]">Typing...</p>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
                placeholder="Search in chat..."
                className="w-40 rounded-lg bg-[#F0F2F5] px-2.5 py-1.5 text-xs focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messagesList.map((m) => {
                const mine = m.senderId === me?.id;
                const readByOther = (msgsQuery.data?.readReceipts || []).some(
                  (r) => r.userId !== me?.id && r.lastReadMessageId >= m.id
                );
                const reactions = m.reactions || [];
                const pickerOpen = reactPickerMsgId === m.id;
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
                    <div className={`group relative max-w-[75%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                      {pickerOpen && (
                        <div
                          className={`absolute bottom-full z-20 mb-1.5 flex items-center gap-0.5 rounded-full border border-[#E4E6EB] bg-white px-2 py-1 shadow-[0_6px_20px_rgba(0,0,0,0.18)] dark:border-[#3E4042] dark:bg-[#242526] ${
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
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[1.125rem] transition-transform hover:scale-125 active:scale-95"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className={`flex items-center gap-1.5 ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
                        <div
                          onDoubleClick={() =>
                            reactMsgMutation.mutate({ messageId: m.id, emoji: '❤️' })
                          }
                          className={`rounded-2xl px-3.5 py-2 text-sm select-text ${
                            mine
                              ? 'bg-[#1877F2] text-white'
                              : 'bg-[#F0F2F5] text-slate-900 dark:bg-[#3A3B3C] dark:text-[#E4E6EB]'
                          }`}
                        >
                          {m.body && <p className="whitespace-pre-wrap">{m.body}</p>}
                          {m.attachmentUrl && (
                            <div className="mt-1.5">
                              {m.attachmentType.startsWith('image/') ? (
                                <img
                                  src={m.attachmentUrl}
                                  alt={m.attachmentName}
                                  className="max-h-52 rounded-lg object-cover"
                                />
                              ) : (
                                <a
                                  href={m.attachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 underline"
                                >
                                  <FileText className="h-4 w-4" />
                                  <span>{m.attachmentName || 'Attachment'}</span>
                                </a>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Quick React & Delete triggers */}
                        <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() =>
                              setReactPickerMsgId((curr) => (curr === m.id ? null : m.id))
                            }
                            aria-label="React to message"
                            title="React"
                            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-[#F0F2F5] hover:text-slate-700 dark:hover:bg-[#3A3B3C] dark:hover:text-[#E4E6EB]"
                          >
                            <SmilePlus className="h-3.5 w-3.5" />
                          </button>
                          {mine && (
                            <button
                              type="button"
                              onClick={() => deleteMsgMutation.mutate(m.id)}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-[#FFF0F2] hover:text-red-500 dark:hover:bg-red-950/30"
                              title="Delete message"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {reactions.length > 0 && (
                        <div className="-mt-1.5 z-10 flex flex-wrap items-center gap-1 px-1">
                          {reactions.map((r) => (
                            <button
                              key={r.emoji}
                              type="button"
                              onClick={() =>
                                reactMsgMutation.mutate({ messageId: m.id, emoji: r.emoji })
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[0.75rem] font-semibold shadow-xs transition-transform active:scale-90 ${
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

                      <div className="mt-0.5 flex items-center gap-1.5 text-[0.75rem] text-slate-400">
                        <span>{formatRelativeTime(m.createdAt)}</span>
                        {mine && readByOther && <CheckCheck className="h-3.5 w-3.5 text-[#1877F2]" />}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {attachment && (
              <div className="mx-4 mb-2 flex items-center justify-between rounded-lg bg-[#F0F2F5] px-3 py-1.5 text-xs dark:bg-[#3A3B3C]">
                <span className="truncate">{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="text-red-600 font-semibold"
                >
                  Remove
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim() && !attachment) return;
                sendMutation.mutate();
                sendTyping(
                  activeConv.id,
                  activeConv.members.map((m) => m.id),
                  false
                );
              }}
              className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-[#3A3B3C]"
            >
              <label className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]">
                <Paperclip className="h-4 w-4" />
                <input type="file" onChange={handleAttach} className="hidden" />
              </label>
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
                className="flex-1 rounded-full bg-[#F0F2F5] px-4 py-2 text-sm focus:outline-none dark:bg-[#3A3B3C] dark:text-[#E4E6EB]"
              />
              <button
                type="submit"
                disabled={sendMutation.isPending || (!draft.trim() && !attachment)}
                aria-label="Send message"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1877F2] text-white disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        )}
      </div>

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
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 p-2.5 dark:border-[#3A3B3C]"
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
            className="w-full rounded-lg bg-[#1877F2] py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Start Chat
          </button>
        </div>
      </Modal>
    </Card>
  );
}
