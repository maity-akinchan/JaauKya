"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Compass, Home, LogOut, MapPin, Images, ShieldCheck, User, Users } from "lucide-react";
import type { UserProfile } from "@jaaukya/shared";
import { isAdminSession, type AuthSession } from "@/lib/auth";

interface AppShellProps {
  location?: string;
  session: AuthSession;
  profile: UserProfile;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function AppShell({ location, session, profile, onSignOut, children }: AppShellProps) {
  const pathname = usePathname();
  const isAdmin = isAdminSession(session);
  const roleLabel = isAdmin ? "Admin" : profile.role === "parent" ? "Guardian" : "Traveller";
  const locationLabel = location || (profile.homeCity?.trim() ? "Home · " + profile.homeCity.trim() : "Explore India");

  const navItems = [
    { href: "/", label: "Home", icon: Home },
    { href: "/explore", label: "Explore", icon: Compass },
    { href: "/community", label: "Stories", icon: Images },
    ...(profile.role === "traveler" ? [{ href: "/messages", label: "Connect", icon: Users }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: ShieldCheck }] : []),
    { href: "/profile", label: "Profile", icon: User },
  ];

  return (
    <div className="min-h-dvh bg-[#FAF8F5] has-[[data-conversation=true]]:pb-2 has-[[data-conversation=true]]:[&>nav]:hidden pb-24 text-[#141923] md:pb-12">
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
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 lg:px-4 py-2 text-xs font-bold transition ${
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
            <a aria-label="Notifications" href="/profile#updates" className="rounded-full bg-white p-2 shadow-xs hover:bg-[#FCE0CE]"><Bell size={17}/></a>
            <Link href="/profile" aria-label="Your profile" className="h-9 w-9 overflow-hidden rounded-full bg-[#FCE0CE] grid place-items-center text-xs font-extrabold text-[#141923] shadow-xs">
              {profile.avatarUrl?.startsWith("https://") ? (
                <img src={profile.avatarUrl} alt={profile.displayName} className="h-full w-full object-cover" />
              ) : (
                (profile.displayName || "J").charAt(0).toUpperCase()
              )}
            </Link>
            <span
              className={`hidden sm:inline rounded-full px-3 py-1 text-xs font-bold ${
                isAdmin ? "bg-[#141923] text-white" : "bg-[#EAF4F4] text-[#141923]"
              }`}
            >
              {roleLabel}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#6B7280] shadow-xs transition hover:bg-[#FCE0CE] hover:text-[#141923]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-5xl px-4 pt-5 sm:px-6">
        {children}
      </main>

      <nav
        aria-label="Mobile"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#EFECE6] bg-white/95 px-2 py-2 sm:px-4 backdrop-blur-sm md:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-around">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[11px] font-bold transition ${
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
