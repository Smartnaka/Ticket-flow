import React, { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  public declare props: Readonly<Props>;
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = 'This page could not finish loading. Reload to try again.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error) {
        message = parsed.error.includes('permission')
          ? 'You do not have permission to open this view. Sign in with the right account and try again.'
          : parsed.error;
      }
    } catch {
      if (error.message) message = error.message;
    }
    return { hasError: true, errorMessage: message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught UI error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 py-16 text-[var(--text)]">
          <div className="w-full max-w-md space-y-5 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-8">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)]">
              Unable to load this page
            </h1>
            <p className="text-base leading-relaxed text-[var(--text-muted)]">{this.state.errorMessage}</p>
            <button
              onClick={() => window.location.reload()}
              className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
