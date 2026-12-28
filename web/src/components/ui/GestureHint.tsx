"use client";

import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";

const STORAGE_PREFIX = "jk_hint_v1_";

export function hasHintBeenSeen(key: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

export function markHintSeen(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, "1");
    window.dispatchEvent(new CustomEvent("jk:hint-seen", { detail: key }));
  } catch {
    // Ignore storage quota errors
  }
}

interface GestureHintProps {
  storageKey: string;
  text: string;
  icon?: React.ReactNode;
  className?: string;
}

export function GestureHint({ storageKey, text, icon, className = "" }: GestureHintProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(!hasHintBeenSeen(storageKey));
    const onSeen = (e: Event) => {
      if ((e as CustomEvent<string>).detail === storageKey) setVisible(false);
    };
    window.addEventListener("jk:hint-seen", onSeen);
    return () => window.removeEventListener("jk:hint-seen", onSeen);
  }, [storageKey]);

  if (!visible) return null;

  return (
    <div
      role="note"
      className={`animate-menu-pop inline-flex items-center gap-2 rounded-full border border-[#F3D7C3] bg-[#FFF4EA] px-3 py-1 text-[11px] font-bold text-[#9A4A10] shadow-2xs ${className}`}
    >
      <span className="shrink-0 text-[#EE7A44]" aria-hidden="true">
        {icon ?? <Sparkles className="h-3.5 w-3.5" />}
      </span>
      <span>{text}</span>
      <button
        type="button"
        aria-label="Dismiss tip"
        onClick={() => {
          markHintSeen(storageKey);
          setVisible(false);
        }}
        className="ml-0.5 rounded-full p-0.5 text-[#9A4A10]/70 transition hover:bg-[#FCE0CE] hover:text-[#141923]"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
