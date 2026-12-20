"use client";

import { Backpack, Loader2, Shield } from "lucide-react";

export function ModeToggleSwitch({
  isGuardianMode,
  disabled,
  onToggle,
}: {
  isGuardianMode: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const label = isGuardianMode ? "Switch to Traveller Mode" : "Switch to Guardian Mode";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isGuardianMode}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onToggle}
      className="inline-flex h-10 items-center gap-1 rounded-full border border-[#ECEFF3] bg-white p-1 shadow-xs transition hover:bg-[#FAF8F5] disabled:opacity-60"
    >
      <span
        className={`flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition ${
          !isGuardianMode ? "bg-[#EE7A44] text-white" : "text-[#6B7280]"
        }`}
      >
        <Backpack className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Traveller</span>
      </span>
      <span
        className={`flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition ${
          isGuardianMode ? "bg-[#141923] text-white" : "text-[#6B7280]"
        }`}
      >
        <Shield className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Guardian</span>
      </span>
    </button>
  );
}

export function ModeSwitchOverlay({ mode }: { mode: "parent" | "traveler" }) {
  const isGuardian = mode === "parent";
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center p-8 text-center transition-colors ${
        isGuardian ? "bg-[#EAF4F4]" : "bg-[#FFF4EA]"
      }`}
    >
      <div
        className={`flex h-28 w-28 items-center justify-center rounded-full ${
          isGuardian ? "bg-white/85" : "bg-[#FCE0CE]"
        }`}
      >
        <div
          className={`flex h-20 w-20 items-center justify-center rounded-full text-white shadow-sm ${
            isGuardian ? "bg-[#141923]" : "bg-[#EE7A44]"
          }`}
        >
          {isGuardian ? (
            <Shield className="h-10 w-10" aria-hidden="true" />
          ) : (
            <Backpack className="h-10 w-10" aria-hidden="true" />
          )}
        </div>
      </div>

      <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-[#141923]">
        {isGuardian ? "Guardian Mode" : "Traveller Mode"}
      </h1>
      <p className="mt-2 text-sm font-medium text-[#6B7280]">
        {isGuardian ? "Preparing your family review inbox…" : "Preparing your trips and plans…"}
      </p>
      <Loader2
        className={`mt-6 h-7 w-7 animate-spin ${isGuardian ? "text-[#141923]" : "text-[#EE7A44]"}`}
        aria-hidden="true"
      />
    </div>
  );
}
