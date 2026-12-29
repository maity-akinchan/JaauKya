"use client";

import { Compass, Sparkles, Ticket, Users } from "lucide-react";

const AVATAR_PALETTES = [
  "bg-[#DCEBE9] text-[#123f42]",
  "bg-[#FCE0CE] text-[#A54820]",
  "bg-[#E3E7F7] text-[#2D3B7A]",
  "bg-[#F9E7BE] text-[#7A5610]",
  "bg-[#E6F2E8] text-[#1F5E3B]",
  "bg-[#F3DFEA] text-[#7B2854]",
  "bg-[#DFECF7] text-[#1E4F73]",
  "bg-[#ECE5F6] text-[#4C2F78]",
];

export function avatarClassFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "•";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function ChatAvatar({
  label,
  seed,
  kind,
  avatarUrl,
  size = "md",
}: {
  label: string;
  seed: string;
  kind: "guide" | "direct" | "group" | "trip" | "invite";
  avatarUrl?: string;
  size?: "sm" | "md";
}) {
  const dims = size === "sm" ? "h-10 w-10 text-xs" : "h-12 w-12 text-sm";
  if (kind === "guide") {
    return (
      <span
        className={`relative flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#EE7A44] to-[#C84E1B] text-white shadow-xs ${dims}`}
      >
        <Sparkles className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      </span>
    );
  }
  if (kind === "direct" && avatarUrl?.startsWith("https://")) {
    return (
      <img
        src={avatarUrl}
        alt={label}
        className={`shrink-0 rounded-full object-cover shadow-xs ${dims}`}
      />
    );
  }
  const palette = avatarClassFor(seed);
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center rounded-full font-extrabold ${palette} ${dims}`}
    >
      {kind === "group" ? (
        <Users className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      ) : kind === "trip" ? (
        <Compass className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      ) : kind === "invite" ? (
        <Ticket className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      ) : (
        <span>{initialsFor(label)}</span>
      )}
    </span>
  );
}
