import React, { useEffect, useRef } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { MentionDropdown, useMentionAutocomplete } from './MentionPicker';

const TOKEN_SPLIT_RE = /(https?:\/\/[^\s<>()]+|#[\p{L}\p{N}_]{1,50}|@[a-zA-Z0-9_]{3,30})/gu;
const HASHTAG_EXACT_RE = /^#[\p{L}\p{N}_]{1,50}$/u;
const MENTION_EXACT_RE = /^@[a-zA-Z0-9_]{3,30}$/;
const URL_EXACT_RE = /^https?:\/\/[^\s<>()]+$/i;
const BOUNDARY_CHAR_RE = /[\s([{"'.,!?;:\-–—]/;

function hasTokenBoundary(parts: string[], idx: number): boolean {
  if (idx === 0) return true;
  const prev = parts[idx - 1];
  if (!prev) return true;
  return BOUNDARY_CHAR_RE.test(prev[prev.length - 1]);
}

function isHashtagPart(parts: string[], idx: number): boolean {
  return HASHTAG_EXACT_RE.test(parts[idx]) && hasTokenBoundary(parts, idx);
}

function isMentionPart(parts: string[], idx: number): boolean {
  return MENTION_EXACT_RE.test(parts[idx]) && hasTokenBoundary(parts, idx);
}

function trimUrlTrailingPunctuation(rawUrl: string): { url: string; trailing: string } {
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

export function extractHashtags(text: string): string[] {
  const parts = text.split(TOKEN_SPLIT_RE);
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (!isHashtagPart(parts, i)) continue;
    const clean = parts[i].toLowerCase();
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function extractFirstHttpUrl(text: string): string | null {
  const parts = text.split(TOKEN_SPLIT_RE);
  for (const part of parts) {
    if (URL_EXACT_RE.test(part)) {
      const { url } = trimUrlTrailingPunctuation(part);
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return parsed.toString();
        }
      } catch {
        // Ignore invalid URL token
      }
    }
  }
  return null;
}

export function RichText({
  text,
  className = '',
  hashtagClassName = 'font-medium text-[#0866FF] hover:underline dark:text-[#4D94FF]',
  onHashtagClick,
}: {
  text: string;
  className?: string;
  hashtagClassName?: string;
  onHashtagClick?: (tag: string) => void;
}) {
  const navigate = useAppStore((s) => s.navigate);
  if (!text) return null;

  const parts = text.split(TOKEN_SPLIT_RE);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (isHashtagPart(parts, idx)) {
          return (
            <button
              key={`${part}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onHashtagClick) {
                  onHashtagClick(part);
                } else {
                  navigate('search', { searchQuery: part });
                }
              }}
              className={`inline text-left ${hashtagClassName}`}
            >
              {part}
            </button>
          );
        }

        if (isMentionPart(parts, idx)) {
          const username = part.slice(1);
          return (
            <button
              key={`${part}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate('profile', { username });
              }}
              className={`inline text-left ${hashtagClassName}`}
            >
              {part}
            </button>
          );
        }

        if (URL_EXACT_RE.test(part) && hasTokenBoundary(parts, idx)) {
          const { url, trailing } = trimUrlTrailingPunctuation(part);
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
              <React.Fragment key={`${part}-${idx}`}>
                <a
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className={`inline break-all ${hashtagClassName}`}
                >
                  {url}
                </a>
                {trailing}
              </React.Fragment>
            );
          }
        }

        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}

/**
 * Textarea with live Facebook-blue hashtag and @mention highlighting plus @mention autocomplete.
 * Keeps identical metrics and normal font-weight in the mirror backdrop so the caret never drifts.
 */
export function HashtagTextarea({
  value,
  onChange,
  placeholder,
  rows = 4,
  className = '',
  containerClassName = '',
  textStyleClass = 'text-[1rem] leading-[1.48]',
  autoFocus,
  enableMentions = true,
  mentionPlacement = 'bottom',
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  containerClassName?: string;
  textStyleClass?: string;
  autoFocus?: boolean;
  enableMentions?: boolean;
  mentionPlacement?: 'top' | 'bottom';
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const mention = useMentionAutocomplete(value, onChange, textareaRef);

  const syncScroll = () => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  useEffect(() => {
    syncScroll();
  }, [value]);

  const parts = value.split(TOKEN_SPLIT_RE);

  return (
    <div className={`relative w-full ${containerClassName}`}>
      <div
        ref={backdropRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-y-auto whitespace-pre-wrap break-words font-normal text-[#050505] dark:text-[#E4E6EB] ${textStyleClass} ${className}`}
      >
        {value ? (
          <>
            {parts.map((part, idx) =>
              isHashtagPart(parts, idx) || isMentionPart(parts, idx) ? (
                <span key={idx} className="text-[#0866FF] dark:text-[#4D94FF]">
                  {part}
                </span>
              ) : (
                <React.Fragment key={idx}>{part}</React.Fragment>
              )
            )}
            {value.endsWith('\n') ? '\u200B' : null}
          </>
        ) : null}
      </div>

      <textarea
        ref={textareaRef}
        rows={rows}
        autoFocus={autoFocus}
        value={value}
        onScroll={syncScroll}
        onClick={() => {
          if (enableMentions) mention.syncFromInput();
        }}
        onKeyUp={() => {
          if (enableMentions) mention.syncFromInput();
        }}
        onKeyDown={(e) => {
          if (enableMentions) {
            mention.handleKeyDown(e);
          }
        }}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{ WebkitTextFillColor: 'transparent' }}
        className={`relative z-10 block w-full resize-none bg-transparent font-normal text-transparent caret-[#050505] placeholder:text-[#65676B] selection:bg-[#0866FF]/20 focus:outline-none dark:caret-[#E4E6EB] dark:placeholder:text-[#B0B3B8] ${textStyleClass} ${className}`}
      />

      {enableMentions && (
        <MentionDropdown
          isOpen={mention.isOpen}
          items={mention.items}
          loading={mention.loading}
          activeIndex={mention.activeIndex}
          onSelect={mention.selectCandidate}
          onHover={mention.setActiveIndex}
          placement={mentionPlacement}
        />
      )}
    </div>
  );
}
