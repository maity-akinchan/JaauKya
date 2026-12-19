"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Home, MapPin, User } from "lucide-react";
import type { UserProfile } from "@jaaukya/shared";
import { isGuestSession, type AuthSession } from "@/lib/auth";

interface AppShellProps {
  session: AuthSession | null;
  profile: UserProfile;
  onOpenOnboarding?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/explore", label: "Explore", icon: Compass },
  { href: "/profile", label: "Profile", icon: User },
] as const;

export function AppShell({ session, profile, onOpenOnboarding, children }: AppShellProps) {
  const pathname = usePathname();
  const isGuest = isGuestSession(session);
  const roleLabel = profile.role === "parent" ? "Parent" : "Traveler";
  const locationLabel = profile.homeCity?.trim() || "Explore India";

  return (
    <div className="min-h-dvh bg-[#FAF8F5] pb-24 text-[#141923] md:pb-12">
      <header className="sticky top-0 z-30 border-b border-[#EFECE6] bg-[#FAF8F5]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="flex shrink-0 items-center gap-2.5">
              <img
                src="/trips/ic_jaaukya_logo.webp"
                alt="Jaau Kya?"
                className="h-10 w-10 rounded-2xl object-cover shadow-xs"
              />
              <div className="min-w-0">
                <p className="text-base font-extrabold tracking-tight text-[#141923]">Jaau Kya?</p>
                <p className="flex items-center gap-1 truncate text-xs font-medium text-[#6B7280]">
                  <MapPin className="h-3 w-3 shrink-0 text-[#EE7A44]" />
                  <span className="truncate">{locationLabel}</span>
                </p>
              </div>
            </Link>
          </div>

          <nav aria-label="Primary" className="hidden items-center gap-1.5 md:flex">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                    active
                      ? "bg-[#141923] text-white"
                      : "bg-white text-[#6B7280] hover:bg-[#FCE0CE] hover:text-[#141923]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#141923]">
              {roleLabel}
            </span>
            {isGuest ? (
              onOpenOnboarding ? (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="rounded-full bg-[#EE7A44] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:opacity-95"
                >
                  Sign in
                </button>
              ) : (
                <Link
                  href="/profile"
                  className="rounded-full bg-[#FCE0CE] px-3 py-1.5 text-xs font-bold text-[#141923]"
                >
                  Guest
                </Link>
              )
            ) : (
              <Link
                href="/profile"
                className="rounded-full bg-[#EAF6F0] px-3 py-1 text-xs font-bold text-[#1D7A56]"
              >
                Signed in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl px-4 pt-5 sm:px-6">
        {children}
      </main>

      {/* Mobile bottom navigation matching the reference palette */}
      <nav
        aria-label="Mobile"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#EFECE6] bg-white/95 px-4 py-2 backdrop-blur-sm md:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-around">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-11 min-w-16 flex-col items-center justify-center gap-0.5 rounded-2xl px-3 py-1 text-[11px] font-bold transition ${
                  active ? "text-[#EE7A44]" : "text-[#6B7280]"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
