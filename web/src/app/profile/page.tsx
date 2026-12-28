"use client";
import { circleReferral } from "@/lib/share";

import { useEffect, useState } from "react";
import {
  CIRCLE_RELATIONS,
  INDIA_REGIONS,
  PREFERRED_LANGUAGES,
  SELF_ASSIGNABLE_ROLES,
  type CircleConnection,

  type PreferredLanguage,
  type SelfAssignableRole,
  type UserProfile,
} from "@jaaukya/shared";
import { Camera, Images, LogOut, Share2, ShieldCheck, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { CircleInbox } from "@/components/CircleInbox";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { DropZone } from "@/components/ui/DropZone";
import { Tooltip } from "@/components/ui/Tooltip";
import { isAdminSession, type AuthSession } from "@/lib/auth";
import {
  apiFetch,
  fetchCircle,
  fetchProfile,
  removeCircleContact,
  saveProfile,
  uploadPhoto,
  validateImageFile,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

const LANGUAGE_LABELS: Record<PreferredLanguage, string> = {
  "en-IN": "English (India)",
  "hi-IN": "हिन्दी (Hindi)",
  "bn-IN": "বাংলা (Bengali)",
  hinglish: "Hinglish",
};

function ProfilePageContent({
  session,
  profile: initialProfile,
  refreshProfile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  refreshProfile: () => Promise<void>;
  signOut: () => void;
}) {
  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [circle, setCircle] = useState<CircleConnection[]>([]);

  // Editable profile fields
  const [bio, setBio] = useState(initialProfile.bio ?? "");
  const [theme, setTheme] = useState(initialProfile.theme ?? "sunset");
  const [displayName, setDisplayName] = useState(initialProfile.displayName);
  const [role, setRole] = useState<SelfAssignableRole>(
    initialProfile.role === "parent" ? "parent" : "traveler"
  );
  const [homeCity, setHomeCity] = useState(initialProfile.homeCity);
  const [homeRegionCode, setHomeRegionCode] = useState(initialProfile.homeRegionCode ?? "");
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    initialProfile.preferredLanguage
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [profileError, setProfileError] = useState("");

  const [inviteCode, setInviteCode] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [savingContact, setSavingContact] = useState(false);
  const [group,setGroup]=useState("All");
  const visible=circle.filter(c=>group==="All" || (group==="Family" && ["guardian","sibling","parent"].includes(c.relation)) ||
    (group==="Close friends" && c.closeFriend) || (group==="Friends" && c.relation==="friend"));
  const [circleError, setCircleError] = useState("");
  const [circleNotice, setCircleNotice] = useState("");
  useEffect(() => {
    const code = new URLSearchParams(window.location.hash.slice(1)).get("invite");
    if (code) { document.querySelector<HTMLInputElement>('[aria-label="Invitation link or code"]')?.focus(); setInviteCode(code); window.history.replaceState(null, "", window.location.pathname + window.location.search); }
  }, []);

  useEffect(() => {
    Promise.all([fetchProfile(session), fetchCircle(session)])
      .then(([remoteProfile, remoteCircle]) => {
        setProfile(remoteProfile);
        setDisplayName(remoteProfile.displayName);
        setBio(remoteProfile.bio ?? "");
        setTheme(remoteProfile.theme ?? "sunset");
        setRole(remoteProfile.role === "parent" ? "parent" : "traveler");
        setHomeCity(remoteProfile.homeCity);
        setHomeRegionCode(remoteProfile.homeRegionCode ?? "");
        setPreferredLanguage(remoteProfile.preferredLanguage);
        setCircle(remoteCircle);
      })
      .catch((err) => {
        setProfileError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      });
  }, [session]);

  useEffect(() => {
    if (savingContact) return;
    let active = true;
    const refresh = async () => {
      try {
        const latest = await fetchCircle(session);
        if (!active) return;
        if (latest.some(c => !circle.some(old => old.connectionId === c.connectionId)))
          setCircleNotice("New connection in your Circle");
        setCircle(latest);
      } catch { /* Keep the existing list when offline. */ }
    };
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [session, circle, savingContact]);

  async function handleAvatarChange(file: File | null) {
    if (!file || uploadingAvatar) return;
    const invalid = validateImageFile(file);
    if (invalid) { setProfileError(invalid); return; }
    setUploadingAvatar(true);
    setProfileError("");
    setProfileNotice("");
    try {
      const { mediaId, previewUrl } = await uploadPhoto(session, file, "profile", session.sub);
      const updated = await saveProfile(session, {
        displayName: displayName.trim() || profile.displayName || "Traveler",
        email: session.email,
        role,
        homeCity: homeCity.trim(),
        homeRegionCode: homeRegionCode || undefined,
        bio: bio.trim(),
        theme,
        preferredLanguage,
        onboardingCompleted: true,
        avatarMediaId: mediaId,
        avatarUrl: previewUrl,
      });
      setProfile(updated);
      await refreshProfile();
      setProfileNotice("Profile photo updated.");
    } catch (err) {
      setProfileError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSavingProfile(true);
    setProfileError("");
    setProfileNotice("");
    try {
      const updated = await saveProfile(session, {
        displayName: displayName.trim(),
        email: session.email,
        role,
        homeCity: homeCity.trim(),
        homeRegionCode: homeRegionCode || undefined,
        bio: bio.trim(),
        theme,
        preferredLanguage,
        onboardingCompleted: true,
      });
      setProfile(updated);
      await refreshProfile();
      setProfileNotice("Your profile preferences have been saved.");
    } catch (err) {
      setProfileError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingProfile(false);
    }
  }

  async function shareInvite() {
    setSavingContact(true); setCircleError(""); setCircleNotice("");
    try {
      const url = await circleReferral(session);
      setShareLink(url);
      if (navigator.share) {
        try { await navigator.share({ title: "Join my circle on Jaau Kya?", text: "Join my travel circle on Jaau Kya?", url }); } catch { /* link remains visible */ }
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url); setCircleNotice("Invite link copied.");
      }
    } catch (err) { setCircleError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed)); }
    finally { setSavingContact(false); }
  }

  async function redeemInvite(e: React.FormEvent) {
    e.preventDefault(); setSavingContact(true); setCircleError(""); setCircleNotice("");
    try {
      const code = inviteCode.trim().split("#invite=").pop()?.split("&")[0] ?? "";
      await apiFetch(session, "/v1/circle/invites/redeem", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
      });
      setCircle(await fetchCircle(session)); setInviteCode(""); setCircleNotice("You are now connected.");
    } catch (err) { setCircleError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed)); }
    finally { setSavingContact(false); }
  }

  async function updateLabel(connectionId: string, label: string) {
    setSavingContact(true);
    setCircleError("");
    setCircleNotice("");
    try {
      const closeFriend = label === "close";
      const response = await apiFetch(session, "/v1/circle/" + encodeURIComponent(connectionId), {
        method: "POST", body: JSON.stringify({ relation: closeFriend ? "friend" : label, closeFriend }),
      });
      const { connection } = await response.json();
      setCircle(prev => prev.map(c => c.connectionId === connectionId ? connection : c));
    } catch (err) {
      setCircleError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally { setSavingContact(false); }
  }

  const [circleVersion,setCircleVersion]=useState(0);
  async function block(peer:string) {
    if(!window.confirm("Remove each other from Circle and block DMs? Shared groups and trips remain."))return;
    try {
      await apiFetch(session,"/v1/circle/activity",{method:"POST", body:JSON.stringify({action:"block",peer})});
      setCircle(prev=>prev.filter(c=>c.contactSub!==peer));
      setCircleVersion(v=>v+1);
    }catch(err){setCircleError(toConsumerErrorMessage(err,CONSUMER_MESSAGES.saveFailed))}
  }
  async function handleRemoveContact(connectionId: string) {
    if (!window.confirm("Remove each other from Circle? Existing trip and family access must be managed separately.")) return;
    setCircleError("");
    try {
      await removeCircleContact(session, connectionId);
      setCircle((prev) => prev.filter((c) => c.connectionId !== connectionId));
    } catch (err) {
      setCircleError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  const isAdmin = isAdminSession(session);

  return (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      <section className="rounded-[32px] bg-[#EAF4F4] p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <Tooltip label="Click or drop a photo to update your avatar" side="bottom">
              <DropZone
                onFiles={(files) => void handleAvatarChange(files[0] ?? null)}
                title="Drop photo"
                disabled={uploadingAvatar}
                className="h-16 w-16 shrink-0 rounded-full"
              >
                <label className="relative block h-16 w-16 cursor-pointer overflow-hidden rounded-full bg-[#FCE0CE] shadow-xs ring-2 ring-white transition hover:scale-105">
                  {profile.avatarUrl?.startsWith("https://") ? (
                    <img src={profile.avatarUrl} alt={profile.displayName} className="h-full w-full object-cover" />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-2xl font-extrabold text-[#141923]">
                      {(profile.displayName || "J").charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="absolute bottom-0 right-0 grid h-6 w-6 place-items-center rounded-full bg-[#EE7A44] text-white shadow-xs">
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingAvatar}
                    className="sr-only"
                    onChange={(e) => { void handleAvatarChange(e.target.files?.[0] ?? null); e.target.value = ""; }}
                  />
                </label>
              </DropZone>
            </Tooltip>
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#EE7A44]">
                <Link href="/messages" className="underline underline-offset-4">Connect · {circle.length} in Circle</Link>
              </p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#141923] sm:text-3xl">
                {profile.displayName || "Your Profile"}
              </h1>
              {profile.bio && <p className="mt-2 max-w-prose whitespace-pre-line text-sm [overflow-wrap:anywhere]">{profile.bio}</p>}
              <p className="mt-1 text-sm text-[#6B7280]">{uploadingAvatar ? "Uploading photo…" : `Signed in as ${session.email}`}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/community?photos=mine" className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]">
              <Images className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" /> My photos
            </Link>
            {isAdmin && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white"
              >
                <ShieldCheck className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                Admin Portal
              </Link>
            )}
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
            >
              <LogOut className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Profile details (mode switching lives on the Home screen) */}
        <section className="rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-lg font-extrabold text-[#141923]">Personal Details</h2>
          <p className="mt-1 text-xs text-[#6B7280]">
            Switch between Traveller and Guardian on Home.
          </p>

          <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">

            <div>
              <label htmlFor="prof-name" className="block text-xs font-bold text-[#6B7280]">
                Display name
              </label>
              <input
                id="prof-name"
                type="text"
                maxLength={80}
                autoComplete="name"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <label className="block text-xs font-bold text-[#6B7280]">
              Travel bio
              <span className="float-right">{bio.length}/160</span>
              <textarea rows={2} maxLength={160} value={bio} onChange={event => setBio(event.target.value)}
                placeholder="Weekend hikes and old bookstores"
                className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-2.5 text-base font-normal text-[#141923]" />
            </label>
            <fieldset>
              <legend className="text-xs font-bold text-[#6B7280]">Colour theme</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {([["sunset", "#EE7A44"], ["forest", "#14634D"], ["ocean", "#225C95"]] as const).map(([value, color]) => (
                  <label key={value} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-gray-200 px-3 text-sm capitalize has-checked:border-current has-checked:font-bold">
                    <input type="radio" name="theme" value={value} checked={theme === value}
                      onChange={() => setTheme(value)} style={{ accentColor: color }} />
                    <span className="size-3 rounded-full" style={{ backgroundColor: color }} />{value}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="prof-city" className="block text-xs font-bold text-[#6B7280]">
                  Home city
                </label>
                <input
                  id="prof-city"
                  autoComplete="address-level2"
                  maxLength={80}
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
                  <option value="">Choose a region</option>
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

        {/* My Circle */}
        <section id="circle" className="scroll-mt-24 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#141923]">
              <Users className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
              My Circle
            </h2>
            <span className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#141923]">
              {circle.length} contacts
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6B7280]">
            Friends see Friends posts. Close friends are preselected for new posts. Share family reviews separately from each trip.
          </p>

          <div className="mt-4 space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
            <CircleInbox key={circleVersion} session={session} onConnected={setCircle}/>
            <button type="button" disabled={savingContact} onClick={() => void shareInvite()}
              className="inline-flex items-center gap-2 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">
              <Share2 size={15} /> Share an invitation
            </button>
            <p className="text-xs text-[#6B7280]">Each invitation can be accepted once within seven days. It connects your circles without sharing any trip.</p>
            {shareLink && <input aria-label="Invitation link" readOnly value={shareLink} onFocus={e => e.target.select()} className="w-full rounded-xl bg-white p-2 text-xs" />}
            <form onSubmit={redeemInvite} className="flex flex-wrap gap-2">
              <input aria-label="Invitation link or code" value={inviteCode} onChange={e => setInviteCode(e.target.value)} placeholder="Paste invite link or code" className="min-w-0 flex-1 rounded-xl bg-white px-3 py-2 text-sm" />
              <button type="submit" disabled={savingContact || !inviteCode.trim()} className="rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Accept invite</button>
            </form>
            {circleError && <p role="alert" className="text-xs font-bold text-[#B85C14]">{circleError}</p>}
            {circleNotice && <p role="status" className="text-xs font-bold text-[#1D7A56]">{circleNotice}</p>}
          </div>

          <div className="mt-4 space-y-2.5">
            <div className="flex flex-wrap gap-2">
              {["All","Friends","Close friends","Family"].map(label=><button key={label} aria-pressed={group===label}
                className="rounded-full bg-[#FAF8F5] px-3 py-2 text-sm aria-pressed:bg-[#123f42] aria-pressed:text-white"
                onClick={()=>setGroup(label)}>{label}</button>)}
            </div>
            {visible.length === 0 ? (
              <p className="rounded-2xl bg-[#FAF8F5] p-4 text-center text-xs text-[#6B7280]">
                No contacts in this group yet.
              </p>
            ) : (
              visible.map((conn) => (
                <div
                  key={conn.connectionId}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[#FAF8F5] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-extrabold text-[#141923]">{conn.displayName}</p>
                      <select aria-label={`Relationship with ${conn.displayName}`} disabled={savingContact}
                        className="rounded-full bg-white px-3 py-2 text-xs font-bold capitalize"
                        value={conn.closeFriend ? "close" : conn.relation}
                        onChange={e => void updateLabel(conn.connectionId, e.target.value)}>
                        {CIRCLE_RELATIONS.map(label => <option key={label} value={label}>{label}</option>)}
                        <option value="close">★ Close friend</option>
                      </select>
                      <span className="rounded-full bg-[#EAF4F4] px-2.5 py-0.5 text-[10px] font-bold capitalize text-[#141923]">
                        {conn.status === "active" ? conn.role : "Unlinked"}
                      </span>
                    </div>
                    {conn.contactSub && <button className="text-xs font-bold text-red-700" onClick={()=>void block(conn.contactSub!)}>Block</button>}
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

export default function ProfilePage() {
  return (
    <AuthGate>
      {({ session, profile, refreshProfile, signOut }) => (
        <ProfilePageContent
          session={session}
          profile={profile}
          refreshProfile={refreshProfile}
          signOut={signOut}
        />
      )}
    </AuthGate>
  );
}
