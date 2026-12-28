"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { INDIA_REGIONS } from "@jaaukya/shared";
import {
  Camera,
  Compass,
  Home,
  Images,
  MapPin,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  X,
} from "lucide-react";

interface QuickJumpItem {
  id: string;
  label: string;
  hint: string;
  href: string;
  icon: React.ReactNode;
  keywords: string;
  section: "actions" | "regions";
}

export function QuickJumpPalette({
  open,
  isAdmin,
  onClose,
}: {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const items = useMemo<QuickJumpItem[]>(() => {
    const base: QuickJumpItem[] = [
      {
        id: "new-trip",
        label: "Plan a New Trip",
        hint: "Start the custom trip wizard",
        href: "/?newTrip=1",
        icon: <PlusCircle className="h-4 w-4 text-[#EE7A44]" />,
        keywords: "new create plan custom trip wizard start",
        section: "actions",
      },
      {
        id: "saathi",
        label: "Ask Safar Saathi",
        hint: "Multilingual AI trip & guardian companion",
        href: "/messages?saathi=1",
        icon: <Sparkles className="h-4 w-4 text-[#EE7A44]" />,
        keywords: "safar saathi ai voice help companion guardian parent",
        section: "actions",
      },
      {
        id: "home",
        label: "Home & Trips",
        hint: "Your trips and family updates",
        href: "/",
        icon: <Home className="h-4 w-4" />,
        keywords: "home dashboard trips planner",
        section: "actions",
      },
      {
        id: "explore",
        label: "Explore India",
        hint: "All 28 states & 8 UTs, places & events",
        href: "/explore",
        icon: <Compass className="h-4 w-4" />,
        keywords: "explore states ut places map directory events",
        section: "actions",
      },
      {
        id: "stories",
        label: "Stories & Reels",
        hint: "Browse travel photos & videos",
        href: "/community",
        icon: <Images className="h-4 w-4" />,
        keywords: "stories reels photos videos gallery community",
        section: "actions",
      },
      {
        id: "my-stories",
        label: "My Photos & Stories",
        hint: "View and manage your uploaded stories",
        href: "/community?photos=mine",
        icon: <Camera className="h-4 w-4" />,
        keywords: "my photos stories posts mine manage",
        section: "actions",
      },
      {
        id: "connect",
        label: "Connect — Chats & Circle",
        hint: "Direct chats, groups & friends",
        href: "/messages",
        icon: <Users className="h-4 w-4" />,
        keywords: "connect messages chat dm friends family circle",
        section: "actions",
      },
      {
        id: "profile",
        label: "Profile & Theme",
        hint: "Avatar, language & travel theme",
        href: "/profile",
        icon: <User className="h-4 w-4" />,
        keywords: "profile settings avatar theme language account",
        section: "actions",
      },
    ];
    if (isAdmin) {
      base.push({
        id: "admin",
        label: "Admin Portal",
        hint: "Moderation & region posters",
        href: "/admin",
        icon: <ShieldCheck className="h-4 w-4" />,
        keywords: "admin moderation posters",
        section: "actions",
      });
    }
    const regionItems: QuickJumpItem[] = INDIA_REGIONS.map((r) => ({
      id: `region-${r.code}`,
      label: r.name,
      hint: `${r.type === "ut" ? "UT" : "State"} · ${r.capital} · Best ${r.bestMonths}`,
      href: `/regions/${r.slug}`,
      icon: <MapPin className="h-4 w-4 text-[#123f42]" />,
      keywords: `${r.name} ${r.code} ${r.capital} ${r.macroZone} ${r.highlights.join(" ")}`.toLowerCase(),
      section: "regions",
    }));
    return [...base, ...regionItems];
  }, [isAdmin]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.filter((i) => i.section === "actions");
    return items
      .filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          i.hint.toLowerCase().includes(q) ||
          i.keywords.includes(q),
      )
      .slice(0, 12);
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelected((s) => (filtered.length ? (s + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelected((s) => (filtered.length ? (s - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === "Enter" && filtered[selected]) {
        e.preventDefault();
        router.push(filtered[selected].href);
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, filtered, selected, router, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Jump"
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-start justify-center bg-[#141923]/40 px-4 pt-[12vh] backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-menu-pop w-full max-w-lg overflow-hidden rounded-[26px] border border-[#EAE4DA] bg-white shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[#F2EFEA] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#EE7A44]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            placeholder="Search pages, Safar Saathi, or any Indian state / UT (e.g. Manali, Goa)…"
            className="w-full bg-transparent text-sm font-semibold text-[#141923] outline-none placeholder:text-[#9CA3AF]"
          />
          <button
            type="button"
            aria-label="Close Quick Jump"
            onClick={onClose}
            className="rounded-full bg-[#FAF8F5] p-1 text-[#6B7280] hover:bg-[#FCE0CE] hover:text-[#141923]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-xs font-semibold text-[#6B7280]">
              No matching page, state, or highlight.
            </p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelected(idx)}
                onClick={() => {
                  router.push(item.href);
                  onClose();
                }}
                className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition ${
                  idx === selected ? "bg-[#FFF4EA] text-[#141923]" : "hover:bg-[#FAF8F5]"
                }`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-[#141923] shadow-2xs ring-1 ring-[#EAE4DA]">
                  {item.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold">{item.label}</span>
                  <span className="block truncate text-xs text-[#6B7280]">{item.hint}</span>
                </span>
                {idx === selected && (
                  <kbd className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#B85C14] ring-1 ring-[#F3D7C3]">
                    ↵
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#F2EFEA] bg-[#FAF8F5] px-4 py-2 text-[11px] font-semibold text-[#6B7280]">
          <span>↑↓ navigate · ↵ open · Esc close</span>
          <span>All 36 States &amp; UTs indexed</span>
        </div>
      </div>
    </div>
  );
}
