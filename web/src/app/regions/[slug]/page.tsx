"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { getRegionBySlug, type UserProfile } from "@jaaukya/shared";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { RegionEventsSection } from "@/components/regions/RegionEventsSection";
import { RegionHeroSection } from "@/components/regions/RegionHeroSection";
import { RegionSpotsSection } from "@/components/regions/RegionSpotsSection";
import { RegionThreadsSection } from "@/components/regions/RegionThreadsSection";
import { submitContentReport } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

function RegionDetailPageContent({
  session,
  profile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  signOut: () => void;
}) {
  const params = useParams<{ slug: string }>();
  const region = useMemo(() => getRegionBySlug(params.slug), [params.slug]);
  const [reportNotice, setReportNotice] = useState("");
  const [reportError, setReportError] = useState("");

  if (!region) {
    return (
      <AppShell session={session} profile={profile} onSignOut={signOut}>
        <div className="rounded-[28px] bg-white p-8 text-center shadow-xs">
          <h1 className="text-xl font-extrabold text-[#141923]">Region not found</h1>
          <p className="mt-2 text-sm text-[#6B7280]">
            Choose any of India’s 28 states or 8 union territories from the directory.
          </p>
          <Link
            href="/explore"
            className="mt-4 inline-block rounded-full bg-[#EE7A44] px-6 py-2.5 text-xs font-bold text-white"
          >
            Browse all 36 regions
          </Link>
        </div>
      </AppShell>
    );
  }

  async function handleReport(targetType: "spot" | "thread", targetId: string) {
    if (!region) return;
    setReportNotice("");
    setReportError("");
    try {
      await submitContentReport(session, {
        targetType,
        targetId,
        regionCode: region.code,
        reason: "Flagged by community member for admin review",
      });
      setReportNotice("Thank you — this item has been queued for admin moderation review.");
    } catch (err) {
      setReportError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  return (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      {reportNotice && (
        <div className="mb-4 rounded-2xl bg-[#EAF6F0] px-4 py-3 text-xs font-bold text-[#1D7A56]">
          {reportNotice}
        </div>
      )}
      <div className="mb-4">
        <Link
          href="/explore"
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All 36 Regions
        </Link>
      </div>

      <RegionHeroSection session={session} profile={profile} region={region} />
      <RegionSpotsSection
        session={session}
        region={region}
        onReportSpot={(spotId) => handleReport("spot", spotId)}
      />
      <RegionThreadsSection session={session} region={region} externalError={reportError} />
      <RegionEventsSection session={session} region={region} />
    </AppShell>
  );
}

export default function RegionDetailPage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <RegionDetailPageContent session={session} profile={profile} signOut={signOut} />
      )}
    </AuthGate>
  );
}
