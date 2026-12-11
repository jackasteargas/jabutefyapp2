import React, { useRef } from 'react';
import { Clapperboard, Image as ImageIcon, Link2, MapPin, Smile } from 'lucide-react';
import { setPendingCreateFiles } from '../lib/createHandoff';
import { useAppStore } from '../store/useAppStore';
import { Avatar, Card } from './ui/Primitives';

export function PostComposer({
  groupId,
  pageId,
  eventId,
  contextLabel,
  placeholder,
  triggerId = 'kith-open-composer',
}: {
  groupId?: number;
  pageId?: number;
  eventId?: number;
  contextLabel?: string;
  placeholder?: string;
  triggerId?: string;
}) {
  const user = useAppStore((s) => s.user);
  const navigate = useAppStore((s) => s.navigate);
  const openCreate = useAppStore((s) => s.openCreate);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const quickMediaRef = useRef<HTMLInputElement>(null);

  const isScoped = Boolean(groupId || pageId || eventId);
  const baseContext = {
    groupId,
    pageId,
    eventId,
    contextLabel,
  };

  const handleQuickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setPendingCreateFiles(files);
    openCreate({ ...baseContext, mode: 'post' });
  };

  return (
    <>
      <input
        ref={quickMediaRef}
        type="file"
        multiple
        accept="image/*,video/*,.mp4,.mov,.webm,.m4v,.3gp,.mkv,.ogv"
        onChange={handleQuickFiles}
        className="hidden"
      />

      <Card flushMobile className="px-3 py-2.5 sm:px-4 sm:pb-2.5 sm:pt-3">
        {/* Top Row: Avatar + prompt opening the full-page upload studio + quick gallery shortcut */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (!user) {
                openAuthModal('Sign in to view your profile');
                return;
              }
              navigate('profile', { username: user.username });
            }}
            className="shrink-0"
          >
            <Avatar src={user?.avatarUrl} name={user?.fullName || 'Guest'} size="md" />
          </button>
          <button
            id={triggerId}
            type="button"
            onClick={() => openCreate({ ...baseContext, mode: 'post' })}
            className="flex-1 rounded-full bg-transparent px-1 py-2 text-left text-[14.5px] text-[#050505]/75 transition-colors sm:bg-[#F0F2F5] sm:px-4 sm:text-[#65676B] sm:hover:bg-[#E4E6EB] dark:text-[#E4E6EB]/85 sm:dark:bg-[#3A3B3C] sm:dark:text-[#B0B3B8] sm:dark:hover:bg-[#4E4F50]"
          >
            {placeholder || "What's on your mind?"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!user) {
                openAuthModal('Sign in to upload photos or videos');
                return;
              }
              quickMediaRef.current?.click();
            }}
            aria-label="Add photo or video"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#31A24C] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] sm:hidden"
          >
            <ImageIcon className="h-[22px] w-[22px]" />
          </button>
        </div>

        {/* Desktop quick launchers into the dedicated full-page Create view */}
        <div className="mt-2.5 hidden grid-cols-3 border-t border-[#E4E6EB] pt-2 dark:border-[#3E4042] sm:grid">
          <button
            type="button"
            onClick={() => {
              if (!user) {
                openAuthModal('Sign in to upload photos or videos');
                return;
              }
              quickMediaRef.current?.click();
            }}
            className="flex items-center justify-center gap-2 rounded-lg py-2 text-[14px] font-semibold text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
          >
            <ImageIcon className="h-5 w-5 text-[#45BD62]" />
            <span>Photo / Video</span>
          </button>

          {!isScoped ? (
            <button
              type="button"
              onClick={() => openCreate({ mode: 'reel' })}
              className="flex items-center justify-center gap-2 rounded-lg py-2 text-[14px] font-semibold text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
            >
              <Clapperboard className="h-5 w-5 text-[#FE2C55]" />
              <span>Reel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openCreate({ ...baseContext, mode: 'post', initialPanel: 'location' })}
              className="flex items-center justify-center gap-2 rounded-lg py-2 text-[14px] font-semibold text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
            >
              <MapPin className="h-5 w-5 text-[#F5533D]" />
              <span>Location</span>
            </button>
          )}

          {!isScoped ? (
            <button
              type="button"
              onClick={() => openCreate({ mode: 'post', initialPanel: 'feeling' })}
              className="flex items-center justify-center gap-2 rounded-lg py-2 text-[14px] font-semibold text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
            >
              <Smile className="h-5 w-5 text-[#E59A00]" />
              <span>Feeling</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openCreate({ ...baseContext, mode: 'post', initialPanel: 'link' })}
              className="flex items-center justify-center gap-2 rounded-lg py-2 text-[14px] font-semibold text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
            >
              <Link2 className="h-5 w-5 text-[#0866FF]" />
              <span>Link</span>
            </button>
          )}
        </div>
      </Card>
    </>
  );
}
