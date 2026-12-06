import { Component, Suspense, type ReactNode } from "react";

/**
 * A dialog the app downloads the first time it opens (its own script, not part of start-up).
 * While it loads nothing shows (or `fallback`, for a workspace that must not look empty).
 * If the script cannot be fetched (offline, or an old page after an update), the dialog is
 * closed and `fail` says so on one line, instead of a blank page.
 */
export function Deferred({ what, fail, fallback = null, children }: { what: string; fail: (text: string) => void; fallback?: ReactNode; children: ReactNode }) {
  return (
    <LoadBoundary what={what} fail={fail}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </LoadBoundary>
  );
}

class LoadBoundary extends Component<{ what: string; fail: (text: string) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(err: unknown) {
    const why = err instanceof Error ? err.message : String(err);
    this.props.fail(`${this.props.what} could not be loaded (${why}). Reload the page and try again.`);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
