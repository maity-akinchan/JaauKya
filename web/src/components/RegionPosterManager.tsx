"use client";

import { useEffect, useState } from "react";
import { INDIA_REGIONS, type IndiaRegion } from "@jaaukya/shared";
import { Image as ImageIcon, RotateCcw, Upload } from "lucide-react";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import type { AuthSession } from "@/lib/auth";
import { fetchRegions, updateAdminRegionPoster, uploadPhoto, validateImageFile } from "@/lib/api";

export function RegionPosterManager({
  session,
  onSaved,
}: {
  session: AuthSession;
  onSaved: () => Promise<void>;
}) {
  const [regions, setRegions] = useState<IndiaRegion[]>(() => [...INDIA_REGIONS]);
  const [selectedCode, setSelectedCode] = useState<string>("IN-HP");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void fetchRegions(session)
      .then((res) => {
        if (res.regions.length > 0) setRegions(res.regions);
      })
      .catch(() => {});
  }, [session]);

  const current = regions.find((r) => r.code === selectedCode) ?? regions[0];

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !current) return;
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const uploaded = await uploadPhoto(session, file, "region", current.code);
      await updateAdminRegionPoster(session, current.code, {
        posterMediaId: uploaded.mediaId,
        reason: reason.trim().length >= 3 ? reason.trim() : `Updated custom poster art for ${current.name}`,
      });
      const refreshed = await fetchRegions(session);
      if (refreshed.regions.length > 0) setRegions(refreshed.regions);
      setNotice(`Updated custom poster art for ${current.name}.`);
      setReason("");
      await onSaved();
    } catch (err) {
      setError((err as Error)?.message || "Couldn't upload custom poster right now.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    if (!current || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await updateAdminRegionPoster(session, current.code, {
        posterMediaId: null,
        reason: reason.trim().length >= 3 ? reason.trim() : `Reset poster art for ${current.name} to default`,
      });
      const refreshed = await fetchRegions(session);
      if (refreshed.regions.length > 0) setRegions(refreshed.regions);
      setNotice(`Reset ${current.name} poster to default artwork.`);
      setReason("");
      await onSaved();
    } catch (err) {
      setError((err as Error)?.message || "Couldn't reset poster right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-5 space-y-5 rounded-3xl bg-white p-5 shadow-xs">
      <div>
        <h2 className="flex items-center gap-2 text-base font-extrabold text-[#141923]">
          <ImageIcon className="h-4 w-4 text-[#EE7A44]" />
          State & UT Poster Art (All {regions.length})
        </h2>
        <p className="mt-1 text-xs text-[#6B7280]">
          Configure custom cover artwork for any Indian state or union territory. Updates apply immediately across Explore, Community, and Android.
        </p>
      </div>

      {notice && (
        <div role="status" className="rounded-2xl bg-[#EAF6F0] px-4 py-2.5 text-xs font-bold text-[#1D7A56]">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
          {error}
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-[1fr_1.15fr]">
        <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
          {regions.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => setSelectedCode(r.code)}
              className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                selectedCode === r.code
                  ? "bg-[#141923] text-white"
                  : "bg-[#FAF8F5] text-[#141923] hover:bg-[#FCE0CE]"
              }`}
            >
              <span>{r.name}</span>
              <span className="opacity-70">{r.customPosterUrl ? "Custom" : r.code}</span>
            </button>
          ))}
        </div>

        {current && (
          <div className="space-y-4">
            <RegionVectorArt region={current} variant="banner" className="w-full" />
            <div>
              <p className="text-sm font-extrabold text-[#141923]">
                {current.name} ({current.code})
              </p>
              <p className="text-xs text-[#6B7280]">
                {current.customPosterUrl ? "Custom poster active" : "Using default curated artwork"}
              </p>
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Audit reason (optional)"
              className="w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2.5 text-sm outline-none focus:border-[#EE7A44]"
            />
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:opacity-95">
                <Upload className="h-3.5 w-3.5" />
                {busy ? "Uploading…" : "Upload custom poster"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy}
                  onChange={handleFileSelect}
                  className="sr-only"
                />
              </label>
              {current.customPosterUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReset()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F5] px-4 py-2.5 text-xs font-bold text-[#141923] hover:bg-[#FCE0CE] disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset to default
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
