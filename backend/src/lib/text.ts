import type { PreferredLanguage } from "@jaaukya/shared";

export const DEVANAGARI_RE = /[\u0900-\u097f]/u;
export const BENGALI_RE = /[\u0980-\u09ff]/u;
export const SAFAR_SAATHI_MENTION_RE = /@safar\s*saathi\b/i;

export function detectScriptLanguage(text: string): PreferredLanguage {
  if (BENGALI_RE.test(text)) return "bn-IN";
  if (DEVANAGARI_RE.test(text)) return "hi-IN";
  return "en-IN";
}

export function hasSafarSaathiMention(text: string): boolean {
  return SAFAR_SAATHI_MENTION_RE.test(text);
}

export function stripSafarSaathiMention(text: string): string {
  return text.replace(/@safar\s*saathi\b/gi, "").trim();
}
