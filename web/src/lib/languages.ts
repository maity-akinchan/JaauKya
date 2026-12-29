import type { PreferredLanguage } from "@jaaukya/shared";

export const GUIDE_LANGUAGES: ReadonlyArray<{
  code: PreferredLanguage;
  label: string;
  shortLabel: string;
}> = [
  { code: "en-IN", label: "English", shortLabel: "English" },
  { code: "hi-IN", label: "हिन्दी (Hindi)", shortLabel: "हिन्दी" },
  { code: "bn-IN", label: "বাংলা (Bengali)", shortLabel: "বাংলা" },
  { code: "hinglish", label: "Hinglish", shortLabel: "Hinglish" },
];

export const LANGUAGE_LABELS: Record<PreferredLanguage, string> = {
  "en-IN": "English",
  "hi-IN": "हिन्दी",
  "bn-IN": "বাংলা",
  hinglish: "Hinglish",
};
