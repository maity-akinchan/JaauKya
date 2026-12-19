"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CIRCLE_RELATIONS,
  INDIA_REGIONS,
  PREFERRED_LANGUAGES,
  type CircleRelation,
  type PreferredLanguage,
  type UserProfile,
  type UserRole,
} from "@jaaukya/shared";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Plus, Users, X } from "lucide-react";
import {
  confirmSignUpCognito,
  isAuthConfigured,
  resendConfirmationCode,
  signInCognito,
  signInDemo,
  signUpCognito,
  type AuthSession,
} from "@/lib/auth";
import { addCircleContact, fetchRemoteProfileStatus, saveProfile } from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

interface OnboardingModalProps {
  open: boolean;
  initialProfile: UserProfile;
  onClose: () => void;
  onComplete: (result: { session: AuthSession; profile: UserProfile }) => void;
}

type WizardStep = "welcome" | "role" | "about" | "circle" | "account";
type AuthTab = "signin" | "signup" | "confirm";

const STEP_ORDER: WizardStep[] = ["welcome", "role", "about", "circle"];

const LANGUAGE_LABELS: Record<PreferredLanguage, string> = {
  "en-IN": "English",
  "hi-IN": "हिन्दी",
  "bn-IN": "বাংলা",
  hinglish: "Hinglish",
};

