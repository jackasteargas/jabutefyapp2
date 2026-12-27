import React, { useId, useState } from 'react';

export const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

interface StarRatingProps {
  value: number | null;
  onChange?: (rating: number) => void;
  disabled?: boolean;
  readOnly?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}

export function StarGlyph({
  filled,
  className = 'h-6 w-6',
  strokeColor = '#A78BFA',
}: {
  filled: boolean;
  className?: string;
  strokeColor?: string;
}) {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A78BFA" />
          <stop offset="100%" stopColor="#60A5FA" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.6l2.82 5.72 6.31.92-4.56 4.45 1.08 6.28L12 17l-5.65 2.97 1.08-6.28L2.87 9.24l6.31-.92L12 2.6z"
        fill={filled ? `url(#${gradId})` : 'none'}
        stroke={filled ? `url(#${gradId})` : strokeColor}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StarRating({
  value,
  onChange,
  disabled = false,
  readOnly = false,
  size = 'lg',
  showLabel = true,
}: StarRatingProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const activeValue = hovered ?? value ?? 0;

  const iconSize = {
    sm: 'h-5 w-5',
    md: 'h-7 w-7',
    lg: 'h-9 w-9 sm:h-10 sm:w-10',
  }[size];

  const btnSize = {
    sm: 'h-8 w-8',
    md: 'h-10 w-10',
    lg: 'h-12 w-12 sm:h-13 sm:w-13',
  }[size];

  const isInteractive = !disabled && !readOnly && Boolean(onChange);

  return (
    <div className="flex flex-col items-center gap-3">
      <div
        role={isInteractive ? 'radiogroup' : 'img'}
        aria-label={
          value ? `Rating: ${value} out of 5 stars (${RATING_LABELS[value] ?? ''})` : 'Select a star rating'
        }
        onMouseLeave={() => isInteractive && setHovered(null)}
        className="flex items-center justify-center gap-2 sm:gap-3"
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const isFilled = star <= activeValue;
          const label = `${star} star${star === 1 ? '' : 's'} — ${RATING_LABELS[star]}`;
          if (!isInteractive) {
            return (
              <span key={star} className="inline-flex items-center justify-center">
                <StarGlyph
                  filled={isFilled}
                  className={iconSize}
                  strokeColor="rgba(167, 139, 250, 0.35)"
                />
              </span>
            );
          }

          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={value === star}
              aria-label={label}
              disabled={disabled}
              onMouseEnter={() => setHovered(star)}
              onFocus={() => setHovered(star)}
              onBlur={() => setHovered(null)}
              onClick={() => onChange?.(star)}
              className={`group relative flex ${btnSize} items-center justify-center rounded-full transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/70 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <StarGlyph
                filled={isFilled}
                className={`${iconSize} transition-all duration-150 ${
                  isFilled ? 'drop-shadow-[0_0_10px_rgba(167,139,250,0.45)]' : ''
                }`}
                strokeColor={isFilled ? '#A78BFA' : 'rgba(167, 139, 250, 0.45)'}
              />
            </button>
          );
        })}
      </div>

      {showLabel && (
        <div className="min-h-[24px] text-center">
          {activeValue > 0 ? (
            <p className="text-[0.9375rem] font-semibold text-[#A78BFA]">
              {activeValue} {activeValue === 1 ? 'star' : 'stars'} —{' '}
              <span className="text-[var(--fb-ink)]">{RATING_LABELS[activeValue]}</span>
            </p>
          ) : (
            <p className="text-[0.875rem] text-[var(--fb-ink-muted)]">
              Tap a star to select your rating
            </p>
          )}
        </div>
      )}
    </div>
  );
}

