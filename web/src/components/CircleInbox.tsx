"use client";
import { useEffect, useState } from "react";
import { normalizeIndianPhone, type CircleConnection } from "@jaaukya/shared";
import { Check, RefreshCw, Search, UserPlus, X } from "lucide-react";
import { apiFetch, fetchCircle } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { GestureHint } from "@/components/ui/GestureHint";
import { SwipeActionRow } from "@/components/ui/SwipeActionRow";

type Match = { userSub: string; displayName: string };
type Activity = {
  handle?: string;
  blocked?: { name: string; peer: string }[];
  requests: { id: string; peer: string; name: string; incoming: boolean }[];
  alerts: { id: string; text: string; createdAt: number }[];
};

const primaryBtn =
  "rounded-full bg-[#123f42] px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50";
const subtleBtn =
  "rounded-full bg-[#FAF8F5] px-3 py-1.5 text-xs font-bold text-[#141923] transition hover:bg-[#FCE0CE] disabled:opacity-50";
const field =
  "min-w-0 flex-1 rounded-2xl border border-[#ECEFF3] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#141923] outline-none focus:border-[#EE7A44]";

async function activity(session: AuthSession, body: Record<string, string>) {
  return (
    await apiFetch(session, "/v1/circle/activity", {
      method: "POST",
      body: JSON.stringify(body),
    })
  ).json();
}

