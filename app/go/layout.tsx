import type { ReactNode } from "react";

import { AuthenticatedProviders } from "@/components/providers/authenticated-providers";

export const instant = false;

export default function GoLayout({ children }: { children: ReactNode }) {
  return <AuthenticatedProviders>{children}</AuthenticatedProviders>;
}
