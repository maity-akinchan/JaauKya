"use client";

import React, { useState } from "react";
import type { IndiaRegion } from "@jaaukya/shared";

const illustratedRegions = new Set([
  "andhra-pradesh",
  "arunachal-pradesh",
  "assam",
  "bihar",
  "chhattisgarh",
  "goa",
  "gujarat",
  "haryana",
  "himachal-pradesh",
  "jharkhand",
  "karnataka",
  "kerala",
  "madhya-pradesh",
  "maharashtra",
  "manipur",
  "meghalaya",
  "mizoram",
  "nagaland",
  "odisha",
  "punjab",
  "rajasthan",
  "sikkim",
  "tamil-nadu",
  "telangana",
  "tripura",
  "uttar-pradesh",
  "uttarakhand",
  "west-bengal",
  "andaman-and-nicobar-islands",
  "chandigarh",
  "dadra-and-nagar-haveli-and-daman-and-diu",
  "delhi",
  "jammu-and-kashmir",
  "ladakh",
  "lakshadweep",
  "puducherry",
]);

interface RegionVectorArtProps {
  region: IndiaRegion;
  variant?: "circle" | "arch" | "banner";
  className?: string;
  decorative?: boolean;
  /** Optional explicit image override URL (bundled artwork is selected by region) */
  customArtUrl?: string;
}

function MotifLayer({ region }: { region: IndiaRegion }) {
  const { hillBackHex, hillFrontHex, accentHex, sunHex, motif } = region.visualTheme;

  switch (motif) {
    case "himalayan_peaks":
      return (
        <>
          <polygon points="-10,160 58,52 126,160" fill={hillBackHex} />
          <polygon points="62,160 128,42 198,160" fill={hillBackHex} opacity="0.9" />
          <polygon points="58,52 44,76 58,70 72,76" fill="#FFFFFF" opacity="0.92" />
          <polygon points="128,42 112,70 128,64 144,70" fill="#FFFFFF" opacity="0.95" />
          <path d="M0 144 Q55 112 110 138 T200 132 L200 200 L0 200 Z" fill={hillFrontHex} />
          <polygon points="28,148 36,120 44,148" fill={accentHex} />
          <polygon points="154,146 164,114 174,146" fill={accentHex} />
        </>
      );

    case "coastal_palms":
      return (
        <>
          <path d="M0 132 Q100 124 200 134 L200 200 L0 200 Z" fill={hillBackHex} />
          <path d="M0 152 Q90 142 200 158 L200 200 L0 200 Z" fill={hillFrontHex} />
          <path d="M46 154 Q52 108 62 78" stroke={accentHex} strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M62 78 Q38 72 28 86 M62 78 Q46 58 34 64 M62 78 Q82 64 94 78 M62 78 Q84 82 90 96" stroke={hillFrontHex} strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M148 158 Q144 120 138 96" stroke={accentHex} strokeWidth="4.5" fill="none" strokeLinecap="round" />
          <path d="M138 96 Q118 90 112 102 M138 96 Q156 88 166 98 M138 96 Q156 104 160 114" stroke={hillFrontHex} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      );

    case "royal_fort":
      return (
        <>
          <path d="M0 136 Q90 104 200 132 L200 200 L0 200 Z" fill={hillBackHex} />
          <rect x="44" y="88" width="112" height="62" rx="4" fill={accentHex} />
          <path d="M44 88 h14 v-10 h14 v10 h14 v-10 h14 v10 h14 v-10 h14 v10 h14 v-10 h14 v10" fill={accentHex} />
          <path d="M86 150 v-28 a14 14 0 0 1 28 0 v28 z" fill={sunHex} opacity="0.9" />
          <path d="M0 148 Q95 136 200 150 L200 200 L0 200 Z" fill={hillFrontHex} />
        </>
      );

    case "tea_hills":
      return (
        <>
          <path d="M-10 124 Q55 88 125 118 T210 112 L210 200 L-10 200 Z" fill={hillBackHex} />
          <path d="M-10 142 Q65 114 135 142 T210 136 L210 200 L-10 200 Z" fill={hillFrontHex} />
          <path d="M12 158 Q75 136 145 156 T205 150" stroke={accentHex} strokeWidth="4" fill="none" opacity="0.65" />
          <path d="M0 174 Q75 154 148 172 T205 168" stroke="#FFFFFF" strokeWidth="2.5" fill="none" opacity="0.35" />
        </>
      );

    case "backwaters":
      return (
        <>
          <path d="M0 124 Q100 116 200 124 L200 200 L0 200 Z" fill={hillBackHex} />
          <path d="M0 138 Q100 132 200 140 L200 200 L0 200 Z" fill={hillFrontHex} opacity="0.45" />
          <path d="M56 146 Q100 160 144 146 L136 156 L64 156 Z" fill={accentHex} />
          <path d="M74 146 Q100 124 126 146 Z" fill={sunHex} />
          <path d="M24 170 Q68 164 106 170 T184 170" stroke="#FFFFFF" strokeWidth="2.5" fill="none" opacity="0.6" strokeLinecap="round" />
        </>
      );

    case "river_ghat":
      return (
        <>
          <path d="M0 128 L200 128 L200 200 L0 200 Z" fill={hillBackHex} />
          <rect x="38" y="88" width="26" height="44" fill={accentHex} />
          <polygon points="35,88 51,64 67,88" fill={accentHex} />
          <rect x="86" y="80" width="32" height="52" fill={hillFrontHex} />
          <polygon points="82,80 102,54 122,80" fill={accentHex} />
          <rect x="138" y="94" width="24" height="38" fill={accentHex} opacity="0.85" />
          <rect x="0" y="132" width="200" height="10" fill="#FFFFFF" opacity="0.55" />
          <rect x="0" y="146" width="200" height="54" fill={hillFrontHex} opacity="0.8" />
        </>
      );

    case "island_lagoon":
      return (
        <>
          <path d="M0 130 Q100 122 200 130 L200 200 L0 200 Z" fill={hillBackHex} />
          <ellipse cx="100" cy="152" rx="74" ry="18" fill={hillFrontHex} />
          <path d="M114 148 Q122 114 132 90" stroke={accentHex} strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M132 90 Q114 84 108 94 M132 90 Q148 82 158 92" stroke={hillFrontHex} strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <path d="M32 174 Q82 168 124 174" stroke="#FFFFFF" strokeWidth="2.5" fill="none" opacity="0.7" strokeLinecap="round" />
        </>
      );

    case "plateau_falls":
      return (
        <>
          <path d="M0 96 L82 96 L94 144 L200 144 L200 200 L0 200 Z" fill={hillBackHex} />
          <path d="M84 96 L112 96 L118 170 L78 170 Z" fill="#FFFFFF" opacity="0.85" />
          <path d="M0 146 Q68 134 128 152 T200 146 L200 200 L0 200 Z" fill={hillFrontHex} />
          <circle cx="98" cy="166" r="14" fill={accentHex} opacity="0.35" />
        </>
      );

    case "heritage_arch":
      return (
        <>
          <path d="M0 142 Q100 118 200 142 L200 200 L0 200 Z" fill={hillBackHex} />
          <rect x="48" y="82" width="104" height="70" rx="6" fill={accentHex} />
          <path d="M76 152 v-34 a24 24 0 0 1 48 0 v34 z" fill="#FFFFFF" opacity="0.88" />
          <path d="M88 82 a12 12 0 0 1 24 0 z" fill={sunHex} />
          <path d="M0 152 Q100 142 200 154 L200 200 L0 200 Z" fill={hillFrontHex} />
        </>
      );

    case "meadow_valley":
    default:
      return (
        <>
          <path d="M0 126 Q55 96 115 122 T200 114 L200 200 L0 200 Z" fill={hillBackHex} />
          <path d="M0 146 Q72 118 144 144 T200 138 L200 200 L0 200 Z" fill={hillFrontHex} />
          <circle cx="46" cy="148" r="10" fill={accentHex} />
          <circle cx="152" cy="144" r="12" fill={accentHex} opacity="0.85" />
        </>
      );
  }
}

