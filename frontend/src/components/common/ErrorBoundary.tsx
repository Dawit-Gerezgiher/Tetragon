import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error('[tetragon] UI error captured:', error.message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B1220] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#121B2E] border border-slate-700 rounded-2xl p-6 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-white">Something went wrong</h1>
            <p className="text-sm text-slate-300">
              Tetragon caught an unexpected issue. Your saved progress on the server is safe.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-sm font-semibold cursor-pointer"
            >
              Reload Tetragon
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
