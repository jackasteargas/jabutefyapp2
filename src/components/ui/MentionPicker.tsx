import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { Avatar, VerifiedBadge } from './Primitives';

export interface MentionCandidate {
  id: number;
  username: string;
  fullName: string;
  avatarUrl: string;
  isVerified?: boolean;
}

export interface ActiveMentionMatch {
  query: string;
  startIndex: number;
  endIndex: number;
}

const MENTION_AT_CARET_RE = /(?:^|[\s([{"'.,!?;:\-–—])@([a-zA-Z0-9_]{0,30})$/;

export function detectActiveMention(
  text: string,
  caretPos: number | null | undefined
): ActiveMentionMatch | null {
  const pos = typeof caretPos === 'number' && caretPos >= 0 ? caretPos : text.length;
  const before = text.slice(0, pos);
  const match = MENTION_AT_CARET_RE.exec(before);
  if (!match) return null;
  const query = match[1] || '';
  const startIndex = pos - query.length - 1;
  if (startIndex < 0 || text[startIndex] !== '@') return null;
  return {
    query,
    startIndex,
    endIndex: pos,
  };
}

export function applyMentionSelection(
  text: string,
  match: ActiveMentionMatch,
  username: string
): { nextText: string; nextCaretPos: number } {
  const prefix = text.slice(0, match.startIndex);
  const suffix = text.slice(match.endIndex);
  const needsSpace = suffix.length === 0 || !/^\s/.test(suffix);
  const inserted = `@${username}${needsSpace ? ' ' : ''}`;
  return {
    nextText: `${prefix}${inserted}${suffix}`,
    nextCaretPos: prefix.length + inserted.length,
  };
}

export function useMentionAutocomplete(
  value: string,
  onChange: (next: string) => void,
  inputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>
) {
  const [match, setMatch] = useState<ActiveMentionMatch | null>(null);
  const [items, setItems] = useState<MentionCandidate[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const syncFromInput = useCallback(() => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? value.length;
    setMatch(detectActiveMention(value, caret));
  }, [value, inputRef]);

  useEffect(() => {
    syncFromInput();
  }, [value, syncFromInput]);

  useEffect(() => {
    if (!match) {
      setItems([]);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ctrl;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ users: MentionCandidate[] }>(
          `/api/users/mention-search?q=${encodeURIComponent(match.query)}`,
          { signal: ctrl.signal }
        );
        if (!ctrl.signal.aborted) {
          setItems(res.users || []);
          setActiveIndex(0);
          setLoading(false);
        }
      } catch {
        if (!ctrl.signal.aborted) {
          setItems([]);
          setLoading(false);
        }
      }
    }, 120);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [match?.query, Boolean(match)]);

  const selectCandidate = useCallback(
    (candidate: MentionCandidate) => {
      if (!match) return;
      const { nextText, nextCaretPos } = applyMentionSelection(
        value,
        match,
        candidate.username
      );
      onChange(nextText);
      setMatch(null);
      setItems([]);
      window.requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          try {
            el.setSelectionRange(nextCaretPos, nextCaretPos);
          } catch {
            // Ignore selection errors on unsupported elements
          }
        }
      });
    },
    [match, value, onChange, inputRef]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>): boolean => {
      if (!match || items.length === 0) return false;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (idx + 1) % items.length);
        return true;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => (idx - 1 + items.length) % items.length);
        return true;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = items[activeIndex] || items[0];
        if (chosen) selectCandidate(chosen);
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMatch(null);
        setItems([]);
        return true;
      }
      return false;
    },
    [match, items, activeIndex, selectCandidate]
  );

  return {
    isOpen: Boolean(match && (items.length > 0 || loading)),
    items,
    loading,
    activeIndex,
    setActiveIndex,
    selectCandidate,
    handleKeyDown,
    syncFromInput,
    close: () => {
      setMatch(null);
      setItems([]);
    },
  };
}

export function MentionDropdown({
  isOpen,
  items,
  loading,
  activeIndex,
  onSelect,
  onHover,
  placement = 'bottom',
}: {
  isOpen: boolean;
  items: MentionCandidate[];
  loading?: boolean;
  activeIndex: number;
  onSelect: (candidate: MentionCandidate) => void;
  onHover?: (index: number) => void;
  placement?: 'top' | 'bottom';
}) {
  if (!isOpen) return null;

  return (
    <div
      role="listbox"
      aria-label="Mention people"
      className={`absolute left-0 right-0 z-40 max-h-60 overflow-y-auto rounded-xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-1 shadow-xl ${
        placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`}
    >
      {items.length === 0 && loading ? (
        <p className="px-3 py-2 text-[0.8125rem] text-[var(--fb-ink-muted)]">
          Searching people...
        </p>
      ) : (
        items.map((person, idx) => (
          <button
            key={person.id}
            type="button"
            role="option"
            aria-selected={idx === activeIndex}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(person);
            }}
            onMouseEnter={() => onHover?.(idx)}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
              idx === activeIndex
                ? 'bg-[var(--fb-blue-soft)]'
                : 'hover:bg-[var(--fb-surface-alt)]'
            }`}
          >
            <Avatar src={person.avatarUrl} name={person.fullName} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="truncate text-[0.875rem] font-semibold text-[var(--fb-ink)]">
                  {person.fullName}
                </span>
                {person.isVerified && <VerifiedBadge size="xs" />}
              </div>
              <p className="truncate text-[0.75rem] text-[var(--fb-ink-muted)]">
                @{person.username}
              </p>
            </div>
          </button>
        ))
      )}
    </div>
  );
}

