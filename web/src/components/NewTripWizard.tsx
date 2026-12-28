"use client";
import { circleReferral } from "@/lib/share";

import { useState } from "react";
import type { CircleConnection, Trip } from "@jaaukya/shared";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Heart,
  Loader2,
  MapPin,
  Search,
  Share2,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { AuthSession } from "@/lib/auth";
import {
  addTripFriend,
  createCustomTrip,
  searchLocationPlaces,
  type LocationSearchResult,
} from "@/lib/api";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";

const CATEGORIES = ["Winter", "Mountains", "Beach", "Heritage", "Weekend", "Road Trip"];
const STEP_LABELS = ["Destination", "Dates & budget", "Map pin", "Invite friends", "Share with family"];

export function NewTripWizard({
  session,
  firstName,
  defaultOrigin,
  circle,
  onClose,
  onCreated,
}: {
  session: AuthSession;
  firstName: string;
  defaultOrigin: string;
  circle: CircleConnection[];
  onClose: () => void;
  onCreated: (trip: Trip) => void;
}) {
  const [step, setStep] = useState(0);
  const [destination, setDestination] = useState("");
  const [origin, setOrigin] = useState(defaultOrigin);
  const [destCoords, setDestCoords] = useState<{ lat: number; lng: number } | undefined>();
  const [category, setCategory] = useState("Winter");
  const [dates, setDates] = useState("");
  const [budget, setBudget] = useState("");
  const [reason, setReason] = useState("");
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [results, setResults] = useState<LocationSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [createdTrip, setCreatedTrip] = useState<Trip | null>(null);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const friends = circle.filter(
    (c) => c.contactSub && c.status === "active" && c.role === "traveler" && c.relation === "friend"
  );

  async function lookupDestination(q: string) {
    if (q.trim().length < 2) return;
    setSearching(true);
    try {
      setResults(await searchLocationPlaces(session, q.trim()));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  async function finishAndCreate() {
    if (!destination.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const budgetPaise = Math.round(Number(budget || 0) * 100);
      if (!Number.isSafeInteger(budgetPaise) || budgetPaise < 0) {
        setError("Enter a valid budget.");
        return;
      }
      const trip = await createCustomTrip(session, {
        title: destination.trim(),
        budget: budgetPaise,
        destinationCoords: destCoords,
        origin: origin.trim(),
        destination: destination.trim(),
        dates: dates.trim(),
        reason: reason.trim(),
        category,
      });
      const failedInvites: string[] = [];
      for (const friendSub of selectedFriends) {
        const contact = friends.find((f) => f.contactSub === friendSub);
        if (contact) {
          await addTripFriend(session, trip.id, contact).catch(() => failedInvites.push(contact.displayName));
        }
      }
      if (failedInvites.length) setError("Trip saved. Invite again from chat: " + failedInvites.join(", "));
      setCreatedTrip(trip);
      setStep(4);
    } catch {
      setError("Couldn’t create this trip right now. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const shareText = createdTrip
    ? `Hey! I'm planning a trip to ${createdTrip.destination}${createdTrip.dates ? ` (${createdTrip.dates})` : ""} on Jaau Kya? Join my circle so I can share the plan with you.`
    : "";

  const headers = [
    {
      badge: "Step 1 of 5",
      title: `Hey ${firstName}, let's plan your next trip.`,
      subtitle: "Ready for another adventure? Pick where you’re dreaming of going.",
    },
    {
      badge: "Step 2 of 5",
      title: "When are you heading out?",
      subtitle: "Set comfortable dates and a rough budget per person.",
    },
    {
      badge: "Step 3 of 5",
      title: "Pin a place on your trip map",
      subtitle: "Search a destination or stay so everyone can see distances & check-ins.",
    },
    {
      badge: "Step 4 of 5",
      title: "Who’s coming along?",
      subtitle: "Invite friends from your circle — or add them anytime later.",
    },
    {
      badge: "All set!",
      title: "Keep someone who cares in the loop",
      subtitle: "Share your plan with a guardian or dear one who won’t be joining — for calm updates and peace of mind.",
    },
  ];

  const meta = headers[step];

  return (
    <div className="mt-4 rounded-[32px] border border-[#ECEFF3] bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1 text-[11px] font-extrabold text-[#B85C14]">
            <Sparkles className="h-3 w-3" />
            {meta.badge}
          </span>
          <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-[#141923]">{meta.title}</h3>
          <p className="mt-1 text-sm text-[#6B7280]">{meta.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close wizard"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FAF8F5] text-[#6B7280]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Stepper Dots */}
      <div className="mt-4 flex gap-1.5" role="group" aria-label="Trip creation steps">
        {[0, 1, 2, 3, 4].map((idx) => {
          const canJump = step < 4 && idx <= step;
          return (
            <Tooltip key={idx} label={`${idx + 1}. ${STEP_LABELS[idx]}`} className="flex-1">
              <button
                type="button"
                disabled={!canJump}
                aria-label={`Step ${idx + 1}: ${STEP_LABELS[idx]}`}
                onClick={() => {
                  if (canJump) setStep(idx);
                }}
                className={`h-2 w-full rounded-full transition ${
                  idx <= step ? "bg-[#EE7A44]" : "bg-[#ECEFF3]"
                } ${canJump ? "cursor-pointer hover:brightness-95" : "cursor-default"}`}
              />
            </Tooltip>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-[#FCE0CE] px-3 py-2 text-xs font-bold text-[#B85C14]">
          {error}
        </p>
      )}

      {/* Step Body */}
      <div className="mt-5 space-y-4">
        {step === 0 && (
          <>
            <input
              type="text"
              value={destination}
              onChange={(e) => { setDestination(e.target.value); setDestCoords(undefined); }}
              placeholder="Where to? (e.g. Manali, Goa, Jaipur)"
              className="w-full rounded-2xl bg-[#FAF8F5] px-4 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#EE7A44]/40"
            />
            <input
              type="text"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              placeholder="Leaving from (e.g. Delhi)"
              className="w-full rounded-2xl bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]/40"
            />
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    category === c ? "bg-[#141923] text-white" : "bg-[#FAF8F5] text-[#6B7280]"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <input
              type="text"
              value={dates}
              onChange={(e) => setDates(e.target.value)}
              placeholder="Travel dates (e.g. 26–29 Dec)"
              className="w-full rounded-2xl bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]/40"
            />
            <input
              type="number"
              min="0"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Rough budget per person (₹)"
              className="w-full rounded-2xl bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]/40"
            />
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why this trip? (Optional — helps dear ones understand the plan)"
              rows={3}
              className="w-full rounded-2xl bg-[#FAF8F5] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]/40"
            />
          </>
        )}

        {step === 2 && (
          <>
            <div className="flex gap-2">
              <input
                type="text"
                value={searchQuery || destination}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search destination or stay…"
                className="min-w-0 flex-1 rounded-full bg-[#FAF8F5] px-4 py-2.5 text-sm outline-none"
              />
              <button
                type="button"
                disabled={searching}
                onClick={() => void lookupDestination(searchQuery || destination)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#123f42] px-4 py-2 text-xs font-bold text-white"
              >
                {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Search
              </button>
            </div>
            {destCoords && (
              <p className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF6F0] px-3 py-1.5 text-xs font-bold text-[#1D7A56]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Location pinned on map ({destCoords.lat.toFixed(3)}, {destCoords.lng.toFixed(3)})
              </p>
            )}
            <div className="divide-y divide-[#ECEFF3] rounded-2xl bg-[#FAF8F5]">
              {results.map((r) => (
                <button
                  key={r.placeId}
                  type="button"
                  onClick={() => {
                    setDestination(r.name);
                    setDestCoords({ lat: r.latitude, lng: r.longitude });
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-xs hover:bg-[#EAF4F4]"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-[#EE7A44]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold text-[#141923]">{r.name}</span>
                    <span className="block truncate text-[#6B7280]">{r.address || r.city}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 3 && (
          <div className="space-y-2">
            {friends.length === 0 ? (
              <p className="rounded-2xl bg-[#FAF8F5] p-4 text-sm text-[#6B7280]">
                You can add friends to your Circle in Profile anytime and invite them straight into this trip.
              </p>
            ) : (
              friends.map((f) => {
                const sub = f.contactSub!;
                const checked = selectedFriends.includes(sub);
                return (
                  <label
                    key={f.connectionId}
                    className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 text-sm font-semibold transition ${
                      checked ? "border-[#EE7A44] bg-[#FFF4EA]" : "border-[#ECEFF3] bg-[#FAF8F5]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedFriends((prev) =>
                          prev.includes(sub) ? prev.filter((x) => x !== sub) : [...prev, sub]
                        )
                      }
                    />
                    <Users className="h-4 w-4 text-[#123f42]" />
                    {f.displayName}
                  </label>
                );
              })
            )}
          </div>
        )}

        {step === 4 && createdTrip && (
          <div className="space-y-4 rounded-3xl bg-[#EAF4F4] p-5 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#EE7A44] shadow-xs">
              <Heart className="h-7 w-7" />
            </span>
            <p className="text-sm font-medium text-[#141923]">{shareText}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError("");
                  try {
                    const url = await circleReferral(session);
                    if (navigator.share) await navigator.share({ title: createdTrip.title, text: shareText, url });
                    else {
                      await navigator.clipboard.writeText(shareText + "\n" + url);
                      setCopied(true);
                      toast({ message: "Invite copied — ready to send!", tone: "success" });
                    }
                  } catch (err) {
                    if (!(err instanceof DOMException && err.name === "AbortError")) setError("Couldn’t share the invite. Please try again.");
                  } finally { setSaving(false); }
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#123f42] px-5 py-2.5 text-xs font-extrabold text-white"
              >
                <Share2 className="h-3.5 w-3.5" />
                {copied ? "Copied!" : "Share with a dear one"}
              </button>
              <button
                type="button"
                onClick={() => onCreated(createdTrip)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-extrabold text-white"
              >
                <Compass className="h-3.5 w-3.5" />
                Open trip
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Nav */}
      {step < 4 && (
        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-4 py-2 text-xs font-bold text-[#485565] disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          {step < 3 ? (
            <button
              type="button"
              disabled={step === 0 && !destination.trim()}
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-1 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-extrabold text-white disabled:opacity-40"
            >
              Next <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void finishAndCreate()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create trip & share
            </button>
          )}
        </div>
      )}
    </div>
  );
}
