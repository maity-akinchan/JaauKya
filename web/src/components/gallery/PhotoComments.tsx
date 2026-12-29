"use client";

import { Send, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CommunityComment, CommunityThread } from "@jaaukya/shared";
import { createComment, fetchThreadComments } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

export function PhotoComments({
  session,
  post,
  onClose,
  onCount,
}: {
  session: AuthSession;
  post: CommunityThread;
  onClose: () => void;
  onCount: (count: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    void fetchThreadComments(session, post.id)
      .then((result) => {
        if (active) setComments(result.comments);
      })
      .catch((err) => {
        if (active) setLoadError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, post.id, retry]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setSaveError("");
    try {
      const { comment, thread } = await createComment(session, post.id, body.trim());
      setComments((current) => [...current, comment]);
      if (thread) onCount(thread.commentCount);
      setBody("");
    } catch (err) {
      setSaveError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="photo-comments-title"
      className="m-auto max-h-[85dvh] w-[min(92vw,510px)] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/50"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="photo-comments-title" className="text-lg font-extrabold">
            Comments
          </h2>
          <p className="text-sm text-[#505965]">{post.title}</p>
        </div>
        <button
          type="button"
          className="rounded-full bg-[#FAF8F5] p-2"
          onClick={() => dialog.current?.close()}
          aria-label="Close comments"
        >
          <X size={18} />
        </button>
      </div>
      <div aria-busy={loading} className="mt-4 max-h-[44dvh] space-y-2 overflow-y-auto">
        {loading ? (
          <p role="status" className="text-sm text-[#505965]">
            Loading comments…
          </p>
        ) : loadError ? (
          <p role="alert" className="text-sm text-[#8B3D14]">
            {loadError}{" "}
            <button type="button" onClick={() => setRetry((current) => current + 1)} className="font-bold underline">
              Retry
            </button>
          </p>
        ) : comments.length ? (
          comments.map((comment) => (
            <article key={comment.id} className="rounded-xl bg-[#FAF8F5] px-3 py-2.5">
              <p className="text-xs font-extrabold text-[#153C33]">{comment.authorName}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{comment.body}</p>
            </article>
          ))
        ) : (
          <p className="text-sm text-[#505965]">Be the first to comment.</p>
        )}
      </div>
      {saveError && (
        <p role="alert" className="mt-3 text-sm font-bold text-[#8B3D14]">
          {saveError}
        </p>
      )}
      <form onSubmit={send} className="mt-4 flex gap-2">
        <input
          aria-label="Write a comment"
          placeholder="Write a comment…"
          maxLength={600}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          className="min-w-0 grow rounded-full border border-[#EAE4DA] bg-[#FAF8F5] px-4 py-2.5 text-base outline-none focus:border-[#39745E]"
        />
        <button
          type="submit"
          disabled={!body.trim() || busy || loading || Boolean(loadError)}
          aria-label="Post comment"
          className="grid w-11 shrink-0 place-items-center rounded-full bg-[#153C33] text-white disabled:opacity-50"
        >
          <Send size={17} />
        </button>
      </form>
    </dialog>
  );
}
