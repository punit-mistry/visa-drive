"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";

import {
  AccountBlockedState,
  AccountSetupState,
} from "@/components/shared/account-state";
import { useCurrentUser } from "@/hooks/use-current-user";

/**
 * Post-sign-in landing. Sends each person to the one surface that is theirs:
 * partners to the partner portal, staff to the CRM, everyone else to the
 * customer dashboard. UX only - every surface is still enforced server-side.
 */
export default function GoPage() {
  const router = useRouter();
  const { isSignedIn: clerkSignedIn } = useAuth();
  const { user, isLoading, isStaff, isPartner, profileIssue } = useCurrentUser();

  useEffect(() => {
    if (clerkSignedIn === false) {
      router.replace("/sign-in");
      return;
    }
    if (isLoading || !user) return;
    router.replace(
      isPartner ? "/partner/dashboard" : isStaff ? "/admin" : "/dashboard",
    );
  }, [clerkSignedIn, isLoading, user, isPartner, isStaff, router]);

  if (profileIssue === "deleted") return <AccountBlockedState reason="deleted" />;
  return <AccountSetupState stalled={profileIssue !== null} />;
}