export function RegionVectorArt({
  region,
  variant = "circle",
  className = "",
  decorative = true,
  customArtUrl,
}: RegionVectorArtProps) {
  const [failedSrc, setFailedSrc] = useState<string>();

  const shapeClass =
    variant === "circle"
      ? "rounded-full border-4 border-white shadow-sm aspect-square"
      : variant === "arch"
        ? "rounded-t-full rounded-b-3xl border-4 border-white shadow-sm aspect-[4/5]"
        : "rounded-[28px] border-2 border-white shadow-sm aspect-[16/9]";

  const effectiveCustomUrl = customArtUrl ?? region.customPosterUrl ?? undefined;
  const overrideSrc = effectiveCustomUrl ?? (illustratedRegions.has(region.slug)
    ? `/regions/${region.slug}.webp`
    : undefined);
  const showIllustration = overrideSrc && failedSrc !== overrideSrc;
  const thumbnail = !effectiveCustomUrl && overrideSrc && variant === "circle"
    ? `/regions/${region.slug}-thumb.webp`
    : undefined;

  return (
    <div
      className={`relative overflow-hidden ${shapeClass} ${className}`}
      style={{ backgroundColor: region.visualTheme.skyHex }}
    >
      {!showIllustration && <svg
        viewBox="0 0 200 200"
        preserveAspectRatio="xMidYMid slice"
        className="block h-full w-full"
        role={decorative ? undefined : "img"}
        aria-hidden={decorative ? "true" : undefined}
        aria-label={decorative ? undefined : `${region.name} scenic illustration`}
      >
        {!decorative && <title>{region.name} scenic illustration</title>}
        <rect width="200" height="200" fill={region.visualTheme.skyHex} />
        <circle cx="146" cy="52" r="22" fill={region.visualTheme.sunHex} opacity="0.95" />
        <circle cx="146" cy="52" r="30" fill={region.visualTheme.sunHex} opacity="0.22" />
        <ellipse cx="52" cy="46" rx="22" ry="8" fill="#FFFFFF" opacity="0.55" />
        <ellipse cx="68" cy="42" rx="14" ry="7" fill="#FFFFFF" opacity="0.6" />
        <MotifLayer region={region} />
      </svg>}

      {showIllustration && (
        <img
          src={overrideSrc}
          srcSet={thumbnail ? `${thumbnail} 384w, ${overrideSrc} 960w` : undefined}
          sizes={thumbnail ? "(max-width: 639px) 144px, 192px" : undefined}
          alt={decorative ? "" : region.name}
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(overrideSrc)}
        />
      )}
    </div>
  );
}
