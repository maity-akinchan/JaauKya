"use client";

import { draftPlanEdit } from "@jaaukya/shared";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { CircleConnection, Trip, Version } from "@jaaukya/shared";
import { acceptFamilyRequest, fetchCircle, fetchProposalHistory, publishProposal, revokeProposal } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { ApiClientError, CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

const inputClass = "mt-1 w-full rounded-xl bg-[#F1F3F5] px-3 py-2 text-sm text-[#141923]";
const linkClass = "font-bold text-[#9F4B19] underline";

export function FamilyProposals({
  session,
  trip,
  refreshTrip,
}: {
  session: AuthSession;
  trip: Trip;
  refreshTrip: () => Promise<void>;
}) {
  const [accepting, setAccepting] = useState(false);
  const [circle, setCircle] = useState<CircleConnection[] | null>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [circleError, setCircleError] = useState("");
  const [restricted, setRestricted] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [circleRefresh, setCircleRefresh] = useState(0);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [recipientId, setRecipientId] = useState("");
  const [note, setNote] = useState("");
  const [promise, setPromise] = useState("");
  const [names, setNames] = useState(false);
  const [costs, setCosts] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [publishedMessage, setPublishedMessage] = useState("");
  const [needsReview, setNeedsReview] = useState(false);
  const [refreshingTrip, setRefreshingTrip] = useState(false);
  const [revokingVersion, setRevokingVersion] = useState<number | null>(null);
  const [confirmRevokeVersion, setConfirmRevokeVersion] = useState<number | null>(null);
  const [revokeError, setRevokeError] = useState("");
  const [revokeMessage, setRevokeMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    setCircleError("");
    fetchCircle(session)
      .then((contacts) => {
        if (!cancelled) setCircle(contacts);
      })
      .catch((err) => {
        if (!cancelled) setCircleError(toConsumerErrorMessage(err));
      });
    return () => { cancelled = true; };
  }, [session, circleRefresh]);

  useEffect(() => {
    let cancelled = false;
    setRestricted(false);
    setHistoryError("");
    fetchProposalHistory(session, trip.id)
      .then((history) => {
        if (!cancelled) setVersions(history);
      })
      .catch((err) => {
        if (!cancelled && err instanceof ApiClientError && err.statusCode === 403) setRestricted(true);
        else if (!cancelled) setHistoryError(toConsumerErrorMessage(err));
      });
    return () => { cancelled = true; };
  }, [session, trip.id, historyRefresh]);

  const recipients = (circle ?? []).filter(
    (contact) => contact.status === "active" && contact.contactSub && contact.contactSub !== session.sub
  );
  const recipient = recipients.find((contact) => contact.connectionId === recipientId);

  async function handlePublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recipient?.contactSub || publishing || needsReview) return;
    setPublishing(true);
    setPublishError("");
    setPublishedMessage("");
    try {
      const version = await publishProposal(session, trip.id, {
        expectedRevision: trip.revision,
        recipient: recipient.displayName,
        recipientSub: recipient.contactSub,
        note: note.trim(),
        promise: promise.trim(),
        names,
        costs,
      });
      setVersions((history) => [version, ...(history ?? []).filter((item) => item.number !== version.number)]);
      setHistoryRefresh((value) => value + 1);
      setPublishedMessage(`Version ${version.number} shared with ${version.recipient}.`);
      setNote("");
      setPromise("");
    } catch (err) {
      setPublishError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
      if (err instanceof ApiClientError && err.code === "REVISION_CONFLICT") {
        setNeedsReview(true);
      }
    } finally {
      setPublishing(false);
    }
  }

  async function reviewLatestTrip() {
    setRefreshingTrip(true);
    try {
      await refreshTrip();
      setNeedsReview(false);
      setPublishError("");
      setPublishedMessage("The latest trip plan is loaded. Review it before publishing.");
    } catch (err) {
      setPublishError(toConsumerErrorMessage(err));
    } finally {
      setRefreshingTrip(false);
    }
  }

  async function handleRevoke(version: Version) {
    if (revokingVersion !== null) return;
    setRevokingVersion(version.number);
    setConfirmRevokeVersion(null);
    setRevokeError("");
    setRevokeMessage("");
    try {
      await revokeProposal(session, trip.id, version.number);
      setVersions((history) => history?.map((item) => item.number === version.number ? { ...item, revoked: true } : item) ?? null);
      setHistoryRefresh((value) => value + 1);
      setRevokeMessage(`Version ${version.number} was revoked.`);
    } catch (err) {
      setRevokeError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setRevokingVersion(null);
    }
  }

  if (restricted) return <p className="mt-4 text-sm text-[#485565]">The organiser manages family sharing for this trip.</p>;
  return (
    <section aria-labelledby="family-proposals-title" className="mt-5 rounded-[22px] bg-white p-4 shadow-xs [overflow-wrap:anywhere]">
      <h2 id="family-proposals-title" className="text-base font-extrabold text-[#141923]">Share with family</h2>
      <p className="mt-1 text-xs text-[#6B7280]">Choose who can see this plan and which details to share.</p>

      {circleError ? (
        <p role="alert" className="mt-3 text-xs text-[#B85C14]">
          {circleError}{" "}
          <button type="button" className={linkClass} onClick={() => setCircleRefresh((value) => value + 1)}>
            Try again
          </button>
        </p>
      ) : !circle ? (
        <p className="mt-3 text-xs text-[#6B7280]">Loading circle contacts…</p>
      ) : recipients.length === 0 ? (
        <p className="mt-3 text-xs text-[#6B7280]">
          Connect with a reviewer in{" "}
          <Link href="/profile#circle" className={linkClass}>My Circle</Link> first.
        </p>
      ) : (
        <form onSubmit={handlePublish} className="mt-3 space-y-3 text-xs font-bold text-[#374151]">
          <label className="block">
            Recipient
            <select required value={recipientId} onChange={(event) => setRecipientId(event.target.value)} className={inputClass}>
              <option value="">Choose a circle contact</option>
              {recipients.map((contact) => (
                <option key={contact.connectionId} value={contact.connectionId}>
                  {contact.displayName} ({contact.relation}){contact.email ? ` · ${contact.email}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Message (optional)
            <textarea rows={2} maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} className={inputClass} />
          </label>
          <label className="block">
            When will you check in? (optional)
            <input type="text" maxLength={200} value={promise} onChange={(event) => setPromise(event.target.value)} className={inputClass} />
          </label>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={names} onChange={(event) => setNames(event.target.checked)} />
              Include consenting travelers’ names
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={costs} onChange={(event) => setCosts(event.target.checked)} />
              Include costs and check answers
            </label>
          </div>
          <p className="text-sm">Reviewers can see past and new check-ins and any locations shared with the trip.</p>
          <button
            type="submit"
            disabled={!recipient || publishing || needsReview}
            className="rounded-full bg-[#141923] px-4 py-2.5 font-bold text-white disabled:opacity-50"
          >
            {publishing ? "Sharing…" : "Share with family"}
          </button>
          {publishError && <p role="alert" className="text-[#B85C14]">{publishError}</p>}
          {needsReview && (
            <button type="button" disabled={refreshingTrip} onClick={reviewLatestTrip} className={linkClass}>
              {refreshingTrip ? "Loading latest plan…" : "Load latest plan"}
            </button>
          )}
          {publishedMessage && <p role="status" className="text-[#1D7A56]">{publishedMessage}</p>}
        </form>
      )}

      <div className="mt-5 border-t border-[#F3F4F6] pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#141923]">Proposal history</h3>
          <button type="button" className={`text-xs ${linkClass}`} onClick={() => setHistoryRefresh((value) => value + 1)}>
            Refresh history
          </button>
        </div>
        {historyError && <p role="alert" className="mt-2 text-xs text-[#B85C14]">{historyError}</p>}
        {revokeError && <p role="alert" className="mt-2 text-xs text-[#B85C14]">{revokeError}</p>}
        {revokeMessage && <p role="status" className="mt-2 text-xs text-[#1D7A56]">{revokeMessage}</p>}
        {!versions && !historyError && <p className="mt-2 text-xs text-[#6B7280]">Loading proposals…</p>}
        {versions?.length === 0 && <p className="mt-2 text-xs text-[#6B7280]">No proposals published yet.</p>}
        <div className="mt-2 space-y-2">
          {versions?.slice().sort((a, b) => b.number - a.number).map((version) => {
            const approved = version.feedback.some((f) => f.action === "Looks good");
            return (
            <details key={version.number} className="rounded-2xl bg-[#FAF8F5] p-3 text-xs">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-bold text-[#141923]">
                <span>
                  v{version.number} · {version.recipient} · {version.date}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      version.revoked
                        ? "bg-[#F1F3F5] text-[#6B7280]"
                        : approved
                          ? "bg-[#EAF6F0] text-[#1D7A56]"
                          : "bg-[#FFF4EA] text-[#B85C14]"
                    }`}
                  >
                    {version.revoked ? "Revoked" : approved ? "Approved" : "Active"}
                  </span>
                  <span className="text-[11px] font-semibold text-[#6B7280]">
                    {version.feedback.length} {version.feedback.length === 1 ? "note" : "notes"}
                  </span>
                </span>
              </summary>
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <Link href={`/trips/${encodeURIComponent(trip.id)}?v=${version.number}&mode=shared`} className={linkClass}>
                  View published plan
                </Link>
                {!version.revoked &&
                  (confirmRevokeVersion === version.number ? (
                    <span className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={revokingVersion !== null}
                        onClick={() => void handleRevoke(version)}
                        className="rounded-full bg-[#C0392B] px-3 py-1 font-bold text-white disabled:opacity-50"
                      >
                        {revokingVersion === version.number ? "Stopping…" : "Confirm stop"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeVersion(null)}
                        className="font-bold text-[#6B7280]"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={revokingVersion !== null}
                      onClick={() => setConfirmRevokeVersion(version.number)}
                      className={`${linkClass} disabled:opacity-50`}
                    >
                      Stop sharing
                    </button>
                  ))}
              </div>
              {version.feedback.length === 0 ? (
                <p className="mt-2 text-[#6B7280]">No feedback yet.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {version.feedback.map((feedback, index) => (
                    <li key={feedback.id ?? index} className="rounded-lg bg-white p-2">
                      <p className="font-bold text-[#141923]">{feedback.authorName || "Reviewer"} · {feedback.action} · {feedback.item}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[#374151]">{feedback.text}</p>
                      <p className="mt-1 text-[#6B7280]">{feedback.date}</p>
                      {!version.revoked && feedback.id && ["Ask", "Change"].includes(feedback.action) && (
                        trip.tasks.some(task => task.id === `family-${version.number}-${feedback.id}`)
                          ? <p className="mt-2 font-bold text-[#1D7A56]">Added to checklist</p>
                          : <details className="mt-2">
                              <summary className="cursor-pointer font-bold">Review request</summary>
                              {feedback.action === "Change" && (() => {
                                const edit = draftPlanEdit(trip, feedback.item, feedback.text);
                                return edit && <p className="mt-2 text-[#6B7280]">
                                  Current draft: {edit.before || "Unset"} · Requested: {edit.value}
                                </p>;
                              })()}
                              <form onSubmit={async event => {
                                event.preventDefault();
                                const question = String(new FormData(event.currentTarget).get("question")).trim();
                                if (!question || accepting || !feedback.id) return;
                                setAccepting(true);
                                setHistoryError("");
                                try {
                                  const submitter = (event.nativeEvent as SubmitEvent).submitter;
                                  const apply = submitter?.getAttribute("value") === "apply";
                                  await acceptFamilyRequest(session, trip, version.number, feedback.id, question, feedback.item, apply);
                                  await refreshTrip();
                                } catch (err) {
                                  setHistoryError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
                                  setNeedsReview(true);
                                } finally { setAccepting(false); }
                              }}>
                                <label>Check wording or new value
                                  <textarea name="question" className={inputClass} defaultValue={feedback.text}
                                    required maxLength={240} rows={3} />
                                </label>
                                <div className="flex flex-wrap gap-3">
                                  <button disabled={accepting} className={linkClass}>Add to checklist</button>
                                  {feedback.action === "Change" && draftPlanEdit(trip, feedback.item, feedback.text) && (
                                    <button type="submit" value="apply" disabled={accepting} className={linkClass}>Apply to draft</button>
                                  )}
                                </div>
                              </form>
                            </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </details>
            );
          })}
        </div>
      </div>
    </section>
  );
}
