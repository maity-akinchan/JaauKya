"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bell, Check, Compass, Home, LogOut, MapPin, Images, Search, ShieldCheck, User, Users, X } from "lucide-react";
import type { UserProfile } from "@jaaukya/shared";
import { apiFetch } from "@/lib/api";
import { isAdminSession, type AuthSession } from "@/lib/auth";
import { GestureHint } from "@/components/ui/GestureHint";
import { QuickJumpPalette } from "@/components/ui/QuickJumpPalette";
import { SwipeActionRow } from "@/components/ui/SwipeActionRow";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";

interface AppShellProps {
  location?: string;
  session: AuthSession;
  profile: UserProfile;
  onSignOut: () => void;
  children: React.ReactNode;
}

type NoticeActivity = {
  requests: { id: string; peer: string; name: string; incoming: boolean }[];
  alerts: { id: string; text: string; createdAt: number }[];
};

export function AppShell({ location, session, profile, onSignOut, children }: AppShellProps) {
  const pathname = usePathname();
  const isAdmin = isAdminSession(session);
  const roleLabel = isAdmin ? "Admin" : profile.role === "parent" ? "Guardian" : "Traveller";
  const locationLabel = location || (profile.homeCity?.trim() ? "Home · " + profile.homeCity.trim() : "Explore India");

  const [noticesOpen, setNoticesOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [activity, setActivity] = useState<NoticeActivity | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const pendingDismissTimers = useRef<Map<string, number>>(new Map());
  const { toast } = useToast();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const timers = pendingDismissTimers.current;
    return () => {
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => {
      apiFetch(session, "/v1/circle/activity", {
        method: "POST",
        body: JSON.stringify({ action: "list" }),
      })
        .then((r) => r.json())
        .then((data: NoticeActivity) => {
          if (active) setActivity(data);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, [session, pathname]);

  useEffect(() => {
    if (!noticesOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setNoticesOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [noticesOpen]);

  function dismissAlert(id: string) {
    const removed = activity?.alerts.find((a) => a.id === id);
    setActivity((prev) => (prev ? { ...prev, alerts: prev.alerts.filter((a) => a.id !== id) } : prev));
    const timer = window.setTimeout(async () => {
      pendingDismissTimers.current.delete(id);
      try {
        await apiFetch(session, "/v1/circle/activity", {
          method: "POST",
          body: JSON.stringify({ action: "dismiss", id }),
        });
      } catch {
        // Keep UI responsive
      }
    }, 3600);
    pendingDismissTimers.current.set(id, timer);
    toast({
      message: "Notification dismissed",
      durationMs: 3500,
      action: removed
        ? {
            label: "Undo",
            onClick: () => {
              const t = pendingDismissTimers.current.get(id);
              if (t) {
                window.clearTimeout(t);
                pendingDismissTimers.current.delete(id);
              }
              setActivity((prev) =>
                prev ? { ...prev, alerts: [removed, ...prev.alerts] } : prev,
              );
            },
          }
        : undefined,
    });
  }

  const incomingCount = activity?.requests.filter((r) => r.incoming).length ?? 0;
  const unreadTotal = incomingCount + (activity?.alerts.length ?? 0);

  const navItems = [
    { href: "/", label: "Home", icon: Home },
    { href: "/explore", label: "Explore", icon: Compass },
    { href: "/community", label: "Stories", icon: Images },
    { href: "/messages", label: "Connect", icon: Users },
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
            <Tooltip label="Quick jump" shortcut="⌘K">
              <button
                type="button"
                aria-label="Quick jump"
                onClick={() => setQuickJumpOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1.5 text-xs font-bold text-[#6B7280] shadow-xs transition hover:bg-[#FCE0CE] hover:text-[#141923]"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <kbd className="hidden lg:inline rounded bg-[#FAF8F5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#9CA3AF]">
                  ⌘K
                </kbd>
              </button>
            </Tooltip>

            <div ref={popoverRef} className="relative">
              <Tooltip
                label={unreadTotal > 0 ? `${unreadTotal} unread update${unreadTotal > 1 ? "s" : ""}` : "Notifications"}
                disabled={noticesOpen}
              >
                <button
                  type="button"
                  aria-label="Notifications"
                  aria-expanded={noticesOpen}
                  onClick={() => setNoticesOpen((v) => !v)}
                  className="relative rounded-full bg-white p-2 shadow-xs transition hover:bg-[#FCE0CE]"
                >
                  <Bell size={17} />
                  {unreadTotal > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#EE7A44] px-1 text-[10px] font-extrabold text-white">
                      {unreadTotal > 9 ? "9+" : unreadTotal}
                    </span>
                  )}
                </button>
              </Tooltip>

              {noticesOpen && (
                <div className="animate-menu-pop absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-[#EAE4DA] bg-white p-4 shadow-lg">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-extrabold text-[#141923]">Notifications</p>
                    <button
                      type="button"
                      aria-label="Close notifications"
                      onClick={() => setNoticesOpen(false)}
                      className="rounded-full bg-[#FAF8F5] p-1 text-[#6B7280] hover:text-[#141923]"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {activity && activity.alerts.length > 0 && (
                    <GestureHint
                      storageKey="notices_swipe_hint"
                      text="Swipe left on any alert to dismiss"
                      className="mt-2 w-full justify-between"
                    />
                  )}

                  {incomingCount > 0 && (
                    <Link
                      href="/messages"
                      onClick={() => setNoticesOpen(false)}
                      className="mt-2.5 flex items-center justify-between rounded-xl bg-[#FFF4EA] px-3 py-2 text-xs font-bold text-[#B85C14] hover:bg-[#FCE0CE]"
                    >
                      <span>{incomingCount} pending Circle request{incomingCount > 1 ? "s" : ""}</span>
                      <span>Review →</span>
                    </Link>
                  )}

                  <div className="mt-2.5 max-h-60 divide-y divide-[#F2EFEA] overflow-y-auto">
                    {!activity ? (
                      <p className="py-4 text-center text-xs text-[#6B7280]">Loading…</p>
                    ) : activity.alerts.length === 0 && incomingCount === 0 ? (
                      <p className="py-4 text-center text-xs text-[#6B7280]">You’re all caught up.</p>
                    ) : (
                      activity.alerts.map((a, idx) => (
                        <SwipeActionRow
                          key={a.id}
                          peekHintKey={idx === 0 ? "notices_swipe_peek" : undefined}
                          rightAction={{
                            label: "Dismiss",
                            icon: <Check size={14} />,
                            tone: "coral",
                            onTrigger: () => dismissAlert(a.id),
                          }}
                        >
                          <div className="flex items-start justify-between gap-2 bg-white py-2.5 text-xs">
                            <div className="min-w-0">
                              <p className="font-medium text-[#141923]">{a.text}</p>
                              <p className="mt-0.5 text-[10px] text-[#6B7280]">
                                {new Date(a.createdAt).toLocaleString()}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => dismissAlert(a.id)}
                              className="shrink-0 rounded-full bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-bold text-[#485565] hover:bg-[#FCE0CE]"
                            >
                              Dismiss
                            </button>
                          </div>
                        </SwipeActionRow>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <Tooltip label={`${profile.displayName || "Profile"} · Settings`}>
              <Link
                href="/profile"
                aria-label="Your profile"
                className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-[#FCE0CE] text-xs font-extrabold text-[#141923] shadow-xs transition hover:scale-105"
              >
                {profile.avatarUrl?.startsWith("https://") ? (
                  <img src={profile.avatarUrl} alt={profile.displayName} className="h-full w-full object-cover" />
                ) : (
                  (profile.displayName || "J").charAt(0).toUpperCase()
                )}
              </Link>
            </Tooltip>
            <Tooltip label={isAdmin ? "Admin access enabled" : `Currently in ${roleLabel} mode`}>
              <span
                className={`hidden sm:inline rounded-full px-3 py-1 text-xs font-bold ${
                  isAdmin ? "bg-[#141923] text-white" : "bg-[#EAF4F4] text-[#141923]"
                }`}
              >
                {roleLabel}
              </span>
            </Tooltip>
            <Tooltip label="Sign out of Jaau Kya?">
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#6B7280] shadow-xs transition hover:bg-[#FCE0CE] hover:text-[#141923]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </Tooltip>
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
      <QuickJumpPalette
        open={quickJumpOpen}
        isAdmin={isAdmin}
        onClose={() => setQuickJumpOpen(false)}
      />
    </div>
  );
}
