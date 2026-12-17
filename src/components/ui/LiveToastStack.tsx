import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { Avatar } from './Primitives';

export function LiveToastStack() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const navigate = useAppStore((s) => s.navigate);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) => {
      const remaining = Math.max(800, 4500 - (Date.now() - t.createdAt));
      return window.setTimeout(() => dismissToast(t.id), remaining);
    });
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [toasts, dismissToast]);

  if (toasts.length === 0) return null;

  return (
    <div
      data-no-swipe="true"
      aria-live="polite"
      className="pointer-events-none fixed left-2.5 right-2.5 top-[58px] z-50 flex flex-col gap-2 md:left-auto md:right-4 md:top-[66px] md:w-[340px]"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="animate-toast-in pointer-events-auto flex items-center gap-3 rounded-2xl border border-black/8 bg-white/95 p-2.5 shadow-[0_10px_28px_rgba(0,0,0,0.16)] backdrop-blur-md dark:border-white/12 dark:bg-[#242526]/95"
        >
          <button
            type="button"
            onClick={() => {
              navigate(toast.navTarget, toast.navOpts);
              dismissToast(toast.id);
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus:outline-none"
          >
            <div className="relative shrink-0">
              <Avatar
                src={toast.avatarUrl}
                name={toast.avatarName || toast.title}
                size="sm"
              />
              {toast.emojiBadge && (
                <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[0.75rem] shadow-xs dark:bg-[#18191A]">
                  {toast.emojiBadge}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.8125rem] font-bold text-[#050505] dark:text-[#E4E6EB]">
                {toast.title}
              </p>
              <p className="truncate text-[0.75rem] text-[#65676B] dark:text-[#B0B3B8]">
                {toast.body}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#B0B3B8] dark:hover:bg-[#3A3B3C]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
