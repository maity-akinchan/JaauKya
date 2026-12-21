import { apiFetch } from "./api";
import type { AuthSession } from "./auth";

export function appReferral(invite?: string) {
  const configured = process.env.NEXT_PUBLIC_WEB_APP_URL?.trim();
  const origin = configured?.startsWith("https://") ? new URL(configured).origin : window.location.origin;
  const params = new URLSearchParams();
  params.set(invite ? "invite" : "home", invite || "1");
  params.set("ref", crypto.randomUUID());
  return origin + "/share#" + params;
}

export async function circleReferral(session: AuthSession) {
  const response = await apiFetch(session, "/v1/circle/invites", { method: "POST" });
  const { code } = await response.json();
  if (!/^[A-Za-z0-9_-]{24}$/.test(code)) throw new Error("Invalid invite");
  return appReferral(code);
}
