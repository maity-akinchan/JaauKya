"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, Calendar, CheckCircle2, LogOut, MapPin, Users } from "lucide-react";
import {
  clearSession,
  isAwsConfigured,
  loadSession,
  signInCognito,
  signInDemo,
  type CognitoSession,
} from "@/lib/auth";
import { fetchInbox, type InboxProposal } from "@/lib/api";

const tripArt = (index: number) => `/trips/trip${index >= 0 && index <= 3 ? index : 0}.webp`;

export default function ParentHomePage() {
  const [session, setSession] = useState<CognitoSession | null>(null);
  const [proposals, setProposals] = useState<InboxProposal[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const existing = loadSession();
    if (existing) {
      setSession(existing);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    setLoading(true);
    fetchInbox(session)
      .then(setProposals)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load trips."))
      .finally(() => setLoading(false));
  }, [session]);

  async function handleAwsLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const next = await signInCognito(email, password);
      setSession(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoading(false);
    }
  }

  if (!session) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
        <div className="rounded-[32px] bg-white p-7 shadow-sm">
          <div className="mb-6 flex items-center gap-3">
            <img
              src="/trips/ic_jaaukya_logo.webp"
              alt="Jaau Kya?"
              className="h-12 w-12 rounded-2xl object-cover"
            />
            <div>
              <p className="text-xs font-medium text-[#6B7280]">Family Review Portal</p>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#141923]">Jaau Kya?</h1>
            </div>
          </div>

          <form onSubmit={handleAwsLogin} className="space-y-3">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Parent email"
              required
              className="w-full rounded-2xl bg-[#F3F4F6] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
              className="w-full rounded-2xl bg-[#F3F4F6] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
            />
            {error && <p className="text-xs font-medium text-[#B85C14]">{error}</p>}
            <button
              type="submit"
              disabled={loading || !isAwsConfigured()}
              className="w-full rounded-full bg-[#141923] py-3.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-45"
            >
              {isAwsConfigured() ? "Sign in with AWS Cognito" : "AWS Cognito not configured yet"}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-[#6B7280]">
            <div className="h-px flex-1 bg-[#E5E7EB]" />
            <span>or preview locally</span>
            <div className="h-px flex-1 bg-[#E5E7EB]" />
          </div>

          <button
            type="button"
            onClick={() => setSession(signInDemo("Mum"))}
            className="w-full rounded-full bg-[#EE7A44] py-3.5 text-sm font-bold text-white shadow-sm transition hover:opacity-95"
          >
            Open Manali Demo Proposal
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-lg px-5 py-6">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img
            src="/trips/ic_jaaukya_logo.webp"
            alt="Jaau Kya?"
            className="h-10 w-10 rounded-xl object-cover"
          />
          <div>
            <p className="text-xs font-medium text-[#6B7280]">
              {session.mode === "aws" ? "AWS Connected" : "Demo Preview"}
            </p>
            <h1 className="text-xl font-extrabold text-[#141923]">Hi, {session.name}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#141923] shadow-xs">
            <Bell className="h-4 w-4" />
          </span>
          <button
            type="button"
            onClick={() => {
              clearSession();
              setSession(null);
            }}
            aria-label="Sign out"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#141923] shadow-xs hover:bg-[#FCE2D2]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-extrabold text-[#141923]">Shared with you</h2>
        <span className="rounded-full bg-[#141923] px-3 py-1 text-xs font-semibold text-white">
          {proposals.length} active
        </span>
      </div>

      {loading ? (
        <div className="rounded-[28px] bg-white p-8 text-center text-sm text-[#6B7280]">
          Loading proposals…
        </div>
      ) : (
        <div className="space-y-5">
          {proposals.map((p) => (
            <article
              key={`${p.tripId}-${p.latestVersion}`}
              className="rounded-[32px] bg-[#E6F3F6] p-5 shadow-xs"
            >
              <div className="relative mx-auto mb-4 h-48 w-48 overflow-hidden rounded-full border-4 border-white shadow-sm">
                <img
                  src={tripArt(p.art)}
                  alt={p.destination}
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="mb-3 flex items-center justify-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#141923]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#EE7A44]" />
                  v{p.latestVersion}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#6B7280]">
                  <Users className="h-3.5 w-3.5" />
                  {p.travelerCount} going
                </span>
              </div>

              <div className="text-center">
                <h3 className="text-2xl font-extrabold text-[#141923]">{p.title}</h3>
                <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-[#6B7280]">
                  <MapPin className="h-3.5 w-3.5 text-[#EE7A44]" />
                  {p.origin} → {p.destination}
                </p>
                <p className="mt-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#141923]">
                  <Calendar className="h-3.5 w-3.5 text-[#6B7280]" />
                  {p.dates} · {p.openQuestions} open checks
                </p>
              </div>

              <div className="mt-5 flex justify-center">
                <Link
                  href={`/trips/${p.tripId}?v=${p.latestVersion}`}
                  className="rounded-full bg-[#EE7A44] px-8 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-95"
                >
                  Show details
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
