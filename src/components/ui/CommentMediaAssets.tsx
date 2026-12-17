import React from 'react';
import { Upload } from 'lucide-react';

export interface CommentStickerDef {
  id: string;
  label: string;
  bg: string;
  ring: string;
  render: (sizeClass?: string) => React.ReactNode;
}

export const COMMENT_STICKERS: CommentStickerDef[] = [
  {
    id: 'sticker:love',
    label: 'Heart Eyes',
    bg: 'from-[#FF5E7E] to-[#E11D48]',
    ring: 'ring-[#FB7185]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Heart sticker">
        <defs>
          <linearGradient id="stk-love" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FF758F" />
            <stop offset="100%" stopColor="#E11D48" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="28" fill="url(#stk-love)" />
        <path
          d="M32 48s-15-9.2-15-19.2c0-5 3.9-8.8 8.6-8.8 2.8 0 5.3 1.4 6.4 3.5 1.1-2.1 3.6-3.5 6.4-3.5 4.7 0 8.6 3.8 8.6 8.8C47 38.8 32 48 32 48Z"
          fill="#FFF"
        />
        <circle cx="24" cy="26" r="2.2" fill="#FFE4E6" opacity="0.7" />
      </svg>
    ),
  },
  {
    id: 'sticker:haha',
    label: 'Laugh',
    bg: 'from-[#FDE047] to-[#F59E0B]',
    ring: 'ring-[#FBBF24]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Laugh sticker">
        <defs>
          <linearGradient id="stk-haha" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="28" fill="url(#stk-haha)" />
        <path d="M18 24l7 3-7 3M46 24l-7 3 7 3" stroke="#1E293B" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d="M19 36c2 8 7.5 13 13 13s11-5 13-13H19Z" fill="#1E293B" />
        <path d="M24 44c2.2 2.2 5 3.4 8 3.4s5.8-1.2 8-3.4c-2-1.8-4.8-2.4-8-2.4s-6 .6-8 2.4Z" fill="#F43F5E" />
        <path d="M11 33c-3 2-4 5.5-2 7.5s5.5 1 6-2c.2-1.4-.4-3.8-4-5.5Zm42 0c3 2 4 5.5 2 7.5s-5.5 1-6-2c-.2-1.4.4-3.8 4-5.5Z" fill="#38BDF8" />
      </svg>
    ),
  },
  {
    id: 'sticker:fire',
    label: 'Fire',
    bg: 'from-[#FB923C] to-[#DC2626]',
    ring: 'ring-[#F97316]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Fire sticker">
        <defs>
          <linearGradient id="stk-fire" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FACC15" />
            <stop offset="55%" stopColor="#F97316" />
            <stop offset="100%" stopColor="#DC2626" />
          </linearGradient>
        </defs>
        <path
          d="M34 6c2 9-5 13-5 20 0 3 2 5 4 5 3 0 5-3 4-8 8 5 14 14 14 23 0 10-8.5 16-19 16S13 55 13 44c0-9 6-17 12-22-1 5 2 8 4 8 2-8 1-16 5-24Z"
          fill="url(#stk-fire)"
        />
        <path
          d="M32 36c4 4 6 8 6 12a6 6 0 1 1-12 0c0-4 2-8 6-12Z"
          fill="#FEF08A"
        />
      </svg>
    ),
  },
  {
    id: 'sticker:clap',
    label: 'Clap',
    bg: 'from-[#38BDF8] to-[#2563EB]',
    ring: 'ring-[#38BDF8]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Clap sticker">
        <circle cx="32" cy="32" r="28" fill="#0F172A" />
        <path d="M18 14l-3-6m17 3V5m14 9l3-6" stroke="#FACC15" strokeWidth="3" strokeLinecap="round" />
        <rect x="18" y="24" width="13" height="24" rx="6" transform="rotate(-14 24 36)" fill="#FDBA74" />
        <rect x="33" y="24" width="13" height="24" rx="6" transform="rotate(14 39 36)" fill="#FDE047" />
      </svg>
    ),
  },
  {
    id: 'sticker:100',
    label: '100',
    bg: 'from-[#EF4444] to-[#B91C1C]',
    ring: 'ring-[#EF4444]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="100 sticker">
        <rect x="6" y="10" width="52" height="44" rx="14" fill="#DC2626" />
        <text x="32" y="39" textAnchor="middle" fill="#FFFFFF" fontSize="22" fontWeight="900" fontFamily="system-ui, sans-serif">
          100
        </text>
        <path d="M14 45h36M16 50h32" stroke="#FDE047" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'sticker:cool',
    label: 'Cool',
    bg: 'from-[#22D3EE] to-[#0284C7]',
    ring: 'ring-[#22D3EE]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Cool sticker">
        <circle cx="32" cy="32" r="28" fill="#FACC15" />
        <rect x="12" y="21" width="17" height="11" rx="4" fill="#0F172A" />
        <rect x="35" y="21" width="17" height="11" rx="4" fill="#0F172A" />
        <rect x="28" y="24" width="8" height="3" fill="#0F172A" />
        <path d="M22 42c4 4 16 4 20 0" stroke="#0F172A" strokeWidth="3.2" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
  {
    id: 'sticker:wow',
    label: 'Mind Blown',
    bg: 'from-[#A855F7] to-[#6366F1]',
    ring: 'ring-[#A855F7]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Wow sticker">
        <circle cx="32" cy="34" r="25" fill="#FBBF24" />
        <circle cx="23" cy="30" r="4" fill="#0F172A" />
        <circle cx="41" cy="30" r="4" fill="#0F172A" />
        <ellipse cx="32" cy="44" rx="5.5" ry="7.5" fill="#0F172A" />
        <path d="M14 14l4 6m14-12v7m18-1l-4 6" stroke="#A855F7" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'sticker:party',
    label: 'Party',
    bg: 'from-[#EC4899] to-[#8B5CF6]',
    ring: 'ring-[#EC4899]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Party sticker">
        <circle cx="32" cy="32" r="28" fill="#1E1B4B" />
        <polygon points="14,50 28,20 44,36" fill="#F43F5E" />
        <polygon points="20,44 28,25 38,35" fill="#FACC15" />
        <circle cx="46" cy="18" r="4" fill="#38BDF8" />
        <circle cx="20" cy="18" r="3" fill="#4ADE80" />
        <circle cx="48" cy="44" r="3.5" fill="#F472B6" />
        <path d="M36 16c4 1 6 5 4 9" stroke="#FDE047" strokeWidth="3" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
  {
    id: 'sticker:thumbsup',
    label: 'Approved',
    bg: 'from-[#3B82F6] to-[#1D4ED8]',
    ring: 'ring-[#3B82F6]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Thumbs up sticker">
        <circle cx="32" cy="32" r="28" fill="#2563EB" />
        <rect x="16" y="29" width="8" height="19" rx="3" fill="#93C5FD" />
        <path
          d="M26 29l5-13c1.5-2 4.5-1 4.5 2v8h10c3 0 5 2.5 4.2 5.4l-2.6 11c-.6 2.6-2.8 4.6-5.5 4.6H26V29Z"
          fill="#FFFFFF"
        />
      </svg>
    ),
  },
  {
    id: 'sticker:star',
    label: 'Superstar',
    bg: 'from-[#FACC15] to-[#EA580C]',
    ring: 'ring-[#FACC15]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Star sticker">
        <circle cx="32" cy="32" r="28" fill="#0F172A" />
        <polygon
          points="32,10 38.5,24 54,26 42.5,36.5 45.5,52 32,44.5 18.5,52 21.5,36.5 10,26 25.5,24"
          fill="#FACC15"
        />
        <circle cx="27" cy="31" r="2.2" fill="#0F172A" />
        <circle cx="37" cy="31" r="2.2" fill="#0F172A" />
        <path d="M28 37c2.5 2 5.5 2 8 0" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
  {
    id: 'sticker:rocket',
    label: 'Rocket',
    bg: 'from-[#0EA5E9] to-[#6366F1]',
    ring: 'ring-[#0EA5E9]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Rocket sticker">
        <circle cx="32" cy="32" r="28" fill="#0F172A" />
        <path d="M32 10c8 7 11 18 11 28H21c0-10 3-21 11-28Z" fill="#F8FAFC" />
        <path d="M32 10c4 4 7 9 8.5 14h-17C25 19 28 14 32 10Z" fill="#F43F5E" />
        <circle cx="32" cy="29" r="5" fill="#38BDF8" />
        <path d="M21 32l-7 8h7v-8Zm22 0l7 8h-7v-8Z" fill="#F43F5E" />
        <path d="M27 40l5 13 5-13H27Z" fill="#FACC15" />
      </svg>
    ),
  },
  {
    id: 'sticker:coffee',
    label: 'Vibe',
    bg: 'from-[#10B981] to-[#059669]',
    ring: 'ring-[#10B981]/40',
    render: (sizeClass = 'h-14 w-14') => (
      <svg viewBox="0 0 64 64" className={sizeClass} aria-label="Coffee sticker">
        <circle cx="32" cy="32" r="28" fill="#064E3B" />
        <rect x="16" y="26" width="24" height="20" rx="6" fill="#FFFFFF" />
        <path d="M40 29h4a5 5 0 0 1 0 10h-4" stroke="#FFFFFF" strokeWidth="3.5" fill="none" />
        <path d="M23 18c0-3 3-4 3-7m8 7c0-3 3-4 3-7" stroke="#6EE7B7" strokeWidth="2.8" strokeLinecap="round" fill="none" />
        <rect x="14" y="47" width="28" height="3.5" rx="1.75" fill="#A7F3D0" />
      </svg>
    ),
  },
];

