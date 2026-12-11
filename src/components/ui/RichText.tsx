import React, { useEffect, useRef } from 'react';
import { useAppStore } from '../../store/useAppStore';

const HASHTAG_SPLIT_RE = /(#[\p{L}\p{N}_]{1,50})/gu;
const HASHTAG_EXACT_RE = /^#[\p{L}\p{N}_]{1,50}$/u;
const BOUNDARY_CHAR_RE = /[\s([{"'.,!?;:\-–—]/;

function isHashtagPart(parts: string[], idx: number): boolean {
  const part = parts[idx];
  if (!HASHTAG_EXACT_RE.test(part)) return false;
  if (idx === 0) return true;
  const prev = parts[idx - 1];
  if (!prev) return true;
  return BOUNDARY_CHAR_RE.test(prev[prev.length - 1]);
}

export function extractHashtags(text: string): string[] {
  const parts = text.split(HASHTAG_SPLIT_RE);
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

  const parts = text.split(HASHTAG_SPLIT_RE);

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
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}

/**
 * Textarea with live Facebook-blue hashtag highlighting while typing/uploading.
 * Keeps identical metrics and normal font-weight in the mirror backdrop so the caret never drifts.
 */
export function HashtagTextarea({
  value,
  onChange,
  placeholder,
  rows = 4,
  className = '',
  containerClassName = '',
  textStyleClass = 'text-[16px] leading-[1.48]',
  autoFocus,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  containerClassName?: string;
  textStyleClass?: string;
  autoFocus?: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const syncScroll = () => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  useEffect(() => {
    syncScroll();
  }, [value]);

  const parts = value.split(HASHTAG_SPLIT_RE);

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
              isHashtagPart(parts, idx) ? (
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
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{ WebkitTextFillColor: 'transparent' }}
        className={`relative z-10 block w-full resize-none bg-transparent font-normal text-transparent caret-[#050505] placeholder:text-[#65676B] selection:bg-[#0866FF]/20 focus:outline-none dark:caret-[#E4E6EB] dark:placeholder:text-[#B0B3B8] ${textStyleClass} ${className}`}
      />
    </div>
  );
}
