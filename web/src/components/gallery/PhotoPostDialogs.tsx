"use client";

import { MapPinned, Trash2, X } from "lucide-react";
import type { FormEvent } from "react";
import type { CommunityThread } from "@jaaukya/shared";

export const VISIBILITY_LABEL = {
  public: "Public",
  friends: "Friends",
  close_friends: "Close friends",
  private: "Only me",
} as const;

export function PhotoDetailsDialog({
  post,
  setDialogRef,
  onClose,
}: {
  post: CommunityThread;
  setDialogRef: (el: HTMLDialogElement | null) => void;
  onClose: () => void;
}) {
  return (
    <dialog
      ref={setDialogRef}
      aria-label={post.title}
      className="m-auto max-h-[85dvh] w-[min(92vw,510px)] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/50"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl font-extrabold">{post.title}</h2>
        <button type="button" className="rounded-full bg-[#FAF8F5] p-2" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm">{post.body}</p>
      {Boolean(post.taggedNames?.length) && (
        <p className="mt-3 text-sm font-bold text-[#39745E]">Collaborators: {post.taggedNames?.join(", ")}</p>
      )}
      {post.tripSummary && (
        <section className="mt-4 rounded-2xl bg-[#E8F0E9] p-4">
          <h3 className="flex items-center gap-2 text-base font-extrabold">
            <MapPinned size={18} aria-hidden="true" />
            {post.tripSummary.destination}
          </h3>
          <p className="mt-1 text-sm">
            {post.tripSummary.nights} {post.tripSummary.nights === 1 ? "night" : "nights"}
          </p>
          {post.tripSummary.stops.length > 0 && (
            <ul className="mt-3 space-y-2 text-sm">
              {post.tripSummary.stops.map((stop, index) => (
                <li key={index}>
                  <span className="font-extrabold">Day {stop.day}</span> · {stop.title}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </dialog>
  );
}

export function PhotoManageDialog({
  setDialogRef,
  onClose,
  editTitle,
  setEditTitle,
  editBody,
  setEditBody,
  editVis,
  setEditVis,
  editError,
  savingEdit,
  onSave,
  onDelete,
}: {
  setDialogRef: (el: HTMLDialogElement | null) => void;
  onClose: () => void;
  editTitle: string;
  setEditTitle: (v: string) => void;
  editBody: string;
  setEditBody: (v: string) => void;
  editVis: NonNullable<CommunityThread["visibility"]>;
  setEditVis: (v: NonNullable<CommunityThread["visibility"]>) => void;
  editError: string;
  savingEdit: boolean;
  onSave: (e: FormEvent) => void;
  onDelete: () => void;
}) {
  return (
    <dialog
      ref={setDialogRef}
      aria-label="Manage story"
      className="m-auto w-[min(92vw,480px)] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-extrabold">Manage story</h2>
        <button type="button" onClick={onClose} className="rounded-full bg-[#FAF8F5] p-2">
          <X size={18} />
        </button>
      </div>
      <form onSubmit={onSave} className="mt-4 space-y-3">
        <label className="block text-xs font-bold text-[#505965]">
          Title / Place
          <input
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            minLength={3}
            maxLength={140}
            required
            className="mt-1 w-full rounded-xl border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-xs font-bold text-[#505965]">
          Caption
          <textarea
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
            minLength={3}
            maxLength={1500}
            rows={3}
            required
            className="mt-1 w-full rounded-xl border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-xs font-bold text-[#505965]">
          Visibility
          <select
            value={editVis}
            onChange={(e) => setEditVis(e.target.value as NonNullable<CommunityThread["visibility"]>)}
            className="mt-1 w-full rounded-xl border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-sm"
          >
            {Object.entries(VISIBILITY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {editError && <p className="text-xs font-bold text-red-700">{editError}</p>}
        <div className="flex items-center justify-between gap-2 pt-2">
          <button
            type="button"
            disabled={savingEdit}
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-4 py-2 text-xs font-extrabold text-red-700 hover:bg-red-100"
          >
            <Trash2 size={14} /> Delete
          </button>
          <button
            type="submit"
            disabled={savingEdit}
            className="rounded-full bg-[#153C33] px-5 py-2 text-xs font-extrabold text-white disabled:opacity-50"
          >
            {savingEdit ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
