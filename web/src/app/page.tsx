"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  getRegionByCode,
  INDIA_REGIONS,
  PREDEFINED_TRIP_TEMPLATES,
  SEEDED_COMMUNITY_THREADS,
  type CircleConnection,
  type Trip,
  type UserProfile,
} from "@jaaukya/shared";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  MapPin,
  MessageSquare,
  Plus,
  Sparkles,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { ModeSwitchOverlay, ModeToggleSwitch } from "@/components/ModeSwitchOverlay";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { isAdminSession, type AuthSession } from "@/lib/auth";
import {
  addTripFriend,
  createCustomTrip,
  createTripFromRegion,
  loadDashboardData,
  saveProfile,
  type InboxProposal,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

const tripSteps = ["Where", "When", "Details", "Together"] as const;
const tripCategories = ["Winter", "Beach", "Heritage", "Hills", "Spiritual", "Nature", "Island"] as const;
const inputClass = "mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]";

const tripArt = (index: number) => `/trips/trip${index >= 0 && index <= 3 ? index : 0}.webp`;

function HomePageContent({
  session,
  profile: initialProfile,
  updateProfile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  updateProfile: (next: UserProfile) => void;
  signOut: () => void;
}) {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [switchingMode, setSwitchingMode] = useState<"parent" | "traveler" | null>(null);

  const [proposals, setProposals] = useState<InboxProposal[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [circle, setCircle] = useState<CircleConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // A guided, private trip setup, followed by explicit guardian sharing.
  const [showNewTrip, setShowNewTrip] = useState(false);
  const [newStep, setNewStep] = useState(0);
  const [createdTrip, setCreatedTrip] = useState<Trip | null>(null);
  const [newReason, setNewReason] = useState("");
  const [newBudget, setNewBudget] = useState("");
  const [newCategory, setNewCategory] = useState<string>("Nature");
  const [newArt, setNewArt] = useState(0);
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [inviteFailures, setInviteFailures] = useState<string[]>([]);
  const [wizardError, setWizardError] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newOrigin, setNewOrigin] = useState("");
  const [newDestination, setNewDestination] = useState("");
  const [newDates, setNewDates] = useState("");
  const [newRegionCode, setNewRegionCode] = useState("");
  const [creatingTrip, setCreatingTrip] = useState(false);

  useEffect(() => {
    setProfile(initialProfile);
  }, [initialProfile]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    async function loadDashboard(active: AuthSession) {
      try {
        const data = await loadDashboardData(active);
        if (cancelled) return;
        setProfile(data.profile);
        setProposals(data.proposals);
        setTrips(data.trips);
        setCircle(data.circle);
      } catch (err) {
        if (!cancelled) {
          setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadDashboard(session);
    return () => {
      cancelled = true;
    };
  }, [session]);

  async function handleUseTemplate(regionCode: string) {
    if (!session) return;
    setError("");
    setCreatingTrip(true);
    try {
      const created = await createTripFromRegion(session, regionCode, {
        origin: profile.homeCity || undefined,
      });
      setTrips((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      router.push(`/trips/${encodeURIComponent(created.id)}?mode=preview`);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setCreatingTrip(false);
    }
  }

  const firstName = profile.displayName.trim().split(/\s+/)[0] || "traveller";
  const eligibleFriends = circle.filter((contact) =>
    contact.ownerSub === session.sub && contact.contactSub && contact.contactSub !== session.sub &&
    contact.role === "traveler" && contact.relation === "friend" && contact.status === "active"
  ).filter((contact, index, contacts) => contacts.findIndex((item) => item.contactSub === contact.contactSub) === index);

  function resetWizard() {
    setNewStep(0);
    setCreatedTrip(null);
    setNewTitle("");
    setNewOrigin("");
    setNewDestination("");
    setNewDates("");
    setNewRegionCode("");
    setNewReason("");
    setNewBudget("");
    setNewCategory("Nature");
    setNewArt(0);
    setSelectedFriends([]);
    setInviteFailures([]);
    setWizardError("");
  }

  async function handleCreateCustomTrip(e: React.FormEvent) {
    e.preventDefault();
    if (!session || creatingTrip || createdTrip) return;
    setWizardError("");
    if (newStep === 0 && !newDestination.trim()) {
      setWizardError("Let’s start with a destination.");
      return;
    }
    if (newStep === 2 && newBudget.trim() && !/^[0-9]{1,8}(\.[0-9]{1,2})?$/.test(newBudget.trim())) {
      setWizardError("Enter a valid amount in rupees, or leave your budget undecided.");
      return;
    }
    if (newStep < tripSteps.length - 1) {
      setNewStep((step) => step + 1);
      return;
    }
    if (!newDestination.trim()) {
      setNewStep(0);
      return;
    }
    const budget = newBudget.trim() ? Math.round(Number(newBudget) * 100) : 0;
    if (!Number.isSafeInteger(budget) || budget < 0) {
      setNewStep(2);
      setWizardError("Enter a valid amount in rupees.");
      return;
    }
    setCreatingTrip(true);
    try {
      const created = await createCustomTrip(session, {
        title: newTitle.trim() || newDestination.trim(),
        origin: newOrigin.trim() || profile.homeCity || "To be decided",
        destination: newDestination.trim(),
        dates: newDates.trim() || "Flexible dates",
        regionCode: newRegionCode || undefined,
        reason: newReason,
        budget,
        category: newCategory,
        art: newArt,
      });
      // The trip exists even if a collaborator invite fails. Never re-create it on an invite retry.
      setTrips((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      const failed: string[] = [];
      for (const friend of eligibleFriends.filter((contact) => selectedFriends.includes(contact.connectionId))) {
        try {
          await addTripFriend(session, created.id, friend);
        } catch {
          failed.push(friend.displayName);
        }
      }
      setInviteFailures(failed);
      setCreatedTrip(created);
    } catch (err) {
      setWizardError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setCreatingTrip(false);
    }
  }

  const featuredRegions = INDIA_REGIONS.slice(0, 6);
  const spotlightThreads = SEEDED_COMMUNITY_THREADS.slice(0, 3);
  const isAdmin = isAdminSession(session);
  const isParent = profile.role === "parent";

  async function handleSwitchMode() {
    if (isAdmin || switchingMode) return;
    const nextRole: "parent" | "traveler" = isParent ? "traveler" : "parent";
    setSwitchingMode(nextRole);
    setError("");
    const startedAt = Date.now();
    try {
      const updated = await saveProfile(session, {
        displayName: profile.displayName,
        email: session.email,
        role: nextRole,
        homeCity: profile.homeCity,
        homeRegionCode: profile.homeRegionCode,
        preferredLanguage: profile.preferredLanguage,
        onboardingCompleted: true,
      });
      setProfile(updated);
      updateProfile(updated);
      const data = await loadDashboardData(session);
      setProposals(data.proposals);
      setTrips(data.trips);
      setCircle(data.circle);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      const remaining = Math.max(0, 950 - (Date.now() - startedAt));
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      setSwitchingMode(null);
    }
  }

  return (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      {switchingMode && <ModeSwitchOverlay mode={switchingMode} />}

      {/* Trip planning and family review entry points */}
      <section className="relative isolate overflow-hidden rounded-[32px] bg-[#EAF4F4] p-6 shadow-xs sm:p-7">
        <img src="/regions/himachal-pradesh.webp" alt="" className="pointer-events-none absolute inset-y-0 right-0 -z-20 h-full w-2/3 object-cover object-center" fetchPriority="high" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#EAF4F4] from-30% via-[#EAF4F4]/95 via-55% to-[#EAF4F4]/25" />
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#141923] sm:text-3xl">
              Hi, {profile.displayName || "Traveler"}
            </h1>
            <p className="mt-1 text-sm text-[#6B7280]">
              {isParent ? "Review plans from dear ones & explore India." : "Plan with friends. Share with dear ones."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isAdmin && (
              <ModeToggleSwitch
                isGuardianMode={isParent}
                disabled={Boolean(switchingMode)}
                onToggle={() => void handleSwitchMode()}
              />
            )}
            <Link
              href={isParent ? "#family-proposals" : "#my-trips"}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white transition hover:opacity-90"
            >
              {isParent ? "Review plans" : "My trips"}
            </Link>
            <Link
              href="/profile"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
            >
              <Users className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
              Circle ({circle.length})
            </Link>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-2xl bg-[#FCE0CE] px-4 py-3 text-sm font-bold text-[#B85C14]"
        >
          {error}
        </div>
      )}

      {/* Role-aware primary section */}
      {(isParent || proposals.length > 0) && (
        <section id="family-proposals" className="mt-6 scroll-mt-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#141923]">Shared with you</h2>
            <span className="rounded-full bg-[#141923] px-3 py-1 text-xs font-bold text-white">
              {proposals.length} active
            </span>
          </div>

          {loading ? (
            <div className="rounded-[28px] bg-white p-8 text-center text-sm text-[#6B7280]">
              Loading shared plans…
            </div>
          ) : proposals.length === 0 ? (
            <div className="rounded-[28px] bg-white p-7 text-center shadow-xs">
              <p className="text-sm font-bold text-[#141923]">No shared trip proposals yet</p>
              <p className="mt-1 text-xs text-[#6B7280]">
                When a dear one shares a trip plan with you, it will appear here.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {proposals.map((p) => (
                <article
                  key={`${p.tripId}-${p.latestVersion}`}
                  className="rounded-[32px] bg-[#E6F3F6] p-5 shadow-xs"
                >
                  <div className="relative mx-auto mb-4 h-44 w-44 overflow-hidden rounded-full border-4 border-white shadow-sm">
                    <img
                      src={tripArt(p.art)}
                      alt={p.destination}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="mb-3 flex items-center justify-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#141923]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                      v{p.latestVersion}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#6B7280]">
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                      {p.travelerCount} going
                    </span>
                  </div>
                  <div className="text-center">
                    <h3 className="text-xl font-extrabold text-[#141923]">{p.title}</h3>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-[#6B7280]">
                      <MapPin className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                      {p.origin} → {p.destination}
                    </p>
                    <p className="mt-1 flex items-center justify-center gap-1.5 text-xs font-semibold text-[#141923]">
                      <Calendar className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                      {p.dates} · {p.openQuestions} open checks
                    </p>
                  </div>
                  <div className="mt-5 flex justify-center">
                    <Link
                      href={`/trips/${encodeURIComponent(p.tripId)}?v=${p.latestVersion}`}
                      className="rounded-full bg-[#EE7A44] px-8 py-3 text-sm font-bold text-white shadow-xs transition hover:opacity-95"
                    >
                      Show details
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      {!isParent && (
        <section id="my-trips" className="mt-6 scroll-mt-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-[#141923]">My Trips</h2>
            <button
              type="button"
              disabled={creatingTrip}
              onClick={() => { if (showNewTrip) resetWizard(); setShowNewTrip((v) => !v); }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-95"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {showNewTrip ? "Close" : "New trip"}
            </button>
          </div>

          {showNewTrip && (
            <section className="mb-5 space-y-4 rounded-[28px] bg-white p-5 shadow-xs" aria-label="Trip setup">
              {createdTrip ? (
                <div className="space-y-4">
                  <CheckCircle2 className="h-9 w-9 text-[#27826C]" aria-hidden="true" />
                  <div>
                    <h3 className="text-xl font-extrabold text-[#141923]">A little peace of mind</h3>
                    <p className="mt-2 text-sm text-[#485565]">
                      Your trip to {createdTrip.destination} is ready! Share a plan with someone who cares about you, even if they aren’t coming along.
                    </p>
                    <p className="mt-2 text-sm text-[#485565]">
                      Choose what they’ll see and let them ask questions at their own pace. This separate copy stays private until you choose a recipient and send it.
                    </p>
                  </div>
                  {inviteFailures.length > 0 && (
                    <p role="alert" className="rounded-xl bg-[#FFF4EA] p-3 text-sm text-[#B85C14]">
                      Couldn’t add {inviteFailures.join(", ")}. You can retry in the trip chat.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/trips/${encodeURIComponent(createdTrip.id)}?mode=preview#family-proposals-title`} className="rounded-full bg-[#EE7A44] px-5 py-3 text-sm font-bold text-white">
                      Choose a dear one
                    </Link>
                    <Link href={`/trips/${encodeURIComponent(createdTrip.id)}?mode=preview`} className="rounded-full bg-[#F1F3F5] px-5 py-3 text-sm font-bold text-[#141923]">
                      Open my trip
                    </Link>
                    {inviteFailures.length > 0 && (
                      <Link href={`/trips/${encodeURIComponent(createdTrip.id)}?mode=preview#trip-room`} className="rounded-full bg-[#F1F3F5] px-5 py-3 text-sm font-bold text-[#141923]">Manage friends</Link>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateCustomTrip} className="space-y-4">
                  <ol className="grid grid-cols-4 gap-1.5" aria-label="Trip setup progress">
                    {tripSteps.map((label, index) => (
                      <li key={label}>
                        <button
                          type="button"
                          aria-current={newStep === index ? "step" : undefined}
                          disabled={index > newStep || creatingTrip}
                          onClick={() => { setNewStep(index); setWizardError(""); }}
                          className={`w-full border-b-2 pb-2 text-xs font-bold ${newStep === index ? "border-[#EE7A44] text-[#A54C21]" : index < newStep ? "border-[#EAF4F4] text-[#374151]" : "border-[#F1F3F5] text-[#6B7280]"}`}
                        >{label}</button>
                      </li>
                    ))}
                  </ol>
                  <div>
                    <h3 className="text-xl font-extrabold text-[#141923]">
                      {[
                        `Hey ${firstName}, let’s plan your next trip.`,
                        "When do we leave?",
                        "Make the trip yours.",
                        "Who’s coming along?",
                      ][newStep]}
                    </h3>
                    <p className="mt-1 text-sm text-[#6B7280]">
                      {[
                        "Let’s plan where you want to go.",
                        "Pick your dates, or leave them flexible.",
                        "Set a budget and add a little inspiration.",
                        "Select connected friends or travel on your own. Selected people will receive access to your trip.",
                      ][newStep]}
                    </p>
                  </div>
                  {newStep === 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#485565]">
                        Destination
                        <input id="trip-dest" type="text" required maxLength={80} value={newDestination}
                          onChange={(e) => setNewDestination(e.target.value)} placeholder="e.g. Madikeri, Karnataka" className={inputClass} />
                      </label>
                      <label className="block text-xs font-bold text-[#485565]">
                        Starting from
                        <input id="trip-origin" type="text" maxLength={80} value={newOrigin}
                          onChange={(e) => setNewOrigin(e.target.value)} placeholder={profile.homeCity || "e.g. Bengaluru"} className={inputClass} />
                      </label>
                      <label className="block text-xs font-bold text-[#485565]">
                        State / UT
                        <select value={newRegionCode} onChange={(e) => setNewRegionCode(e.target.value)} className={inputClass}>
                          <option value="">Not decided</option>
                          {INDIA_REGIONS.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs font-bold text-[#485565]">
                        Trip name (optional)
                        <input id="trip-title" type="text" maxLength={80} value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Coorg Coffee Trail" className={inputClass} />
                      </label>
                    </div>
                  )}
                  {newStep === 1 && (
                    <label className="block text-xs font-bold text-[#485565]">
                      Dates or duration
                      <input id="trip-dates" type="text" maxLength={80} value={newDates}
                        onChange={(e) => setNewDates(e.target.value)} placeholder="e.g. 3 nights · Jan 2027" className={inputClass} />
                    </label>
                  )}
                  {newStep === 2 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-bold text-[#485565]">
                        Budget per person (₹)
                        <input inputMode="decimal" maxLength={11} value={newBudget} onChange={(e) => setNewBudget(e.target.value)}
                          placeholder="Decide later" className={inputClass} />
                      </label>
                      <label className="block text-xs font-bold text-[#485565]">
                        Why this trip?
                        <textarea maxLength={240} value={newReason} onChange={(e) => setNewReason(e.target.value)}
                          rows={3} placeholder="A break, a dream destination, time together…" className={inputClass} />
                      </label>
                      <label className="block text-xs font-bold text-[#485565]">
                        Trip style
                        <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className={inputClass}>
                          {tripCategories.map((category) => <option key={category}>{category}</option>)}
                        </select>
                      </label>
                      <fieldset>
                        <legend className="text-xs font-bold text-[#485565]">Cover</legend>
                        <div className="mt-1 grid grid-cols-4 gap-2">
                          {["Snowy mountains", "Tropical beach", "Pink palace", "Hill railway"].map((label, index) => (
                            <button key={label} type="button" aria-pressed={newArt === index} aria-label={label} onClick={() => setNewArt(index)}
                              className={`overflow-hidden rounded-xl border-2 ${newArt === index ? "border-[#EE7A44]" : "border-transparent"}`}>
                              <img src={tripArt(index)} alt="" className="h-auto aspect-square w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </fieldset>
                    </div>
                  )}
                  {newStep === 3 && (
                    <div className="space-y-3">
                      {eligibleFriends.length === 0 ? (
                        <p className="text-sm text-[#6B7280]">No connected friends yet. You can create your trip now and invite friends from your circle later.</p>
                      ) : (
                        <fieldset className="grid gap-2 sm:grid-cols-2">
                          <legend className="sr-only">Invite connected travel friends</legend>
                          {eligibleFriends.map((friend) => (
                            <label key={friend.connectionId} className="flex items-center gap-2 rounded-xl bg-[#EAF4F4] p-3 text-sm text-[#141923]">
                              <input type="checkbox" className="h-4 w-4 accent-[#EE7A44]" disabled={creatingTrip}
                                checked={selectedFriends.includes(friend.connectionId)}
                                onChange={(e) => setSelectedFriends((old) => e.target.checked ? [...old, friend.connectionId] : old.filter((id) => id !== friend.connectionId))} />
                              {friend.displayName}
                            </label>
                          ))}
                        </fieldset>
                      )}
                      <p className="text-xs text-[#6B7280]">Your trip is private until you invite someone. You can share a separate, limited plan with a dear one after setup.</p>
                    </div>
                  )}
                  {wizardError && <p role="alert" className="text-sm font-semibold text-[#B85C14]">{wizardError}</p>}
                  <div className="flex flex-wrap justify-between gap-2">
                    {newStep > 0 ? (
                      <button type="button" disabled={creatingTrip} onClick={() => { setNewStep((step) => step - 1); setWizardError(""); }}
                        className="rounded-full bg-[#F1F3F5] px-5 py-2.5 text-sm font-bold text-[#141923] disabled:opacity-50">Back</button>
                    ) : <span />}
                    <button type="submit" disabled={creatingTrip}
                      className="rounded-full bg-[#141923] px-6 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                      {creatingTrip ? "Creating…" : newStep === tripSteps.length - 1 ? "Create trip" : "Continue"}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {loading ? (
            <div className="rounded-[28px] bg-white p-8 text-center text-sm text-[#6B7280]">
              Loading your trips…
            </div>
          ) : trips.length === 0 ? (
            <div className="rounded-[28px] bg-white p-6 text-center shadow-xs">
              <p className="text-sm font-bold text-[#141923]">Start with a popular Indian trip plan below</p>
              <p className="mt-1 text-xs text-[#6B7280]">
                Pick any predefined itinerary or create your own custom trip in seconds.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {trips.map((t) => {
                const region = t.regionCode ? getRegionByCode(t.regionCode) : undefined;
                return (
                  <article key={t.id} className="rounded-[28px] bg-[#E6F3F6] p-4 shadow-xs">
                    <div className="mx-auto mb-3 w-32">
                      {region ? (
                        <RegionVectorArt region={region} variant="circle" />
                      ) : (
                        <img
                          src={tripArt(t.art)}
                          alt={t.destination}
                          className="aspect-square w-full rounded-full border-4 border-white object-cover shadow-sm"
                        />
                      )}
                    </div>
                    <div className="text-center">
                      <h3 className="text-base font-extrabold text-[#141923]">{t.title}</h3>
                      <p className="mt-0.5 text-xs font-medium text-[#6B7280]">
                        {t.origin} → {t.destination}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-[#141923]">{t.dates}</p>
                      <Link
                        href={`/trips/${encodeURIComponent(t.id)}?mode=preview`}
                        className="mt-3 inline-block rounded-full bg-[#EE7A44] px-5 py-2 text-xs font-bold text-white"
                      >
                        Show details
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Predefined Famous Indian Trip Plans */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-[#141923]">Popular Indian Trip Plans</h2>
          <Link href="/explore" className="inline-flex items-center gap-1 text-xs font-bold text-[#EE7A44]">
            All 36 regions <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PREDEFINED_TRIP_TEMPLATES.slice(0, 3).map((tpl) => {
            const region = getRegionByCode(tpl.regionCode);
            return (
              <article
                key={tpl.templateId}
                className="flex flex-col justify-between rounded-[28px] bg-white p-4 shadow-xs"
              >
                <div>
                  <div className="flex items-center gap-3">
                    {region && (
                      <div className="w-16 shrink-0">
                        <RegionVectorArt region={region} variant="circle" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="inline-block rounded-full bg-[#FFF4EA] px-2.5 py-0.5 text-[11px] font-bold text-[#B85C14]">
                        {region?.name ?? tpl.regionCode}
                      </span>
                      <h3 className="mt-1 truncate text-base font-extrabold text-[#141923]">
                        {tpl.trip.title}
                      </h3>
                      <p className="text-xs text-[#6B7280]">{tpl.trip.dates}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#6B7280]">{tpl.tagline}</p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={creatingTrip}
                    onClick={() => handleUseTemplate(tpl.regionCode)}
                    className="rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white transition hover:opacity-95 disabled:opacity-50"
                  >
                    Use this plan
                  </button>
                  {region && (
                    <Link
                      href={`/regions/${region.slug}`}
                      className="text-xs font-bold text-[#141923] hover:text-[#EE7A44]"
                    >
                      Explore {region.name}
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Explore 36 Regions Quick Strip */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-[#141923]">Explore States & Union Territories</h2>
          <Link href="/explore" className="inline-flex items-center gap-1 text-xs font-bold text-[#EE7A44]">
            View all 36 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {featuredRegions.map((region) => (
            <Link
              key={region.code}
              href={`/regions/${region.slug}`}
              className="group rounded-[24px] bg-white p-3 text-center shadow-xs transition hover:-translate-y-0.5 hover:bg-[#FFF4EA]"
            >
              <div className="mx-auto w-20">
                <RegionVectorArt region={region} variant="circle" />
              </div>
              <p className="mt-2 truncate text-xs font-extrabold text-[#141923]">{region.name}</p>
              <p className="truncate text-[11px] text-[#6B7280]">{region.bestMonths}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Community Threads Spotlight */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-lg font-extrabold text-[#141923]">
            <MessageSquare className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
            Community Tips Across India
          </h2>
          <Link href="/explore" className="text-xs font-bold text-[#EE7A44]">
            Join regional threads
          </Link>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {spotlightThreads.map((thread) => {
            const region = getRegionByCode(thread.regionCode);
            return (
              <Link
                key={thread.id}
                href={region ? `/regions/${region.slug}` : "/explore"}
                className="rounded-[24px] bg-white p-4 shadow-xs transition hover:bg-[#EAF6F0]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#FFF4EA] px-2.5 py-0.5 text-[11px] font-bold text-[#B85C14]">
                    {thread.isCuratedStarter ? "Curated Starter" : thread.authorRole}
                  </span>
                  <span className="text-[11px] font-semibold text-[#6B7280]">
                    {region?.name ?? thread.regionCode}
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-extrabold text-[#141923]">{thread.title}</h3>
                <p className="mt-1 line-clamp-3 text-xs text-[#6B7280]">{thread.body}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* AI Place Search CTA */}
      <section className="mt-8 rounded-[28px] bg-[#141923] p-6 text-white">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F6C84C]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Smart Place & Event Discovery
            </p>
            <h2 className="mt-1 text-xl font-extrabold">
              Looking for cafes, stays, or upcoming cultural events?
            </h2>
            <p className="mt-1 text-xs text-white/75">
              Search across curated regional spots, traveler discussions, and seasonal festivals.
            </p>
          </div>
          <Link
            href="/explore#search-places"
            className="shrink-0 rounded-full bg-[#EE7A44] px-6 py-3 text-center text-xs font-bold text-white"
          >
            Open Place Search
          </Link>
        </div>
      </section>
    </AppShell>
  );
}

export default function HomePage() {
  return (
    <AuthGate>
      {({ session, profile, updateProfile, signOut }) => (
        <HomePageContent
          session={session}
          profile={profile}
          updateProfile={updateProfile}
          signOut={signOut}
        />
      )}
    </AuthGate>
  );
}