export function OnboardingModal({
  open,
  initialProfile,
  onClose,
  onComplete,
}: OnboardingModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const headingId = useId();
  const [step, setStep] = useState<WizardStep>("welcome");

  const [role, setRole] = useState<UserRole>(initialProfile.role ?? "traveler");
  const [displayName, setDisplayName] = useState(
    initialProfile.displayName === "Traveler" ? "" : initialProfile.displayName
  );
  const [homeCity, setHomeCity] = useState(initialProfile.homeCity ?? "");
  const [homeRegionCode, setHomeRegionCode] = useState(initialProfile.homeRegionCode ?? "IN-DL");
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    initialProfile.preferredLanguage ?? "en-IN"
  );
  const [hasEditedSetup, setHasEditedSetup] = useState(false);

  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactRelation, setContactRelation] = useState<CircleRelation>("parent");
  const [starterContacts, setStarterContacts] = useState<
    Array<{ displayName: string; email?: string; relation: CircleRelation; role: UserRole }>
  >([]);

  const [authTab, setAuthTab] = useState<AuthTab>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [confirmCode, setConfirmCode] = useState("");
  const [deliveryHint, setDeliveryHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setRole(initialProfile.role ?? "traveler");
    setDisplayName(initialProfile.displayName === "Traveler" ? "" : initialProfile.displayName);
    setHomeCity(initialProfile.homeCity ?? "");
    setHomeRegionCode(initialProfile.homeRegionCode ?? "IN-DL");
    setPreferredLanguage(initialProfile.preferredLanguage ?? "en-IN");
    setHasEditedSetup(false);
    setStep(initialProfile.onboardingCompleted ? "account" : "welcome");
  }, [initialProfile, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError("");
      setNotice("");
      setStarterContacts([]);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleAddStarterContact() {
    if (!contactName.trim()) return;
    setStarterContacts((prev) => [
      ...prev,
      {
        displayName: contactName.trim(),
        email: contactEmail.trim() || undefined,
        relation: contactRelation,
        role: contactRelation === "parent" || contactRelation === "guardian" ? "parent" : "traveler",
      },
    ]);
    setContactName("");
    setContactEmail("");
  }

  async function finalizeProfileAndContacts(session: AuthSession, checkExistingCloud = false) {
    let savedProfile: UserProfile | null = null;
    if (checkExistingCloud) {
      try {
        const remote = await fetchRemoteProfileStatus(session);
        if (remote.exists && remote.profile.onboardingCompleted && !hasEditedSetup) {
          savedProfile = remote.profile;
        }
      } catch {
        // Fall through to saveProfile if profile fetch failed
      }
    }

    if (!savedProfile) {
      const finalName = displayName.trim() || session.name || (role === "parent" ? "Mum" : "Traveler");
      savedProfile = await saveProfile(session, {
        displayName: finalName,
        email: session.email,
        role,
        homeCity: homeCity.trim(),
        homeRegionCode,
        preferredLanguage,
        onboardingCompleted: true,
      });
    }

    for (const c of starterContacts) {
      try {
        await addCircleContact(session, c);
      } catch {
        // Non-blocking starter contact save
      }
    }

    onComplete({
      session: { ...session, name: savedProfile.displayName, role: savedProfile.role },
      profile: savedProfile,
    });
  }

  async function handleContinueGuest() {
    setBusy(true);
    setError("");
    try {
      const name = displayName.trim() || (role === "parent" ? "Mum" : "Traveler");
      const guestSession = signInDemo(name, role);
      await finalizeProfileAndContacts(guestSession, false);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignInSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const session = await signInCognito(email, password);
      await finalizeProfileAndContacts(session, true);
    } catch (err) {
      const msg = toConsumerErrorMessage(err, CONSUMER_MESSAGES.signInFailed);
      setError(msg);
      if (msg.toLowerCase().includes("verify your email")) {
        setAuthTab("confirm");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSignUpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const res = await signUpCognito({
        email,
        password,
        name: displayName.trim() || email.split("@")[0] || "Traveler",
      });
      if (res.userConfirmed) {
        const session = await signInCognito(email, password);
        await finalizeProfileAndContacts(session, true);
      } else {
        setDeliveryHint(res.deliveryHint ?? email);
        setNotice("We sent a 6-digit verification code to your email.");
        setAuthTab("confirm");
      }
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.signUpFailed));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await confirmSignUpCognito(email, confirmCode);
      const session = await signInCognito(email, password);
      await finalizeProfileAndContacts(session, true);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.confirmFailed));
    } finally {
      setBusy(false);
    }
  }

  async function handleResendCode() {
    setError("");
    setNotice("");
    try {
      await resendConfirmationCode(email);
      setNotice("A fresh verification code has been sent to your email.");
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.confirmFailed));
    }
  }

  const currentIdx = STEP_ORDER.indexOf(step);

  function goBack() {
    if (step === "account") {
      setStep(initialProfile.onboardingCompleted ? "account" : "circle");
      return;
    }
    if (currentIdx > 0) setStep(STEP_ORDER[currentIdx - 1]);
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onClose={onClose}
      className="m-auto w-[min(92vw,28rem)] rounded-[32px] border border-[#EFECE6] bg-white p-0 text-[#141923] shadow-xl"
    >
      <div className="p-6 sm:p-7">
        {/* Clean top bar: Back + Progress Dots + Skip/Close */}
        <div className="flex items-center justify-between gap-3">
          {step !== "welcome" && !(step === "account" && initialProfile.onboardingCompleted) ? (
            <button
              type="button"
              onClick={goBack}
              aria-label="Previous step"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F1F3F5] text-[#141923] hover:bg-[#FCE0CE]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <span className="h-9 w-9" />
          )}

          {step !== "account" ? (
            <div className="flex items-center gap-1.5" aria-label="Setup progress">
              {STEP_ORDER.map((s, idx) => (
                <span
                  key={s}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === currentIdx
                      ? "w-6 bg-[#EE7A44]"
                      : idx < currentIdx
                        ? "w-2 bg-[#141923]"
                        : "w-2 bg-[#E5E7EB]"
                  }`}
                />
              ))}
            </div>
          ) : (
            <span className="text-xs font-bold text-[#6B7280]">Account</span>
          )}

          {initialProfile.onboardingCompleted ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close setup"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F1F3F5] text-[#141923] hover:bg-[#FCE0CE]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleContinueGuest}
              className="px-2 py-1 text-xs font-bold text-[#6B7280] hover:text-[#141923]"
            >
              Skip
            </button>
          )}
        </div>

        {/* Step 1: Welcome */}
        {step === "welcome" && (
          <div className="mt-6 text-center">
            <div className="relative mx-auto inline-flex items-center justify-center rounded-[28px] bg-[#E6F3F6] p-6">
              <img
                src="/trips/trip0.webp"
                alt="Indian winter travel"
                className="h-36 w-36 rounded-full border-4 border-white object-cover shadow-xs"
              />
              <img
                src="/trips/ic_jaaukya_logo.webp"
                alt="Jaau Kya?"
                className="absolute right-4 bottom-4 h-11 w-11 rounded-2xl border-2 border-white object-cover shadow-xs"
              />
            </div>
            <h1 id={headingId} className="mt-5 text-2xl font-extrabold tracking-tight text-[#141923]">
              Welcome to Jaau Kya?
            </h1>
            <p className="mt-1.5 text-sm text-[#6B7280]">
              Plan with friends. Share with family.
            </p>
            <div className="mt-4 flex justify-center gap-2 text-xs font-bold">
              <span className="rounded-full bg-[#E6F3F6] px-3 py-1 text-[#141923]">36 Regions</span>
              <span className="rounded-full bg-[#EAF6F0] px-3 py-1 text-[#1D7A56]">Trip Plans</span>
              <span className="rounded-full bg-[#FFF4EA] px-3 py-1 text-[#B85C14]">Family Deck</span>
            </div>
            <button
              type="button"
              onClick={() => setStep("role")}
              className="mt-6 w-full rounded-full bg-[#EE7A44] py-3.5 text-sm font-bold text-white shadow-xs transition hover:opacity-95"
            >
              Get started
            </button>
            <button
              type="button"
              onClick={() => setStep("account")}
              className="mt-3 text-xs font-bold text-[#141923] hover:text-[#EE7A44]"
            >
              Already have an account? Sign in
            </button>
          </div>
        )}

        {/* Step 2: Role */}
        {step === "role" && (
          <div className="mt-6 space-y-5">
            <div>
              <h1 id={headingId} className="text-xl font-extrabold tracking-tight text-[#141923]">
                How are you joining?
              </h1>
              <p className="mt-1 text-xs text-[#6B7280]">Switch anytime in Profile.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  { value: "traveler", title: "Traveler", desc: "Plan trips & spots" },
                  { value: "parent", title: "Parent", desc: "Review & explore" },
                ] as const
              ).map((item) => {
                const selected = role === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      setRole(item.value);
                      setHasEditedSetup(true);
                    }}
                    className={`rounded-2xl border-2 p-4 text-left transition ${
                      selected
                        ? "border-[#EE7A44] bg-[#FFF4EA]"
                        : "border-[#F1F3F5] bg-[#FAF8F5] hover:border-[#FCE0CE]"
                    }`}
                  >
                    <span className="flex items-center justify-between text-sm font-extrabold">
                      {item.title}
                      {selected && <CheckCircle2 className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />}
                    </span>
                    <span className="mt-1 block text-xs text-[#6B7280]">{item.desc}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setStep("about")}
              className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-bold text-white shadow-xs hover:opacity-95"
            >
              Continue
            </button>
          </div>
        )}

        {/* Step 3: About you */}
        {step === "about" && (
          <div className="mt-6 space-y-4">
            <div>
              <h1 id={headingId} className="text-xl font-extrabold tracking-tight text-[#141923]">
                A little about you
              </h1>
              <p className="mt-1 text-xs text-[#6B7280]">Used for your trip cards and home city.</p>
            </div>
            <div className="space-y-3">
              <input
                type="text"
                aria-label="Your name"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setHasEditedSetup(true);
                }}
                placeholder={role === "parent" ? "Your name (e.g. Mum)" : "Your name (e.g. Aanya)"}
                className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
              <input
                type="text"
                aria-label="Home city"
                value={homeCity}
                onChange={(e) => {
                  setHomeCity(e.target.value);
                  setHasEditedSetup(true);
                }}
                placeholder="Home city (e.g. Delhi)"
                className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
              <select
                aria-label="Home state or union territory"
                value={homeRegionCode}
                onChange={(e) => {
                  setHomeRegionCode(e.target.value);
                  setHasEditedSetup(true);
                }}
                className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
              >
                {INDIA_REGIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.name}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {PREFERRED_LANGUAGES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setPreferredLanguage(code);
                      setHasEditedSetup(true);
                    }}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                      preferredLanguage === code
                        ? "bg-[#141923] text-white"
                        : "bg-[#F1F3F5] text-[#6B7280]"
                    }`}
                  >
                    {LANGUAGE_LABELS[code]}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStep("circle")}
              className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-bold text-white shadow-xs hover:opacity-95"
            >
              Continue
            </button>
          </div>
        )}

        {/* Step 4: Circle (Optional) */}
        {step === "circle" && (
          <div className="mt-6 space-y-4">
            <div>
              <h1 id={headingId} className="text-xl font-extrabold tracking-tight text-[#141923]">
                Your circle
              </h1>
              <p className="mt-1 text-xs text-[#6B7280]">
                Optional — add family or friends now, or later.
              </p>
            </div>
            <div className="rounded-2xl bg-[#FFF4EA] p-3.5 space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="Contact name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Name (e.g. Papa, Riya)"
                  className="flex-1 rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <select
                  aria-label="Contact relation"
                  value={contactRelation}
                  onChange={(e) => setContactRelation(e.target.value as CircleRelation)}
                  className="rounded-xl bg-white px-2.5 py-2 text-xs font-semibold outline-none"
                >
                  {CIRCLE_RELATIONS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddStarterContact}
                  aria-label="Add contact"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EE7A44] text-white"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {starterContacts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {starterContacts.map((c, idx) => (
                    <span
                      key={`${c.displayName}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold"
                    >
                      <Users className="h-3 w-3 text-[#EE7A44]" aria-hidden="true" />
                      {c.displayName} · {c.relation}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2.5 text-xs font-bold text-[#B85C14]">
                {error}
              </p>
            )}

            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleContinueGuest}
                className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-bold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
              >
                Start exploring
              </button>
              <button
                type="button"
                onClick={() => setStep("account")}
                className="w-full rounded-full bg-[#FCE0CE] py-3 text-sm font-bold text-[#141923] hover:opacity-90"
              >
                Sign in or create account
              </button>
            </div>
          </div>
        )}

        {/* Account Sign-in / Sign-up / Confirm */}
        {step === "account" && (
          <div className="mt-5 space-y-4">
            <h1 id={headingId} className="text-xl font-extrabold tracking-tight text-[#141923]">
              Sign in or create account
            </h1>
            <div className="flex flex-wrap gap-2">
              {(["signin", "signup", "confirm"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setAuthTab(tab);
                    setError("");
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                    authTab === tab ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
                  }`}
                >
                  {tab === "signin" ? "Sign in" : tab === "signup" ? "Create account" : "Verify code"}
                </button>
              ))}
            </div>

            {!isAuthConfigured() && (
              <p className="rounded-2xl bg-[#FFF4EA] p-3 text-xs font-semibold text-[#B85C14]">
                Account sign-in is unavailable right now. Continue as a guest to explore locally.
              </p>
            )}

            {authTab === "signin" && (
              <form onSubmit={handleSignInSubmit} className="space-y-3">
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 pr-12 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-2 flex items-center px-2 text-[#6B7280]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={busy || !isAuthConfigured()}
                  className="w-full rounded-full bg-[#141923] py-3 text-sm font-bold text-white disabled:opacity-45"
                >
                  {busy ? "Signing in…" : "Sign in"}
                </button>
              </form>
            )}

            {authTab === "signup" && (
              <form onSubmit={handleSignUpSubmit} className="space-y-3">
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create password (8+ chars)"
                    className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 pr-12 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-2 flex items-center px-2 text-[#6B7280]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={busy || !isAuthConfigured()}
                  className="w-full rounded-full bg-[#141923] py-3 text-sm font-bold text-white disabled:opacity-45"
                >
                  {busy ? "Creating account…" : "Create account"}
                </button>
              </form>
            )}

            {authTab === "confirm" && (
              <form onSubmit={handleConfirmSubmit} className="space-y-3">
                {deliveryHint && (
                  <p className="text-xs text-[#6B7280]">
                    Code sent to <strong className="text-[#141923]">{deliveryHint}</strong>.
                  </p>
                )}
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={confirmCode}
                  onChange={(e) => setConfirmCode(e.target.value)}
                  placeholder="6-digit verification code"
                  className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy || !isAuthConfigured()}
                    className="flex-1 rounded-full bg-[#141923] py-3 text-sm font-bold text-white disabled:opacity-45"
                  >
                    {busy ? "Verifying…" : "Verify & sign in"}
                  </button>
                  <button
                    type="button"
                    onClick={handleResendCode}
                    disabled={busy || !email.trim() || !isAuthConfigured()}
                    className="rounded-full bg-[#F1F3F5] px-4 py-3 text-xs font-bold text-[#141923] disabled:opacity-45"
                  >
                    Resend
                  </button>
                </div>
              </form>
            )}

            {error && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2.5 text-xs font-bold text-[#B85C14]">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="rounded-2xl bg-[#EAF6F0] px-3.5 py-2.5 text-xs font-bold text-[#1D7A56]">
                {notice}
              </p>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleContinueGuest}
              className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-bold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              Continue as guest
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
