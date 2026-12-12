import type { ReactNode } from "react";

/**
 * Wraps a route's content so it fades in on navigation. Used by the
 * `template.tsx` files, which remount on every route change.
 *
 * Opacity only, on purpose — see `.vd-page-enter` in `globals.css`.
 */
export function PageEnter({ children }: { children: ReactNode }) {
  return <div className="vd-page-enter">{children}</div>;
}
