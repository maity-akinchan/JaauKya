"use client";

import Link from "next/link";
import { MobileVerification } from "./MobileVerification";
import { useCallback, useEffect, useState } from "react";
import {
  INDIA_REGIONS,
  PREFERRED_LANGUAGES,
  type PreferredLanguage,
  type SelfAssignableRole,
  type UserProfile,
} from "@jaaukya/shared";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  WifiOff,
} from "lucide-react";
import {
  clearSession,
  confirmSignUpCognito,
  isAdminSession,
  isBackendConfigured,
  loadSession,
  resendConfirmationCode,
  signInAdminCognito,
  signInCognito,
  signUpCognito,
  type AuthSession,
} from "@/lib/auth";
import { fetchRemoteProfileStatus, saveProfile } from "@/lib/api";
import { ApiClientError, CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

export interface AuthenticatedContext {
  session: AuthSession;
  profile: UserProfile;
  refreshProfile: () => Promise<void>;
  updateProfile: (next: UserProfile) => void;
  signOut: () => void;
}

interface AuthGateProps {
  requireAdmin?: boolean;
  children: (ctx: AuthenticatedContext) => React.ReactNode;
}

type AuthTab = "signin" | "signup" | "confirm";

const LANGUAGE_LABELS: Record<PreferredLanguage, string> = {
  "en-IN": "English",
  "hi-IN": "हिन्दी",
  "bn-IN": "বাংলা",
  hinglish: "Hinglish",
};

/**
 * Enforces strict zero-bypass security across every route:
 * 1. Backend unavailable / unconfigured -> Fail closed (Service Unavailable).
 * 2. No valid authenticated session -> Full-screen Sign In / Sign Up / Verify Email (no guest mode).
 * 3. Account suspended -> Full-screen Suspended block.
 * 4. Admin route without verified admin role -> Strict 403 Access Restricted block.
 * 5. Incomplete onboarding -> Mandatory post-login profile setup persisted directly to backend.
 */
export function AuthGate({ requireAdmin = false, children }: AuthGateProps) {
  const [hydrated, setHydrated] = useState(false);
  const [backendReady, setBackendReady] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [backendError, setBackendError] = useState("");
  const [suspendedError, setSuspendedError] = useState("");

  // Auth form state
  const [authTab, setAuthTab] = useState<AuthTab>("signin");
  const [email, setEmail] = useState("");
  useEffect(() => {
    if (!requireAdmin) {
      try { setEmail(localStorage.getItem("jaaukya.lastEmail") || ""); } catch {}
    }
  }, [requireAdmin]);
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  const [adminTotpCode, setAdminTotpCode] = useState("");
  const [adminMfaRequired, setAdminMfaRequired] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");

  // Post-login onboarding state (only self-assignable roles: traveler | parent)
  const [setupName, setSetupName] = useState("");
  const [setupRole, setSetupRole] = useState<SelfAssignableRole>("traveler");
  const [setupCity, setSetupCity] = useState("");
  const [setupRegion, setSetupRegion] = useState("IN-DL");
  const [setupLanguage, setSetupLanguage] = useState<PreferredLanguage>("en-IN");
  const [savingSetup, setSavingSetup] = useState(false);
  const [setupError, setSetupError] = useState("");

  const handleSignOut = useCallback(() => {
    clearSession();
    setSession(null);
    setProfile(null);
    setBackendError("");
    setSuspendedError("");
    setAuthError("");
    setAuthNotice("");
  }, []);

  const verifyBackendAndProfile = useCallback(
    async (active: AuthSession) => {
      setLoadingProfile(true);
      setBackendError("");
      setSuspendedError("");
      if (requireAdmin && isAdminSession(active)) {
        setProfile({
          userSub: active.sub,
          displayName: active.name || "Administrator",
          email: active.email,
          role: "admin",
          accountStatus: "active",
          homeCity: "",
          preferredLanguage: "en-IN",
          onboardingCompleted: true,
          updatedAt: new Date().toISOString(),
        });
        setLoadingProfile(false);
        return;
      }
      try {
        const { profile: remoteProfile } = await fetchRemoteProfileStatus(active);
        setProfile(remoteProfile);
        setSetupName(remoteProfile.displayName || active.name || "");
        setSetupRole(remoteProfile.role === "parent" ? "parent" : "traveler");
        setSetupCity(remoteProfile.homeCity || "");
        setSetupRegion(remoteProfile.homeRegionCode || "IN-DL");
        setSetupLanguage(remoteProfile.preferredLanguage || "en-IN");
      } catch (err) {
        if (err instanceof ApiClientError && err.statusCode === 401) {
          handleSignOut();
          setAuthError(CONSUMER_MESSAGES.signInRequired);
          return;
        }
        if (err instanceof ApiClientError && err.code === "ACCOUNT_SUSPENDED") {
          setSuspendedError(err.consumerMessage);
          return;
        }
        setBackendError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.serviceUnavailable));
      } finally {
        setLoadingProfile(false);
      }
    },
    [handleSignOut, requireAdmin]
  );

  useEffect(() => {
    const configured = isBackendConfigured();
    setBackendReady(configured);
    if (configured) {
      const existing = loadSession();
      if (existing) {
        setSession(existing);
        void verifyBackendAndProfile(existing);
      }
    }
    setHydrated(true);
  }, [verifyBackendAndProfile]);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setAuthBusy(true);
    setAuthError("");
    setAuthNotice("");
    try {
      if (requireAdmin) {
        const result = await signInAdminCognito(email.trim(), password, adminTotpCode);
        if (result.needsMfa) {
          setAdminMfaRequired(true);
          setAuthNotice("Enter the current 6-digit code from your registered authenticator app.");
          return;
        }
        if (!result.session) throw new Error(CONSUMER_MESSAGES.signInFailed);
        setAdminMfaRequired(false);
        setSession(result.session);
        await verifyBackendAndProfile(result.session);
        return;
      }
      const next = await signInCognito(email.trim(), password);
      try { localStorage.setItem("jaaukya.lastEmail", email.trim()); } catch {}
      setSession(next);
      await verifyBackendAndProfile(next);
    } catch (err) {
      const msg = toConsumerErrorMessage(err, CONSUMER_MESSAGES.signInFailed);
      if (msg.toLowerCase().includes("verify your email")) {
        setAuthNotice(msg);
        setAuthTab("confirm");
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password || !fullName.trim()) return;
    setAuthBusy(true);
    setAuthError("");
    setAuthNotice("");
    try {
      const res = await signUpCognito({
        email: email.trim(),
        password,
        name: fullName.trim(),
      });
      if (res.userConfirmed) {
        const next = await signInCognito(email.trim(), password);
      try { localStorage.setItem("jaaukya.lastEmail", email.trim()); } catch {}
        setSession(next);
        await verifyBackendAndProfile(next);
      } else {
        setAuthNotice(
          res.deliveryHint
            ? `Verification code sent to ${res.deliveryHint}. Enter it below to activate your account.`
            : "Verification code sent to your email. Enter it below to continue."
        );
        setAuthTab("confirm");
      }
    } catch (err) {
      setAuthError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.signUpFailed));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !confirmCode.trim()) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      await confirmSignUpCognito(email.trim(), confirmCode.trim());
      if (password) {
        const next = await signInCognito(email.trim(), password);
      try { localStorage.setItem("jaaukya.lastEmail", email.trim()); } catch {}
        setSession(next);
        await verifyBackendAndProfile(next);
      } else {
        setAuthNotice("Email verified. Please sign in with your password.");
        setAuthTab("signin");
      }
    } catch (err) {
      setAuthError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.confirmFailed));
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCompleteOnboarding(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !setupName.trim()) return;
    setSavingSetup(true);
    setSetupError("");
    try {
      const saved = await saveProfile(session, {
        displayName: setupName.trim(),
        email: session.email,
        role: setupRole,
        homeCity: setupCity.trim(),
        homeRegionCode: setupRegion,
        preferredLanguage: setupLanguage,
        onboardingCompleted: true,
      });
      setProfile(saved);
    } catch (err) {
      setSetupError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingSetup(false);
    }
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] text-sm font-semibold text-[#6B7280]">
        Loading Jaau Kya?…
      </div>
    );
  }

  // Gate 1: No backend configured -> Fail closed
  if (!backendReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4">
        <div className="w-full max-w-md rounded-[32px] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FCE0CE] text-[#EE7A44]">
            <WifiOff className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#141923]">Service Unavailable</h1>
          <p className="mt-2 text-sm text-[#6B7280]">{CONSUMER_MESSAGES.serviceUnavailable}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try again
          </button>
        </div>
      </div>
    );
  }

  // Gate 2: Not authenticated -> Full-screen Sign In / Sign Up / Confirm
  if (!session) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4 py-10">
        <div className="grid w-full max-w-md overflow-hidden rounded-[32px] bg-white shadow-sm lg:max-w-5xl lg:grid-cols-[1.14fr_1fr]">
          <picture className="relative block h-36 bg-[#DCEBE9] sm:h-44 lg:h-full lg:min-h-[520px]">
            <source media="(min-width: 1024px)" srcSet="/art/welcome-winter-desktop.webp" />
            <img src="/art/welcome-winter-mobile.webp" alt="" fetchPriority="high"
              className="absolute inset-0 h-full w-full object-cover" />
          </picture>
          <div className="p-6 sm:p-8 lg:self-center lg:p-10">
          <div className="flex items-center gap-3">
            <img
              src="/trips/ic_jaaukya_logo.webp"
              alt="Jaau Kya?"
              className="h-12 w-12 rounded-2xl object-cover shadow-xs"
            />
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-[#141923]">Jaau Kya?</h1>
              <p className="mt-1 text-sm font-medium leading-relaxed text-[#485565]">
                Friends ke saath planning.<br />
                Ghar walon ke saath understanding.<br />
                <span className="font-semibold text-[#A54820]">Aur apne liye thodi travelling.</span>
              </p>
            </div>
          </div>

          {process.env.NEXT_PUBLIC_ANDROID_APK_URL?.startsWith("https://") && (
            <a href={process.env.NEXT_PUBLIC_ANDROID_APK_URL} className="mt-4 inline-flex rounded-full bg-[#EAF4F4] px-4 py-2 text-xs font-bold text-[#123F42]">Download Android app</a>
          )}

          {authTab === "confirm" ? (
            <div className="mt-6 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#141923]">Verify your email</h2>
              <button
                type="button"
                onClick={() => {
                  setAuthTab("signin");
                  setAuthError("");
                  setAuthNotice("");
                }}
                className="text-xs font-bold text-[#EE7A44] hover:underline"
              >
                Back to Sign in
              </button>
            </div>
          ) : (
            <div className="mt-6 flex gap-2 rounded-full bg-[#FAF8F5] p-1">
              {(requireAdmin
                ? ([{ id: "signin", label: "Admin sign in" }] as const)
                : ([
                    { id: "signin", label: "Sign in" },
                    { id: "signup", label: "Create account" },
                  ] as const)
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setAuthTab(tab.id);
                    setAuthError("");
                  }}
                  className={`flex-1 rounded-full py-2 text-xs font-bold transition ${
                    authTab === tab.id
                      ? "bg-[#141923] text-white"
                      : "text-[#6B7280] hover:text-[#141923]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {authNotice && (
            <div className="mt-4 rounded-2xl bg-[#EAF6F0] px-4 py-3 text-xs font-bold text-[#1D7A56]">
              {authNotice}
            </div>
          )}
          {authError && (
            <div
              role="alert"
              className="mt-4 rounded-2xl bg-[#FCE0CE] px-4 py-3 text-xs font-bold text-[#B85C14]"
            >
              {authError}
            </div>
          )}

          {authTab === "signin" && (
            <form onSubmit={handleSignIn} className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-[#141923]">Email</label>
                <input
                  type="email" name="email" autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
                />
              </div>
              {!requireAdmin && email && <button type="button" className="text-sm font-bold text-[#994422]" onClick={() => {
                setEmail(""); setPassword("");
                try { localStorage.removeItem("jaaukya.lastEmail"); } catch {}
              }}>Use another account</button>}
              <div>
                <label className="text-xs font-bold text-[#141923]">Password</label>
                <div className="relative mt-1.5">
                  <input
                    type={showPassword ? "text" : "password"} name="password" autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 pr-11 text-sm outline-none focus:border-[#EE7A44]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {requireAdmin && adminMfaRequired && (
                  <div>
                    <label className="text-xs font-bold text-[#141923]">Authenticator code</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={adminTotpCode}
                      onChange={(e) => setAdminTotpCode(e.target.value)}
                      className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm tracking-widest outline-none focus:border-[#EE7A44]"
                    />
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#EE7A44] py-3 text-sm font-extrabold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                {authBusy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          )}

          {!requireAdmin && authTab === "signup" && (
            <form onSubmit={handleSignUp} className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-[#141923]">Full name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your name"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#141923]">Email</label>
                <input
                  type="email" name="email" autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#141923]">Password</label>
                <input
                  type={showPassword ? "text" : "password"} name="password" autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 chars, upper/lower & number"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-extrabold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
              >
                {authBusy ? "Creating account…" : "Create account"}
              </button>
            </form>
          )}

          {!requireAdmin && authTab === "confirm" && (
            <form onSubmit={handleConfirm} className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-[#141923]">Email</label>
                <input
                  type="email" name="email" autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#141923]">6-digit verification code</label>
                <input
                  type="text"
                  required
                  autoComplete="one-time-code" inputMode="numeric" value={confirmCode}
                  onChange={(e) => setConfirmCode(e.target.value)}
                  placeholder="123456"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm tracking-widest outline-none focus:border-[#EE7A44]"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-full bg-[#EE7A44] py-3 text-sm font-extrabold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
              >
                {authBusy ? "Verifying…" : "Verify & continue"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!email.trim()) return;
                  try {
                    await resendConfirmationCode(email.trim());
                    setAuthNotice("A fresh verification code has been sent to your email.");
                  } catch (err) {
                    setAuthError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.confirmFailed));
                  }
                }}
                className="w-full text-center text-xs font-bold text-[#6B7280] hover:text-[#141923]"
              >
                Resend verification code
              </button>
            </form>
          )}
          </div>
        </div>
      </div>
    );
  }

  // Gate 3: Account suspended
  if (suspendedError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4">
        <div className="w-full max-w-md rounded-[32px] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FCE0CE] text-[#B85C14]">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#141923]">Account Suspended</h1>
          <p className="mt-2 text-sm text-[#6B7280]">{suspendedError}</p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Gate 4: Backend unreachable after sign-in -> Fail closed (no local fallback)
  if (backendError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4">
        <div className="w-full max-w-md rounded-[32px] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FCE0CE] text-[#EE7A44]">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#141923]">Unable to Connect</h1>
          <p className="mt-2 text-sm text-[#6B7280]">{backendError}</p>
          <div className="mt-6 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void verifyBackendAndProfile(session)}
              className="inline-flex items-center gap-2 rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-bold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-full bg-[#FAF8F5] px-5 py-2.5 text-xs font-bold text-[#141923]"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loadingProfile || !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] text-sm font-semibold text-[#6B7280]">
        Verifying your account…
      </div>
    );
  }

  // Gate 5: Role-based Admin Portal access check
  if (requireAdmin && !isAdminSession(session)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4">
        <div className="w-full max-w-md rounded-[32px] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FCE0CE] text-[#B85C14]">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[#141923]">Admin Access Required</h1>
          <p className="mt-2 text-sm text-[#6B7280]">{CONSUMER_MESSAGES.adminRequired}</p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white"
          >
            Return home
          </Link>
        </div>
      </div>
    );
  }

  // Gate 6: Mandatory post-login profile setup (persisted to backend)
  if (!profile.onboardingCompleted) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4 py-10">
        <div className="w-full max-w-lg rounded-[32px] bg-white p-7 shadow-sm sm:p-8">
          <h1 className="text-2xl font-extrabold text-[#141923]">Finish your profile</h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Tell us how you’re joining Jaau Kya? so we set up the right workspace for you.
          </p>

          {setupError && (
            <div
              role="alert"
              className="mt-4 rounded-2xl bg-[#FCE0CE] px-4 py-3 text-xs font-bold text-[#B85C14]"
            >
              {setupError}
            </div>
          )}

          <form onSubmit={handleCompleteOnboarding} className="mt-5 space-y-4">
            {!isAdminSession(session) && (
              <div>
                <p className="text-xs font-bold text-[#141923]">I am joining as</p>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  {(["traveler", "parent"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSetupRole(r)}
                      className={`rounded-2xl px-4 py-3 text-left text-sm font-bold transition ${
                        setupRole === r
                          ? "bg-[#141923] text-white"
                          : "bg-[#FAF8F5] text-[#141923] hover:bg-[#FCE0CE]"
                      }`}
                    >
                      {r === "traveler" ? "Traveller" : "Guardian / Dear one"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-[#141923]">Display name</label>
              <input
                type="text"
                required
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="Your name"
                className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold text-[#141923]">Home city</label>
                <input
                  type="text"
                  value={setupCity}
                  onChange={(e) => setSetupCity(e.target.value)}
                  placeholder="e.g. Pune, Kolkata"
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:border-[#EE7A44]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#141923]">Home state / UT</label>
                <select
                  value={setupRegion}
                  onChange={(e) => setSetupRegion(e.target.value)}
                  className="mt-1.5 w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-3 py-3 text-sm outline-none focus:border-[#EE7A44]"
                >
                  {INDIA_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-[#141923]">Preferred language</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {PREFERRED_LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setSetupLanguage(lang)}
                    className={`rounded-full px-4 py-2 text-xs font-bold ${
                      setupLanguage === lang
                        ? "bg-[#141923] text-white"
                        : "bg-[#FAF8F5] text-[#6B7280]"
                    }`}
                  >
                    {LANGUAGE_LABELS[lang]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleSignOut}
                className="text-xs font-bold text-[#6B7280] hover:text-[#141923]"
              >
                Sign out
              </button>
              <button
                type="submit"
                disabled={savingSetup}
                className="rounded-full bg-[#EE7A44] px-6 py-3 text-sm font-extrabold text-white shadow-xs hover:opacity-95 disabled:opacity-60"
              >
                {savingSetup ? "Saving…" : "Save & continue"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (!isAdminSession(session) && !profile.mobileVerified) {
    return <MobileVerification key={session.sub} session={session}
      onVerified={() => void verifyBackendAndProfile(session)} onSignOut={handleSignOut} />;
  }

  return (
    <div data-travel-theme={profile.theme ?? "sunset"}>
      {children({
        session,
        profile,
        refreshProfile: () => verifyBackendAndProfile(session),
        updateProfile: (next: UserProfile) => setProfile(next),
        signOut: handleSignOut,
      })}
    </div>
  );
}
