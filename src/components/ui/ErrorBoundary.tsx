import React from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[var(--fb-canvas)] px-5 text-center text-[var(--fb-ink)]">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--fb-border)] bg-[var(--fb-surface)] p-6 shadow-xl">
            <h1 className="text-[1.125rem] font-bold">Something went wrong</h1>
            <p className="mt-1.5 text-[0.875rem] text-[var(--fb-ink-muted)]">
              jabutefy hit a temporary rendering issue. Reloading fixes it right away.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--fb-blue)] px-4 py-2.5 text-[0.9375rem] font-semibold text-white transition-colors hover:bg-[var(--fb-blue-hover)]"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload jabutefy</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