export const COMMENT_GIFS: Array<{ id: string; label: string; url: string }> = [
  { id: 'heart', label: 'Love', url: '/assets/gifs/heart.gif' },
  { id: 'haha', label: 'Haha', url: '/assets/gifs/haha.gif' },
  { id: 'fire', label: 'Fire', url: '/assets/gifs/fire.gif' },
  { id: 'clap', label: 'Clap', url: '/assets/gifs/clap.gif' },
  { id: 'party', label: 'Party', url: '/assets/gifs/party.gif' },
  { id: 'wow', label: 'Wow', url: '/assets/gifs/wow.gif' },
  { id: 'thumbsup', label: 'Nice', url: '/assets/gifs/thumbsup.gif' },
  { id: 'rocket', label: 'Boost', url: '/assets/gifs/rocket.gif' },
];

const STICKER_MAP = new Map(COMMENT_STICKERS.map((s) => [s.id, s]));

export function CommentStickerGraphic({
  stickerId,
  sizeClass = 'h-20 w-20',
}: {
  stickerId: string;
  sizeClass?: string;
}) {
  const def = STICKER_MAP.get(stickerId);
  if (!def) return null;
  return <div className="inline-flex select-none items-center justify-center">{def.render(sizeClass)}</div>;
}

export function CommentMediaPicker({
  activeTab,
  onTabChange,
  onSelectSticker,
  onSelectGif,
  onUploadGifClick,
}: {
  activeTab: 'sticker' | 'gif';
  onTabChange: (tab: 'sticker' | 'gif') => void;
  onSelectSticker: (stickerId: string) => void;
  onSelectGif: (gifUrl: string) => void;
  onUploadGifClick: () => void;
}) {
  return (
    <div className="mb-2 overflow-hidden rounded-2xl border border-[#CFD9DE] bg-white shadow-lg dark:border-[#333639] dark:bg-[#16181C]">
      <div className="flex items-center justify-between border-b border-[#EFF3F4] px-3 py-1.5 dark:border-[#2F3336]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange('sticker')}
            className={`rounded-full px-3 py-1 text-[0.75rem] font-bold transition-colors ${
              activeTab === 'sticker'
                ? 'bg-[#1D9BF0]/15 text-[#1D9BF0]'
                : 'text-[#536471] hover:bg-[#EFF3F4] dark:text-[#71767B] dark:hover:bg-[#2F3336]'
            }`}
          >
            Stickers
          </button>
          <button
            type="button"
            onClick={() => onTabChange('gif')}
            className={`rounded-full px-3 py-1 text-[0.75rem] font-bold transition-colors ${
              activeTab === 'gif'
                ? 'bg-[#1D9BF0]/15 text-[#1D9BF0]'
                : 'text-[#536471] hover:bg-[#EFF3F4] dark:text-[#71767B] dark:hover:bg-[#2F3336]'
            }`}
          >
            GIFs
          </button>
        </div>
        {activeTab === 'gif' && (
          <button
            type="button"
            onClick={onUploadGifClick}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.75rem] font-semibold text-[#1D9BF0] hover:bg-[#1D9BF0]/10"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload GIF</span>
          </button>
        )}
      </div>

      {activeTab === 'sticker' ? (
        <div className="grid max-h-48 grid-cols-4 gap-1.5 overflow-y-auto p-2.5">
          {COMMENT_STICKERS.map((s) => (
            <button
              key={s.id}
              type="button"
              title={s.label}
              onClick={() => onSelectSticker(s.id)}
              className="flex flex-col items-center justify-center gap-1 rounded-xl p-1.5 transition-transform hover:scale-105 hover:bg-[#F7F9F9] active:scale-95 dark:hover:bg-[#22252A]"
            >
              {s.render('h-12 w-12')}
              <span className="text-[0.6875rem] font-medium text-[#536471] dark:text-[#71767B]">
                {s.label}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto p-2.5">
          {COMMENT_GIFS.map((g) => (
            <button
              key={g.id}
              type="button"
              title={g.label}
              onClick={() => onSelectGif(g.url)}
              className="group relative overflow-hidden rounded-xl border border-[#EFF3F4] bg-[#0F172A] transition-transform hover:scale-[1.03] active:scale-95 dark:border-[#2F3336]"
            >
              <img
                src={g.url}
                alt={g.label}
                className="aspect-[4/3] w-full object-cover"
              />
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-1 py-0.5 text-[0.6875rem] font-semibold text-white">
                {g.label}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
