"use client";

import { useEffect, useState } from "react";
import {
  CIRCLE_RELATIONS,
  INDIA_REGIONS,
  PREFERRED_LANGUAGES,
  USER_ROLES,
  type CircleConnection,
  type CircleRelation,
  type PreferredLanguage,
  type UserProfile,
  type UserRole,
} from "@jaaukya/shared";
import { CheckCircle2, LogOut, Plus, Trash2, UserCheck, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { OnboardingModal } from "@/components/OnboardingModal";
import {
  clearSession,
  isGuestSession,
  loadSession,
  signInDemo,
  type AuthSession,
} from "@/lib/auth";
import {
  addCircleContact,
  fetchCircle,
  fetchProfile,
  removeCircleContact,
  saveProfile,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { createDefaultProfile, loadLocalCircle, loadLocalProfile } from "@/lib/local-store";

const LANGUAGE_LABELS: Record<PreferredLanguage, string> = {
  "en-IN": "English (India)",
  "hi-IN": "हिन्दी (Hindi)",
  "bn-IN": "বাংলা (Bengali)",
  hinglish: "Hinglish",
};

export default function ProfilePage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<UserProfile>(() => createDefaultProfile());
  const [circle, setCircle] = useState<CircleConnection[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Editable profile fields
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<UserRole>("traveler");
  const [homeCity, setHomeCity] = useState("");
  const [homeRegionCode, setHomeRegionCode] = useState("IN-DL");
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>("en-IN");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [profileError, setProfileError] = useState("");

  // Add circle contact form
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactRelation, setContactRelation] = useState<CircleRelation>("friend");
  const [contactRole, setContactRole] = useState<UserRole>("traveler");
  const [savingContact, setSavingContact] = useState(false);
  const [circleError, setCircleError] = useState("");

  useEffect(() => {
    const active = loadSession() ?? signInDemo("Guest", "traveler");
    const localProf = loadLocalProfile();
    setSession(active);
    setProfile(localProf);
    setDisplayName(localProf.displayName);
    setRole(localProf.role);
    setHomeCity(localProf.homeCity);
    setHomeRegionCode(localProf.homeRegionCode ?? "IN-DL");
    setPreferredLanguage(localProf.preferredLanguage);
    setCircle(loadLocalCircle());

    if (!isGuestSession(active)) {
      Promise.all([fetchProfile(active), fetchCircle(active)])
        .then(([remoteProfile, remoteCircle]) => {
          setProfile(remoteProfile);
          setDisplayName(remoteProfile.displayName);
          setRole(remoteProfile.role);
          setHomeCity(remoteProfile.homeCity);
          setHomeRegionCode(remoteProfile.homeRegionCode ?? "IN-DL");
          setPreferredLanguage(remoteProfile.preferredLanguage);
          setCircle(remoteCircle);
        })
        .catch((err) => {
          setProfileError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
        });
    }
  }, []);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !displayName.trim()) return;
    setSavingProfile(true);
    setProfileError("");
    setProfileNotice("");
    try {
      const updated = await saveProfile(session, {
        displayName: displayName.trim(),
        email: session.email,
        role,
        homeCity: homeCity.trim(),
        homeRegionCode,
        preferredLanguage,
        onboardingCompleted: true,
      });
      setProfile(updated);
      setProfileNotice("Your profile and role preferences have been saved.");
    } catch (err) {
      setProfileError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !contactName.trim()) return;
    setSavingContact(true);
    setCircleError("");
    try {
      const created = await addCircleContact(session, {
        displayName: contactName.trim(),
        email: contactEmail.trim() || undefined,
        relation: contactRelation,
        role: contactRole,
      });
      setCircle((prev) => [created, ...prev]);
      setContactName("");
      setContactEmail("");
    } catch (err) {
      setCircleError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingContact(false);
    }
  }

  async function handleRemoveContact(connectionId: string) {
    if (!session) return;
    setCircleError("");
    try {
      await removeCircleContact(session, connectionId);
      setCircle((prev) => prev.filter((c) => c.connectionId !== connectionId));
    } catch (err) {
      setCircleError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  function handleSignOut() {
    clearSession();
    const guest = signInDemo(profile.displayName || "Guest", profile.role);
    setSession(guest);
    setCircle(loadLocalCircle());
    setProfileNotice("Switched to guest preview.");
  }

  const isGuest = isGuestSession(session);

  return (
    <AppShell
      session={session}
      profile={profile}
      onOpenOnboarding={() => setAuthModalOpen(true)}
    >
      <OnboardingModal
        open={authModalOpen}
        initialProfile={profile}
        onClose={() => setAuthModalOpen(false)}
        onComplete={async ({ session: nextSession, profile: nextProfile }) => {
          setSession(nextSession);
          setProfile(nextProfile);
          setDisplayName(nextProfile.displayName);
          setRole(nextProfile.role);
          setHomeCity(nextProfile.homeCity);
          setHomeRegionCode(nextProfile.homeRegionCode ?? "IN-DL");
          setPreferredLanguage(nextProfile.preferredLanguage);
          setAuthModalOpen(false);
          try {
            const nextCircle = isGuestSession(nextSession)
              ? loadLocalCircle()
              : await fetchCircle(nextSession);
            setCircle(nextCircle);
          } catch {
            setCircle(loadLocalCircle());
          }
        }}
      />

      <section className="rounded-[32px] bg-[#EAF4F4] p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#EE7A44]">
              Profile & Circle
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#141923] sm:text-3xl">
              {profile.displayName || "Your Profile"}
            </h1>
            <p className="mt-1 text-sm text-[#6B7280]">
              {isGuest
                ? "Guest preview · Saved on this device"
                : `Signed in as ${session?.email}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isGuest ? (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white"
              >
                <UserCheck className="h-4 w-4" aria-hidden="true" />
                Sign in or create account
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
              >
                <LogOut className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Profile & Role Switcher */}
        <section className="rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-lg font-extrabold text-[#141923]">Personal Details & Role</h2>
          <p className="mt-1 text-xs text-[#6B7280]">
            Both Travelers and Parents can explore all 36 regions, add/rate spots, share photos, and join community threads.
          </p>

          <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
            <fieldset>
              <legend className="text-xs font-bold text-[#6B7280]">Active role</legend>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {USER_ROLES.map((r) => {
                  const selected = role === r;
                  return (
                    <label
                      key={r}
                      className={`cursor-pointer rounded-2xl border-2 p-3 transition ${
                        selected
                          ? "border-[#EE7A44] bg-[#FFF4EA]"
                          : "border-[#F1F3F5] bg-[#FAF8F5]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="profile-role"
                        value={r}
                        checked={selected}
                        onChange={() => setRole(r)}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between text-sm font-extrabold capitalize">
                        {r}
                        {selected && <CheckCircle2 className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />}
                      </span>
                      <span className="mt-0.5 block text-xs text-[#6B7280]">
                        {r === "parent" ? "Review family proposals" : "Create & customize plans"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div>
              <label htmlFor="prof-name" className="block text-xs font-bold text-[#6B7280]">
                Display name
              </label>
              <input
                id="prof-name"
                type="text"
                autoComplete="name"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="prof-city" className="block text-xs font-bold text-[#6B7280]">
                  Home city
                </label>
                <input
                  id="prof-city"
                  type="text"
                  value={homeCity}
                  onChange={(e) => setHomeCity(e.target.value)}
                  placeholder="e.g. Pune"
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>

              <div>
                <label htmlFor="prof-region" className="block text-xs font-bold text-[#6B7280]">
                  Home state / UT
                </label>
                <select
                  id="prof-region"
                  value={homeRegionCode}
                  onChange={(e) => setHomeRegionCode(e.target.value)}
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none"
                >
                  {INDIA_REGIONS.map((reg) => (
                    <option key={reg.code} value={reg.code}>
                      {reg.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="prof-lang" className="block text-xs font-bold text-[#6B7280]">
                Preferred language
              </label>
              <select
                id="prof-lang"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value as PreferredLanguage)}
                className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none"
              >
                {PREFERRED_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGE_LABELS[code]}
                  </option>
                ))}
              </select>
            </div>

            {profileError && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2 text-xs font-bold text-[#B85C14]">
                {profileError}
              </p>
            )}
            {profileNotice && (
              <p role="status" className="rounded-2xl bg-[#EAF6F0] px-3.5 py-2 text-xs font-bold text-[#1D7A56]">
                {profileNotice}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-full bg-[#EE7A44] px-6 py-3 text-xs font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
            >
              {savingProfile ? "Saving…" : "Save profile"}
            </button>
          </form>
        </section>

        {/* Family & Friends Circle */}
        <section className="rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#141923]">
              <Users className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
              Family & Friends Circle
            </h2>
            <span className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#141923]">
              {circle.length} contacts
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6B7280]">
            Keep travel companions and family members in one circle for easy plan sharing.
          </p>

          <form onSubmit={handleAddContact} className="mt-4 space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
              Add to circle
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="circle-name" className="block text-[11px] font-bold text-[#6B7280]">
                  Name
                </label>
                <input
                  id="circle-name"
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="e.g. Mum or Rohan"
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="circle-email" className="block text-[11px] font-bold text-[#6B7280]">
                  Email (optional)
                </label>
                <input
                  id="circle-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="circle-relation" className="block text-[11px] font-bold text-[#6B7280]">
                  Relation
                </label>
                <select
                  id="circle-relation"
                  value={contactRelation}
                  onChange={(e) => setContactRelation(e.target.value as CircleRelation)}
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm outline-none"
                >
                  {CIRCLE_RELATIONS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="circle-role" className="block text-[11px] font-bold text-[#6B7280]">
                  Role
                </label>
                <select
                  id="circle-role"
                  value={contactRole}
                  onChange={(e) => setContactRole(e.target.value as UserRole)}
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm outline-none"
                >
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {circleError && (
              <p role="alert" className="rounded-xl bg-[#FCE0CE] px-3 py-2 text-xs font-bold text-[#B85C14]">
                {circleError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingContact}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {savingContact ? "Adding…" : "Add contact"}
            </button>
          </form>

          <div className="mt-4 space-y-2.5">
            {circle.length === 0 ? (
              <p className="rounded-2xl bg-[#FAF8F5] p-4 text-center text-xs text-[#6B7280]">
                No contacts in your circle yet. Add family or friends above.
              </p>
            ) : (
              circle.map((conn) => (
                <div
                  key={conn.connectionId}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[#FAF8F5] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-extrabold text-[#141923]">{conn.displayName}</p>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold capitalize text-[#EE7A44]">
                        {conn.relation}
                      </span>
                      <span className="rounded-full bg-[#EAF4F4] px-2.5 py-0.5 text-[10px] font-bold capitalize text-[#141923]">
                        {conn.role}
                      </span>
                    </div>
                    {conn.email && (
                      <p className="mt-0.5 truncate text-xs text-[#6B7280]">{conn.email}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveContact(conn.connectionId)}
                    aria-label={`Remove ${conn.displayName}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#6B7280] hover:bg-[#FCE0CE] hover:text-[#B85C14]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
