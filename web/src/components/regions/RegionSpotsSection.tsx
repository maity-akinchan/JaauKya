"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { SPOT_CATEGORIES, type IndiaRegion, type Spot, type SpotCategory } from "@jaaukya/shared";
import { Camera, Compass, Copy, Flag, Heart, MapPin, Plus, Star } from "lucide-react";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { DropZone } from "@/components/ui/DropZone";
import { GestureHint } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";
import { createSpot, fetchRegionSpots, rateSpot, toggleSpotHighlight, uploadPhoto } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { buildGoogleMapsUrl } from "@/lib/maps";

export function RegionSpotsSection({
  session,
  region,
  onReportSpot,
}: {
  session: AuthSession;
  region: IndiaRegion;
  onReportSpot: (spotId: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const [selectedCategory, setSelectedCategory] = useState<SpotCategory | "all">("all");
  const [spots, setSpots] = useState<Spot[]>([]);
  const [loadingSpots, setLoadingSpots] = useState(true);
  const [discovering, setDiscovering] = useState(false);
  const [spotsError, setSpotsError] = useState("");
  const [showAddSpot, setShowAddSpot] = useState(false);
  const [spotName, setSpotName] = useState("");
  const [spotCategory, setSpotCategory] = useState<SpotCategory>("cafe");
  const [spotCity, setSpotCity] = useState("");
  const [spotAddress, setSpotAddress] = useState("");
  const [spotSummary, setSpotSummary] = useState("");
  const [spotPhotoPreview, setSpotPhotoPreview] = useState("");
  const [spotMediaId, setSpotMediaId] = useState<string | undefined>(undefined);
  const [uploadingSpotPhoto, setUploadingSpotPhoto] = useState(false);
  const [savingSpot, setSavingSpot] = useState(false);
  const [spotFormError, setSpotFormError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoadingSpots(true);
    setSpotsError("");
    fetchRegionSpots(session, region.code, { category: selectedCategory })
      .then((res) => {
        if (!cancelled) setSpots(res);
      })
      .catch((err) => {
        if (!cancelled) setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      })
      .finally(() => {
        if (!cancelled) setLoadingSpots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, region.code, selectedCategory]);

  async function handleDiscoverNearby() {
    setDiscovering(true);
    setSpotsError("");
    try {
      const found = await fetchRegionSpots(session, region.code, {
        category: selectedCategory,
        discover: true,
        query: region.capital,
      });
      setSpots(found);
    } catch (err) {
      setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    } finally {
      setDiscovering(false);
    }
  }

  async function uploadSpotFile(file: File | undefined) {
    if (!file) return;
    setSpotFormError("");
    setUploadingSpotPhoto(true);
    try {
      const uploaded = await uploadPhoto(session, file, "spot", region.code);
      setSpotPhotoPreview(uploaded.previewUrl);
      setSpotMediaId(uploaded.mediaId);
      toast({ message: "Spot photo ready!", tone: "success" });
    } catch (err) {
      setSpotFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.uploadFailed));
    } finally {
      setUploadingSpotPhoto(false);
    }
  }

  async function handleSpotPhotoPick(e: ChangeEvent<HTMLInputElement>) {
    await uploadSpotFile(e.target.files?.[0]);
  }

  async function handleAddSpot(e: FormEvent) {
    e.preventDefault();
    if (!spotName.trim() || !spotCity.trim() || !spotSummary.trim()) return;
    setSavingSpot(true);
    setSpotFormError("");
    try {
      const created = await createSpot(session, {
        regionCode: region.code,
        name: spotName,
        category: spotCategory,
        city: spotCity,
        address: spotAddress,
        summary: spotSummary,
        mediaIds: spotMediaId ? [spotMediaId] : [],
      });
      setSpots((prev) => [created, ...prev]);
      setShowAddSpot(false);
      setSpotName("");
      setSpotCity("");
      setSpotAddress("");
      setSpotSummary("");
      setSpotPhotoPreview("");
      setSpotMediaId(undefined);
    } catch (err) {
      setSpotFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingSpot(false);
    }
  }

  async function handleRateSpot(spot: Spot, rating: number) {
    setSpotsError("");
    try {
      const updated = await rateSpot(session, spot.id, rating, undefined, spot);
      setSpots((prev) => prev.map((s) => (s.id === spot.id ? updated : s)));
    } catch (err) {
      setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  async function handleToggleHighlight(spot: Spot) {
    setSpotsError("");
    try {
      const res = await toggleSpotHighlight(session, spot.id, spot);
      setSpots((prev) => prev.map((s) => (s.id === spot.id ? res.spot : s)));
    } catch (err) {
      setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  return (
    <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-[#141923]">Places & Categorized Spots</h2>
          <p className="text-xs text-[#6B7280]">
            Hotels, monuments, restaurants, cafes, nature spots, and local markets.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={discovering}
            onClick={handleDiscoverNearby}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4F4] px-4 py-2 text-xs font-bold text-[#141923] hover:bg-[#FCE0CE] disabled:opacity-50"
          >
            <Compass className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
            {discovering ? "Discovering…" : "Discover nearby"}
          </button>
          <button
            type="button"
            onClick={() => setShowAddSpot((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {showAddSpot ? "Close" : "Add a spot"}
          </button>
        </div>
      </div>

      <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory("all")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
            selectedCategory === "all" ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
          }`}
        >
          All
        </button>
        {SPOT_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold capitalize ${
              selectedCategory === cat ? "bg-[#141923] text-white" : "bg-[#F1F3F5] text-[#6B7280]"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {showAddSpot && (
        <DropZone
          onFiles={(files) => void uploadSpotFile(files[0])}
          title="Drop a spot photo here"
          subtitle="JPG, PNG, or WebP"
          disabled={savingSpot || uploadingSpotPhoto}
          className="mt-4 rounded-2xl"
        >
          <form onSubmit={handleAddSpot} className="space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
            <h3 className="text-sm font-extrabold text-[#141923]">Share a spot in {region.name}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="spot-name" className="block text-xs font-bold text-[#6B7280]">
                  Spot name
                </label>
                <input
                  id="spot-name"
                  type="text"
                  required
                  value={spotName}
                  onChange={(e) => setSpotName(e.target.value)}
                  placeholder="e.g. Cafe 1947"
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="spot-category" className="block text-xs font-bold text-[#6B7280]">
                  Category
                </label>
                <select
                  id="spot-category"
                  value={spotCategory}
                  onChange={(e) => setSpotCategory(e.target.value as SpotCategory)}
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none"
                >
                  {SPOT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="spot-city" className="block text-xs font-bold text-[#6B7280]">
                  City / Town
                </label>
                <input
                  id="spot-city"
                  type="text"
                  required
                  value={spotCity}
                  onChange={(e) => setSpotCity(e.target.value)}
                  placeholder={region.capital}
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="spot-address" className="block text-xs font-bold text-[#6B7280]">
                  Area / Landmark (optional)
                </label>
                <input
                  id="spot-address"
                  type="text"
                  value={spotAddress}
                  onChange={(e) => setSpotAddress(e.target.value)}
                  placeholder="Near riverside bridge"
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="spot-summary" className="block text-xs font-bold text-[#6B7280]">
                What makes it great?
              </label>
              <textarea
                id="spot-summary"
                rows={2}
                required
                minLength={3}
                value={spotSummary}
                onChange={(e) => setSpotSummary(e.target.value)}
                placeholder="Share helpful details like seating, timings, or popular dishes."
                className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]">
                <Camera className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                {uploadingSpotPhoto ? "Preparing photo…" : "Add photo (JPG/PNG/WebP)"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleSpotPhotoPick}
                  className="visually-hidden"
                />
              </label>
              {spotPhotoPreview && (
                <img
                  src={spotPhotoPreview}
                  alt="Selected spot preview"
                  className="h-14 w-14 rounded-2xl object-cover shadow-xs"
                />
              )}
            </div>

            {spotFormError && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2 text-xs font-bold text-[#B85C14]">
                {spotFormError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingSpot || uploadingSpotPhoto}
              className="rounded-full bg-[#141923] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {savingSpot ? "Saving spot…" : "Publish spot"}
            </button>
          </form>
        </DropZone>
      )}

      {spotsError && (
        <p role="alert" className="mt-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
          {spotsError}
        </p>
      )}

      {loadingSpots ? (
        <p className="mt-4 text-sm text-[#6B7280]">Loading spots…</p>
      ) : spots.length === 0 ? (
        <p className="mt-4 text-sm text-[#6B7280]">
          No spots in this category yet. Add one or click “Discover nearby”.
        </p>
      ) : (
        <>
          <div className="mt-3">
            <GestureHint
              storageKey="region_spot_context_hint"
              text="Right-click or hold any spot card to open Maps, copy details, or highlight"
            />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {spots.map((spot) => {
              const mapsHref = spot.coordinates
                ? buildGoogleMapsUrl(spot.coordinates)
                : buildGoogleMapsUrl({ query: [spot.name, spot.city, region.name, "India"].join(", ") });
              return (
                <ContextMenuTrigger
                  key={spot.id}
                  title={spot.name}
                  items={[
                    {
                      id: "highlight",
                      label: spot.highlightedByUser ? "Remove highlight" : "Highlight this spot",
                      icon: <Heart size={14} className={spot.highlightedByUser ? "fill-[#EE7A44] text-[#EE7A44]" : ""} />,
                      onSelect: () => void handleToggleHighlight(spot),
                    },
                    {
                      id: "maps",
                      label: "Open in Google Maps",
                      icon: <MapPin size={14} />,
                      onSelect: () => window.open(mapsHref, "_blank", "noopener,noreferrer"),
                    },
                    {
                      id: "copy",
                      label: "Copy spot summary",
                      icon: <Copy size={14} />,
                      onSelect: () => {
                        void navigator.clipboard
                          ?.writeText(`${spot.name} (${spot.category} · ${spot.city}) — ${spot.summary}`)
                          .then(() => toast({ message: "Spot details copied!", tone: "success" }));
                      },
                    },
                    {
                      id: "report",
                      label: "Report for review",
                      icon: <Flag size={14} />,
                      danger: true,
                      onSelect: () => void onReportSpot(spot.id),
                    },
                  ]}
                >
                  <article className="h-full min-w-0 rounded-2xl bg-[#FAF8F5] p-4 transition hover:shadow-xs">
                    {spot.source === "curated" && spot.photoUrls[0] && (
                      <img
                        src={spot.photoUrls[0]}
                        alt={spot.name}
                        loading="lazy"
                        className="mb-4 aspect-[16/9] w-full rounded-xl object-cover"
                      />
                    )}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#EE7A44]">
                          {spot.category}
                        </span>
                        <span className="rounded-full bg-[#EAF4F4] px-2.5 py-0.5 text-[10px] font-bold text-[#141923]">
                          {spot.isCuratedStarter
                            ? "Curated Highlight"
                            : spot.source === "amazon-location"
                              ? "Nearby Place"
                              : "Community"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleHighlight(spot)}
                        aria-pressed={Boolean(spot.highlightedByUser)}
                        aria-label={`Highlight ${spot.name}`}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                          spot.highlightedByUser ? "bg-[#FCE0CE] text-[#B85C14]" : "bg-white text-[#6B7280]"
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${spot.highlightedByUser ? "fill-[#EE7A44] text-[#EE7A44]" : ""}`}
                          aria-hidden="true"
                        />
                        {spot.highlightCount}
                      </button>
                    </div>

                    <h3 className="mt-2 text-base font-extrabold text-[#141923]">{spot.name}</h3>
                    <a
                      target="_blank"
                      rel="noopener noreferrer"
                      href={mapsHref}
                      className="inline-flex items-center gap-1 py-2 text-xs font-bold text-[#145653] hover:underline"
                    >
                      <MapPin size={14} aria-hidden />
                      {spot.coordinates ? "View on map" : "Search Maps"}
                    </a>
                    <p className="text-xs font-semibold text-[#6B7280]">
                      {spot.city}
                      {spot.address ? ` · ${spot.address}` : ""}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">{spot.summary}</p>

                    {spot.photoUrls.length > (spot.source === "curated" ? 1 : 0) && (
                      <div className="mt-3 flex gap-2 overflow-x-auto">
                        {spot.photoUrls.slice(spot.source === "curated" ? 1 : 0).map((url, idx) => (
                          <img
                            key={`${spot.id}-photo-${idx}`}
                            src={url}
                            alt={`${spot.name} photo ${idx + 1}`}
                            className="h-24 w-32 shrink-0 rounded-2xl object-cover"
                          />
                        ))}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-2.5">
                      <span className="text-xs font-bold text-[#141923]">
                        {spot.averageRating > 0
                          ? `${spot.averageRating.toFixed(1)} (${spot.ratingCount})`
                          : "Be first to rate"}
                      </span>
                      <div className="flex items-center gap-1" role="group" aria-label={`Rate ${spot.name}`}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Tooltip key={star} label={`Rate ${star} / 5`} side="top">
                            <button
                              type="button"
                              onClick={() => {
                                void handleRateSpot(spot, star);
                                toast({ message: `Rated ${spot.name} ${star}/5 ★`, tone: "success" });
                              }}
                              aria-label={`Rate ${star} out of 5`}
                              className="rounded-full p-1 transition hover:scale-110 hover:bg-[#FCE0CE]"
                            >
                              <Star
                                className={`h-4 w-4 ${
                                  star <= Math.round(spot.averageRating)
                                    ? "fill-[#F6C84C] text-[#F6C84C]"
                                    : "text-[#D1D5DB]"
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                          </Tooltip>
                        ))}
                        <button
                          type="button"
                          onClick={() => void onReportSpot(spot.id)}
                          className="ml-2 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#6B7280] hover:bg-[#FCE0CE] hover:text-[#B85C14]"
                        >
                          Report
                        </button>
                      </div>
                    </div>
                  </article>
                </ContextMenuTrigger>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
