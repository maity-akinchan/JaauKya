"use client";
import { useEffect, useState } from "react";
import { normalizeIndianPhone, type CircleConnection } from "@jaaukya/shared";
import { apiFetch, fetchCircle } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";

type Match = { userSub: string; displayName: string };
type Activity = {
  handle?: string;
  requests: { id: string; peer: string; name: string; incoming: boolean }[];
  alerts: { id: string; text: string; createdAt: number }[];
};
const button =
  "rounded-full bg-[#123f42] px-4 py-2 text-xs font-bold text-white disabled:opacity-50";
const field = "min-w-0 flex-1 rounded-xl bg-white px-3 py-2 text-sm";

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
  const [username, setUsername] = useState("");
  const [match, setMatch] = useState<Match & { lookup: string }>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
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
        let lookup = query.trim().replace(/^@/, "").toLowerCase();
        let results: Match[];
        if (number) {
          const digest = await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode("jaaukya-in-v1:" + number),
          );
          lookup = Array.from(new Uint8Array(digest), (b) =>
            b.toString(16).padStart(2, "0"),
          ).join("");
          results = (
            await (
              await apiFetch(session, "/v1/circle/contacts/match", {
                method: "POST",
                body: JSON.stringify({ hashes: [lookup] }),
              })
            ).json()
          ).matches;
        } else
          results = (await activity(session, { action, handle: lookup }))
            .matches;
        if (results.length) setMatch({ ...results[0], lookup });
        else setNotice("No matching account.");
        return;
      }
      const result = await activity(session, { action, ...fields });
      if (action === "send") {
        setMatch(undefined);
        setQuery("");
        setNotice("Request sent");
      }
      if (action === "accept") onConnected(await fetchCircle(session));
      setData(
        action === "list"
          ? result
          : await activity(session, { action: "list" }),
      );
    } catch {
      setNotice(
        action === "claim"
          ? "Username unavailable. Try another."
          : "Couldn’t complete that action. Refresh and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      {data &&
        (data.handle ? (
          <strong>@{data.handle}</strong>
        ) : (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run("claim", { handle: username });
            }}
          >
            <input
              aria-label="Permanent username"
              className={field}
              required
              pattern="[a-z][a-z0-9_]{3,23}"
              title="4–24 letters, digits or underscores. Start with a letter."
              placeholder="Permanent username"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
            />
            <button className={button}>Claim username</button>
          </form>
        ))}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run("find");
        }}
      >
        <input
          aria-label="Find by mobile number or username"
          required
          className={field}
          placeholder="Mobile number or @username"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setMatch(undefined);
            setNotice("");
          }}
        />
        <button className={button}>Find person</button>
      </form>
      {match && (
        <button
          className={button}
          onClick={() =>
            void run("send", { target: match.userSub, lookup: match.lookup })
          }
        >
          Send request to {match.displayName}
        </button>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {data &&
        [true, false].map((incoming) => {
          const list = data.requests.filter((r) => r.incoming === incoming);
          return (
            list.length > 0 && (
              <div key={String(incoming)}>
                <strong>
                  {incoming ? "Received" : "Sent"} · {list.length}
                </strong>
                {list.map(({ id, name, peer }) => (
                  <div
                    key={id}
                    className="flex flex-wrap items-center gap-2 py-2"
                  >
                    <span className="flex-1 break-all">{name}</span>
                    {(incoming ? ["accept", "decline"] : ["cancel"]).map(
                      (action) => (
                        <button
                          key={action}
                          className={button + " capitalize"}
                          onClick={() => void run(action, { id, peer })}
                        >
                          {action}
                        </button>
                      ),
                    )}
                  </div>
                ))}
              </div>
            )
          );
        })}
      <button
        className="float-right text-sm font-bold"
        onClick={() => void run("list")}
      >
        Refresh
      </button>
      <details>
        <summary className="cursor-pointer font-bold">
          Updates ({data?.alerts.length ?? 0})
        </summary>
        {data?.alerts.map((a) => (
          <div
            className="flex items-center justify-between gap-2 py-2 text-sm"
            key={a.id}
          >
            <span>
              {a.text}
              <small className="block">
                {new Date(a.createdAt).toLocaleString()}
              </small>
            </span>
            <button onClick={() => void run("dismiss", { id: a.id })}>
              Dismiss
            </button>
          </div>
        ))}
      </details>
    </fieldset>
  );
}
