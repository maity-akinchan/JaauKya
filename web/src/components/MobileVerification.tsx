"use client";

import { useState } from "react";
import { normalizeIndianPhone } from "@jaaukya/shared";
import { apiFetch } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";

export function MobileVerification({ session, onVerified, onSignOut }: {
  session: AuthSession;
  onVerified: () => void;
  onSignOut: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(verify: boolean) {
    if (busy) return;
    const mobile = normalizeIndianPhone(phone);
    if (!mobile) { setError("Enter a valid Indian mobile number."); return; }
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch(session, "/v1/profile/mobile", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: mobile, accessToken: session.accessToken, ...(verify ? { code } : {}) }),
      });
      const data: { verified: boolean } = await result.json();
      if (data.verified) onVerified();
      else setSent(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t verify your number.");
    } finally { setBusy(false); }
  }
  return <main className="grid min-h-dvh place-items-center bg-[#FAF8F5] px-4 py-8">
    <form className="w-full max-w-md space-y-4 rounded-[28px] bg-white p-6 shadow-sm" onSubmit={event => {
      event.preventDefault();
      void submit(sent);
    }}>
      <h1 className="text-2xl font-extrabold">Verify your mobile</h1>
      <p className="text-sm text-gray-600">We’ll text you a code. People who know your number can find your profile.</p>
      <label className="block text-sm font-bold">Indian mobile number
        <input type="tel" autoComplete="tel" value={phone} required readOnly={sent}
          onChange={event => setPhone(event.target.value)} className="mt-1 block w-full rounded-xl bg-gray-100 p-3" />
      </label>
      {sent && <label className="block text-sm font-bold">Six-digit code
        <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} required
          onChange={event => setCode(event.target.value)} className="mt-1 block w-full rounded-xl bg-gray-100 p-3" />
      </label>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button disabled={busy} className="rounded-full bg-[#123f42] px-5 py-3 font-bold text-white disabled:opacity-50">
        {busy ? "Please wait…" : sent ? "Verify and continue" : "Send SMS code"}
      </button>
      <div className="flex flex-wrap gap-4 text-sm">
        {sent && <>
          <button type="button" disabled={busy} onClick={() => void submit(false)}>Resend code</button>
          <button type="button" disabled={busy} onClick={() => { setSent(false); setCode(""); setError(""); }}>Change number</button>
        </>}
        <button type="button" onClick={onSignOut}>Sign out</button>
      </div>
    </form>
  </main>;
}
