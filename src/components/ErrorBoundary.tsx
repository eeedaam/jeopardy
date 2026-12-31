import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Unhandled application error:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen stage-backdrop flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-stage-850 border border-stage-700 rounded-xl p-8 text-center">
            <h1 className="font-display-board text-4xl font-bold text-gold-400 mb-3">
              Something Went Wrong
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed mb-6">
              The app encountered an unexpected error while loading this screen. Try returning home to continue.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-5 py-2.5 rounded-lg bg-gold-500 text-stage-950 font-semibold text-sm hover:bg-gold-400 transition-colors cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