export function CircleInbox({
  session,
  onConnected,
}: {
  session: AuthSession;
  onConnected: (list: CircleConnection[]) => void;
}) {
  const [data, setData] = useState<Activity>();
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [username, setUsername] = useState("");
  const [match, setMatch] = useState<Match & { lookup: string }>();
  const [confirmBlockPeer, setConfirmBlockPeer] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const openUpdates = () => {
      const details = document.querySelector<HTMLDetailsElement>("#updates");
      if (details && location.hash === "#updates") {
        details.open = true;
        details.scrollIntoView();
      }
    };
    openUpdates();
    window.addEventListener("hashchange", openUpdates);
    let active = true;
    const reload = () =>
      activity(session, { action: "list" })
        .then((result) => {
          if (active) setData(result);
        })
        .catch(() => {
          if (active) setNotice("Couldn’t refresh My Circle.");
        });
    void reload();
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("hashchange", openUpdates);
      active = false;
      window.removeEventListener("focus", reload);
    };
  }, [session]);

  async function run(action: string, fields: Record<string, string> = {}) {
    setBusy(true);
    setNotice("");
    try {
      if (action === "find") {
        const number = normalizeIndianPhone(query);
        if (number) {
          setNotice("Phone lookup is paused — search by @username above or share an invitation link.");
          return;
        }
        const lookup = query.trim().replace(/^@/, "").toLowerCase();
        const results: Match[] = (await activity(session, { action, handle: lookup })).matches;
        if (results.length) setMatch({ ...results[0], lookup });
        else setNotice("No matching @username found.");
        return;
      }
      const result = await activity(session, { action, ...fields });
      if (action === "send") {
        setMatch(undefined);
        setQuery("");
        setNotice("Connection request sent.");
      }
      if (action === "claim") setEditing(false);
      if (action === "block") setConfirmBlockPeer(null);
      if (action === "accept") onConnected(await fetchCircle(session));
      setData(action === "list" ? result : await activity(session, { action: "list" }));
    } catch {
      setNotice(
        action === "claim"
          ? "Username unavailable. Try another."
          : "Couldn’t complete that action. Refresh and try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      {/* Header row: Handle + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {data &&
          (data.handle && !editing ? (
            <button
              type="button"
              onClick={() => {
                setUsername(data.handle!);
                setEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4F4] px-3.5 py-1.5 text-xs font-extrabold text-[#123f42] hover:opacity-90"
            >
              <span>@{data.handle}</span>
              <span className="font-semibold text-[#485565]">· Edit</span>
            </button>
          ) : (
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#6B7280]">
              Set your @username
            </span>
          ))}
        <button
          type="button"
          onClick={() => void run("list")}
          className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-3 py-1.5 text-xs font-bold text-[#485565] hover:text-[#141923]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
        </button>
      </div>

      {data && (!data.handle || editing) && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run("claim", { handle: username });
          }}
        >
          <input
            aria-label="Username"
            className={field}
            required
            pattern="[a-z][a-z0-9_]{3,23}"
            title="4–24 letters, digits or underscores. Start with a letter."
            placeholder="Choose a username"
            value={username}
            onChange={(e) => setUsername(e.target.value.toLowerCase())}
          />
          <button className={primaryBtn}>Save</button>
          {editing && (
            <button type="button" className={subtleBtn} onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </form>
      )}

      {/* Find person */}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("find");
        }}
      >
        <input
          aria-label="Find by username"
          required
          className={field}
          placeholder="Add friend or family by @username"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setMatch(undefined);
            setNotice("");
          }}
        />
        <button className={primaryBtn + " inline-flex items-center gap-1.5"}>
          <Search className="h-3.5 w-3.5" aria-hidden="true" /> Find
        </button>
      </form>

      {match && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#EAF6F0] px-4 py-3">
          <span className="truncate text-sm font-bold text-[#141923]">{match.displayName}</span>
          <button
            type="button"
            className={primaryBtn + " inline-flex shrink-0 items-center gap-1.5"}
            onClick={() => void run("send", { target: match.userSub, lookup: match.lookup })}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> Send request
          </button>
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-xl bg-[#FFF4EA] px-3 py-2 text-xs font-bold text-[#B85C14]">
          {notice}
        </p>
      )}

      {/* Pending Requests */}
      {data &&
        [true, false].map((incoming) => {
          const list = data.requests.filter((r) => r.incoming === incoming);
          return (
            list.length > 0 && (
              <div key={String(incoming)} className="space-y-2 rounded-2xl bg-[#FAF8F5] p-3.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[#6B7280]">
                  {incoming ? "Received requests" : "Sent requests"} ({list.length})
                </p>
                {incoming && (
                  <GestureHint
                    storageKey="circle_req_hint"
                    text="Swipe right to accept · Swipe left to decline"
                  />
                )}
                {list.map(({ id, name, peer }, idx) => (
                  <SwipeActionRow
                    key={id}
                    disabled={!incoming}
                    peekHintKey={incoming && idx === 0 ? "circle_req_swipe" : undefined}
                    className="rounded-xl"
                    leftAction={
                      incoming
                        ? {
                            label: "Accept",
                            icon: <Check size={14} />,
                            tone: "emerald",
                            onTrigger: () => void run("accept", { id, peer }),
                          }
                        : undefined
                    }
                    rightAction={
                      incoming
                        ? {
                            label: "Decline",
                            icon: <X size={14} />,
                            tone: "rose",
                            onTrigger: () => void run("decline", { id, peer }),
                          }
                        : undefined
                    }
                  >
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5"
                  >
                    <span className="min-w-0 flex-1 break-all text-sm font-bold text-[#141923]">{name}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {incoming ? (
                        confirmBlockPeer === peer ? (
                          <>
                            <button
                              type="button"
                              className="rounded-full bg-[#C0392B] px-3 py-1 text-xs font-bold text-white"
                              onClick={() => void run("block", { id, peer })}
                            >
                              Confirm block
                            </button>
                            <button
                              type="button"
                              className={subtleBtn}
                              onClick={() => setConfirmBlockPeer(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={primaryBtn}
                              onClick={() => void run("accept", { id, peer })}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className={subtleBtn}
                              onClick={() => void run("decline", { id, peer })}
                            >
                              Decline
                            </button>
                            <button
                              type="button"
                              className="rounded-full px-2.5 py-1 text-xs font-bold text-[#B85C14] hover:bg-[#FCE0CE]"
                              onClick={() => setConfirmBlockPeer(peer)}
                            >
                              Block
                            </button>
                          </>
                        )
                      ) : (
                        <button
                          type="button"
                          className={subtleBtn}
                          onClick={() => void run("cancel", { id, peer })}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                  </SwipeActionRow>
                ))}
              </div>
            )
          );
        })}

      {data?.blocked && data.blocked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {data.blocked.map((b) => (
            <button
              key={b.peer}
              type="button"
              className={subtleBtn}
              onClick={() => void run("unblock", { peer: b.peer })}
            >
              Unblock {b.name}
            </button>
          ))}
        </div>
      )}

      <details id="updates" className="scroll-mt-24 rounded-2xl bg-[#FAF8F5] px-3.5 py-2.5">
        <summary className="cursor-pointer text-xs font-extrabold text-[#141923]">
          Circle updates ({data?.alerts.length ?? 0})
        </summary>
        {!data?.alerts.length ? (
          <p className="mt-2 text-xs text-[#6B7280]">You’re all caught up.</p>
        ) : (
          <div className="mt-2 divide-y divide-[#ECEAE4]">
            {data.alerts.map((a) => (
              <div className="flex items-center justify-between gap-2 py-2 text-xs" key={a.id}>
                <span className="text-[#141923]">
                  {a.text}
                  <small className="block text-[#6B7280]">{new Date(a.createdAt).toLocaleString()}</small>
                </span>
                <button
                  type="button"
                  className={subtleBtn}
                  onClick={() => void run("dismiss", { id: a.id })}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        )}
      </details>
    </fieldset>
  );
}
