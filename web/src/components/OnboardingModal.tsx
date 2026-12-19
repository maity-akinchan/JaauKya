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
import { CheckCircle2, Eye, EyeOff, Plus, Users, X } from "lucide-react";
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

type AuthTab = "guest" | "signin" | "signup" | "confirm";

const LANGUAGE_LABELS: Record<PreferredLanguage, string> = {
  "en-IN": "English (India)",
  "hi-IN": "हिन्दी (Hindi)",
  "bn-IN": "বাংলা (Bengali)",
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
  const [step, setStep] = useState<"setup" | "account">("setup");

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

  // Optional initial Family & Friends circle contact
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactRelation, setContactRelation] = useState<CircleRelation>("parent");
  const [starterContacts, setStarterContacts] = useState<
    Array<{ displayName: string; email?: string; relation: CircleRelation; role: UserRole }>
  >([]);

  // Account sign-in / sign-up state
  const [authTab, setAuthTab] = useState<AuthTab>(isAuthConfigured() ? "signin" : "guest");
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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onClose={onClose}
      className="m-auto w-[min(94vw,34rem)] rounded-[32px] border border-[#EFECE6] bg-white p-0 text-[#141923] shadow-xl"
    >
      <div className="p-6 sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/trips/ic_jaaukya_logo.webp"
              alt=""
              className="h-11 w-11 rounded-2xl object-cover"
            />
            <div>
              <p className="text-xs font-semibold text-[#EE7A44]">Welcome to Jaau Kya?</p>
              <h1 id={headingId} className="text-xl font-extrabold tracking-tight text-[#141923]">
                {step === "setup" ? "Set up your travel profile" : "Save or sign in"}
              </h1>
            </div>
          </div>
          {initialProfile.onboardingCompleted && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close setup"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F1F3F5] text-[#141923] hover:bg-[#FCE0CE]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Progress pills */}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setStep("setup")}
            aria-current={step === "setup" ? "step" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
              step === "setup" ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
            }`}
          >
            1. Role & Circle
          </button>
          <button
            type="button"
            onClick={() => setStep("account")}
            aria-current={step === "account" ? "step" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
              step === "account" ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
            }`}
          >
            2. Guest or Account
          </button>
        </div>

        {step === "setup" ? (
          <div className="mt-5 space-y-4">
            <fieldset>
              <legend className="text-xs font-bold text-[#6B7280]">How will you use Jaau Kya?</legend>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      value: "traveler",
                      title: "Traveler",
                      desc: "Plan trips, explore 36 regions, share spots",
                    },
                    {
                      value: "parent",
                      title: "Parent / Family",
                      desc: "Review family plans, ask in your language, join threads",
                    },
                  ] as const
                ).map((item) => {
                  const selected = role === item.value;
                  return (
                    <label
                      key={item.value}
                      className={`cursor-pointer rounded-2xl border-2 p-3 transition ${
                        selected
                          ? "border-[#EE7A44] bg-[#FFF4EA]"
                          : "border-[#F1F3F5] bg-[#FAF8F5] hover:border-[#FCE0CE]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="onboarding-role"
                        value={item.value}
                        checked={selected}
                        onChange={() => {
                          setRole(item.value);
                          setHasEditedSetup(true);
                        }}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between text-sm font-extrabold">
                        {item.title}
                        {selected && <CheckCircle2 className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />}
                      </span>
                      <span className="mt-1 block text-xs text-[#6B7280]">{item.desc}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="onb-name" className="block text-xs font-bold text-[#6B7280]">
                  Your name
                </label>
                <input
                  id="onb-name"
                  name="displayName"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setHasEditedSetup(true);
                  }}
                  placeholder={role === "parent" ? "e.g. Mum" : "e.g. Aanya"}
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>

              <div>
                <label htmlFor="onb-city" className="block text-xs font-bold text-[#6B7280]">
                  Home city
                </label>
                <input
                  id="onb-city"
                  name="homeCity"
                  type="text"
                  value={homeCity}
                  onChange={(e) => {
                    setHomeCity(e.target.value);
                    setHasEditedSetup(true);
                  }}
                  placeholder="e.g. Bengaluru"
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="onb-region" className="block text-xs font-bold text-[#6B7280]">
                  Home state / UT
                </label>
                <select
                  id="onb-region"
                  value={homeRegionCode}
                  onChange={(e) => {
                    setHomeRegionCode(e.target.value);
                    setHasEditedSetup(true);
                  }}
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                >
                  {INDIA_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="onb-lang" className="block text-xs font-bold text-[#6B7280]">
                  Preferred language
                </label>
                <select
                  id="onb-lang"
                  value={preferredLanguage}
                  onChange={(e) => {
                    setPreferredLanguage(e.target.value as PreferredLanguage);
                    setHasEditedSetup(true);
                  }}
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                >
                  {PREFERRED_LANGUAGES.map((code) => (
                    <option key={code} value={code}>
                      {LANGUAGE_LABELS[code]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-[#EAF4F4] p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#141923]">
                <Users className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                Add someone to your Family & Friends circle (optional)
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input
                  type="text"
                  aria-label="Contact name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Name (e.g. Papa)"
                  className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <input
                  type="email"
                  aria-label="Contact email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
                <div className="flex gap-1.5">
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
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#141923] text-white"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              {starterContacts.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {starterContacts.map((c, idx) => (
                    <span
                      key={`${c.displayName}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold"
                    >
                      {c.displayName} ({c.relation})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              <button
                type="button"
                disabled={busy}
                onClick={handleContinueGuest}
                className="flex-1 rounded-full bg-[#EE7A44] px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
              >
                Continue as guest
              </button>
              <button
                type="button"
                onClick={() => setStep("account")}
                className="flex-1 rounded-full bg-[#141923] px-5 py-3 text-sm font-bold text-white transition hover:opacity-90"
              >
                Sign in or create account
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAuthTab("signin");
                  setError("");
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  authTab === "signin" ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab("signup");
                  setError("");
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  authTab === "signup" ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
                }`}
              >
                Create account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab("confirm");
                  setError("");
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  authTab === "confirm" ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
                }`}
              >
                Verify code
              </button>
            </div>

            {!isAuthConfigured() && (
              <p className="rounded-2xl bg-[#FFF4EA] p-3 text-xs font-semibold text-[#B85C14]">
                Account sign-in is unavailable right now. Continue as a guest to explore all 36 regions and plan trips locally.
              </p>
            )}

            {authTab === "signin" && (
              <form onSubmit={handleSignInSubmit} className="space-y-3">
                <div>
                  <label htmlFor="auth-signin-email" className="block text-xs font-bold text-[#6B7280]">
                    Email
                  </label>
                  <input
                    id="auth-signin-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
                <div>
                  <label htmlFor="auth-signin-password" className="block text-xs font-bold text-[#6B7280]">
                    Password
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="auth-signin-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 pr-12 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-pressed={showPassword}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 right-2 flex items-center px-2 text-[#6B7280]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy || !isAuthConfigured()}
                  className="w-full rounded-full bg-[#141923] py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-45"
                >
                  {busy ? "Signing in…" : "Sign in"}
                </button>
              </form>
            )}

            {authTab === "signup" && (
              <form onSubmit={handleSignUpSubmit} className="space-y-3">
                <div>
                  <label htmlFor="auth-signup-email" className="block text-xs font-bold text-[#6B7280]">
                    Email
                  </label>
                  <input
                    id="auth-signup-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
                <div>
                  <label htmlFor="auth-signup-password" className="block text-xs font-bold text-[#6B7280]">
                    Create password
                  </label>
                  <span id="signup-pwd-hint" className="text-[11px] text-[#6B7280]">
                    At least 8 characters with letters and numbers.
                  </span>
                  <div className="relative mt-1">
                    <input
                      id="auth-signup-password"
                      name="new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      aria-describedby="signup-pwd-hint"
                      minLength={8}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a password"
                      className="w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 pr-12 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-pressed={showPassword}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 right-2 flex items-center px-2 text-[#6B7280]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy || !isAuthConfigured()}
                  className="w-full rounded-full bg-[#141923] py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-45"
                >
                  {busy ? "Creating account…" : "Create account"}
                </button>
              </form>
            )}

            {authTab === "confirm" && (
              <form onSubmit={handleConfirmSubmit} className="space-y-3">
                {deliveryHint && (
                  <p className="text-xs text-[#6B7280]">
                    Enter the verification code sent to <strong className="text-[#141923]">{deliveryHint}</strong>.
                  </p>
                )}
                <div>
                  <label htmlFor="auth-confirm-email" className="block text-xs font-bold text-[#6B7280]">
                    Email
                  </label>
                  <input
                    id="auth-confirm-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
                <div>
                  <label htmlFor="auth-confirm-code" className="block text-xs font-bold text-[#6B7280]">
                    Verification code
                  </label>
                  <input
                    id="auth-confirm-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={confirmCode}
                    onChange={(e) => setConfirmCode(e.target.value)}
                    placeholder="6-digit code"
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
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

            <div className="flex items-center gap-3 text-xs text-[#6B7280]">
              <div className="h-px flex-1 bg-[#E5E7EB]" />
              <span>or</span>
              <div className="h-px flex-1 bg-[#E5E7EB]" />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleContinueGuest}
              className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
            >
              Continue as guest
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
