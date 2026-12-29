"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { extractChatTags, type ChatReactionKey } from "@jaaukya/shared";
import { Copy, Mic, Paperclip, Quote, Send, Square } from "lucide-react";
import {
  ChatMediaPreview,
  EmbeddedLinksPreview,
  MessageReactionsBar,
  MessageTagsRow,
  TagAutocompleteStrip,
  useRotatingChatTip,
} from "@/components/ChatRichParts";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { DropZone } from "@/components/ui/DropZone";
import { GestureHint } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";
import { useVoiceNoteRecorder } from "@/hooks/useVoiceNoteRecorder";
import { apiFetch, uploadChatAttachment } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { ChatAvatar } from "./ChatAvatar";
import {
  CHAT_THEME_COLORS,
  MESSAGE_BUTTON_CLASS,
  MESSAGE_FIELD_CLASS,
  MESSAGE_PANEL_CLASS,
  type SocialMessage,
  type SocialRoom,
} from "./types";

const DM_REACTIONS: ReadonlyArray<{ key: ChatReactionKey; emoji: string; label: string }> = [
  { key: "up", emoji: "👍", label: "Thumbs up" },
  { key: "down", emoji: "👎", label: "Thumbs down" },
  { key: "heart", emoji: "❤️", label: "Heart" },
  { key: "celebrate", emoji: "🎉", label: "Celebrate" },
];

export function SocialRoomView({
  session,
  room,
  messages,
  setMessages,
  typing,
  seen,
  busy,
  onPost,
  onBlockPerson,
  onError,
}: {
  session: AuthSession;
  room: SocialRoom;
  messages: SocialMessage[];
  setMessages: React.Dispatch<React.SetStateAction<SocialMessage[]>>;
  typing: string;
  seen: string;
  busy: boolean;
  onPost: (body: { action?: string; text?: string; [key: string]: unknown }) => Promise<boolean>;
  onBlockPerson: (peer: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const { toast } = useToast();
  const joined = room.status === "joined" || room.status === "owner";
  const storageKey = `jk-chat-${session.sub}-${room.id}`;
  const [tone, setTone] = useState("Mint");
  const [signals, setSignals] = useState(true);
  const [dmDraft, setDmDraft] = useState("");
  const [dmUploading, setDmUploading] = useState(false);
  const [dmViewOnce, setDmViewOnce] = useState(false);
  const dmFileInputRef = useRef<HTMLInputElement>(null);
  const lastPulse = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const chatTip = useRotatingChatTip(room.id);

  const { recordingVoice: dmRecording, toggleRecording: toggleDmRecording } = useVoiceNoteRecorder({
    busy: dmUploading || busy,
    onError,
    onRecorded: async (file) => {
      setDmUploading(true);
      onError("");
      try {
        const uploaded = await uploadChatAttachment(session, file, file.name, file.type, "social", room.id);
        await onPost({
          action: "message",
          text: "Voice message",
          mediaId: uploaded.mediaId,
          mediaType: "audio",
        });
      } catch (err) {
        onError(err instanceof Error ? err.message : "Couldn’t send voice note.");
      } finally {
        setDmUploading(false);
      }
    },
  });

  useEffect(() => {
    lastPulse.current = 0;
    try {
      setTone(localStorage.getItem(`${storageKey}-tone`) || "Mint");
      setSignals(localStorage.getItem(`${storageKey}-signals`) !== "off");
    } catch {
      setTone("Mint");
      setSignals(false);
    }
  }, [storageKey]);

  const latest = messages.at(-1);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [latest?.id]);

  useEffect(() => {
    if (!joined || !latest || !signals || latest.authorSub === session.sub || !endRef.current) return;
    let sent = false;
    const marker = endRef.current;
    function acknowledge() {
      if (sent || document.hidden || !document.hasFocus()) return;
      const rect = marker.getBoundingClientRect();
      const box = marker.parentElement?.getBoundingClientRect();
      if (!box || rect.top > Math.min(box.bottom + 1, window.innerHeight) || rect.top < Math.max(0, box.top)) return;
      sent = true;
      void apiFetch(session, `/v1/social/${room.id}`, {
        method: "POST",
        body: JSON.stringify({ action: "seen", messageId: latest?.id }),
      }).catch(() => {
        sent = false;
      });
    }
    const observer = new IntersectionObserver(acknowledge);
    observer.observe(marker);
    window.addEventListener("focus", acknowledge);
    return () => {
      observer.disconnect();
      window.removeEventListener("focus", acknowledge);
    };
  }, [room.id, latest?.id, latest?.authorSub, joined, signals, session]);

  const dmExistingTags = useMemo(() => {
    const all = new Set<string>();
    for (const m of messages) {
      for (const t of m.tags ?? extractChatTags(m.text)) all.add(t);
    }
    return [...all];
  }, [messages]);

  function typeMessage(value: string) {
    setDmDraft(value.slice(0, 1000));
    if (!signals || !joined || (value.trim() && Date.now() - lastPulse.current < 3000)) return;
    lastPulse.current = Date.now();
    void apiFetch(session, `/v1/social/${room.id}`, {
      method: "POST",
      body: JSON.stringify({ action: "typing", active: Boolean(value.trim()) }),
    }).catch(() => {});
  }

  async function sendFile(file: File, useViewOnce: boolean) {
    if (dmUploading) return;
    setDmUploading(true);
    onError("");
    try {
      const uploaded = await uploadChatAttachment(session, file, file.name, file.type, "social", room.id);
      const tags = extractChatTags(dmDraft);
      const sent = await onPost({
        action: "message",
        text: dmDraft.trim(),
        tags: tags.length ? tags : undefined,
        mediaId: uploaded.mediaId,
        mediaType: uploaded.mediaType,
        viewOnce: useViewOnce || undefined,
      });
      if (sent) {
        setDmDraft("");
        setDmViewOnce(false);
        toast({ message: useViewOnce ? "View-once file sent!" : "Attachment sent!", tone: "success" });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Couldn’t upload attachment.");
    } finally {
      setDmUploading(false);
    }
  }

  async function reactToMessage(messageId: string, reaction: ChatReactionKey) {
    try {
      const res = await apiFetch(session, `/v1/social/${room.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "react", messageId, reaction }),
      });
      const data = await res.json();
      if (data.message) {
        setMessages((prev) => prev.map((x) => (x.id === data.message.id ? data.message : x)));
      }
    } catch {
      onError("Couldn’t update reaction right now.");
    }
  }

  return (
    <DropZone
      disabled={!joined || dmUploading || busy}
      title="Drop to send in this chat"
      subtitle="Hold Shift while dropping to send as View-Once"
      className="rounded-[28px]"
      onFiles={async (files, { shiftKey }) => {
        const file = files[0];
        if (file) await sendFile(file, shiftKey || dmViewOnce);
      }}
    >
      <section className={MESSAGE_PANEL_CLASS + " space-y-4"}>
        {room.kind === "invite" && (
          <div className="space-y-3 rounded-2xl bg-[#FFF4E6] p-4 text-sm">
            <strong>
              {room.ownerName} · {room.slots} open
            </strong>
            {room.tripId && (
              <Link href={`/trips/${encodeURIComponent(room.tripId)}?mode=preview`} className="ml-3 underline">
                Open trip
              </Link>
            )}
            {room.status === "invited" && (
              <button
                className={MESSAGE_BUTTON_CLASS + " block"}
                disabled={busy || !room.slots}
                onClick={() => void onPost({ action: "request" })}
              >
                Ask to join
              </button>
            )}
            {room.status === "pending" && <p>Waiting for the organizer</p>}
            {room.requests.map((r) => (
              <div key={r.sub} className="flex flex-wrap items-center gap-2">
                <ChatAvatar label={r.name} seed={r.sub} kind="direct" size="sm" />
                <span className="flex-1 font-semibold">{r.name}</span>
                <button
                  className={MESSAGE_BUTTON_CLASS}
                  disabled={busy || !room.slots}
                  onClick={() => void onPost({ action: "accept", sub: r.sub })}
                >
                  Accept
                </button>
                <button
                  disabled={busy}
                  className="text-xs font-bold text-[#6B7280]"
                  onClick={() => void onPost({ action: "decline", sub: r.sub })}
                >
                  Decline
                </button>
              </div>
            ))}
          </div>
        )}

        {joined && (
          <>
            <details className="rounded-2xl bg-white px-4 py-2 text-sm">
              <summary className="cursor-pointer font-bold">Chat settings · {tone}</summary>
              <div className="my-3 flex flex-wrap gap-2">
                {Object.entries(CHAT_THEME_COLORS).map(([name, color]) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={tone === name}
                    className="rounded-full px-3 py-2 text-xs text-white ring-offset-2 aria-pressed:ring-2"
                    style={{ background: color }}
                    onClick={() => {
                      setTone(name);
                      try {
                        localStorage.setItem(`${storageKey}-tone`, name);
                      } catch {}
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={signals}
                  onChange={(e) => {
                    setSignals(e.target.checked);
                    try {
                      localStorage.setItem(`${storageKey}-signals`, e.target.checked ? "on" : "off");
                    } catch {}
                  }}
                />{" "}
                Share typing and read receipts
              </label>
              {room.peer && (
                <button
                  type="button"
                  className="block py-2 font-bold text-red-700"
                  onClick={() => void onBlockPerson(room.peer!)}
                >
                  Block person
                </button>
              )}
            </details>

            <p className="px-2 text-center text-[11px] text-[#6B7280]">{chatTip}</p>
            {messages.length > 0 && (
              <div className="flex justify-center">
                <GestureHint
                  storageKey="dm_message_context"
                  text="Right-click or hold any message to react or quote · Drop files to attach"
                />
              </div>
            )}

            <div className="max-h-[50dvh] space-y-2.5 overflow-y-auto" aria-live="polite">
              {messages.map((m) => {
                const mine = m.authorSub === session.sub;
                const tags = m.tags?.length ? m.tags : extractChatTags(m.text);
                return (
                  <div key={m.id} className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
                    {!mine && <ChatAvatar label={m.authorName} seed={m.authorSub} kind="direct" size="sm" />}
                    <ContextMenuTrigger
                      title={m.authorName}
                      reactions={DM_REACTIONS.map((r) => ({
                        ...r,
                        active: Boolean(m.reactions?.[r.key]?.includes(session.sub)),
                        onSelect: () => void reactToMessage(m.id, r.key),
                      }))}
                      items={
                        m.text
                          ? [
                              {
                                id: "copy",
                                label: "Copy message",
                                icon: <Copy size={14} />,
                                onSelect: () => {
                                  void navigator.clipboard?.writeText(m.text).then(() => {
                                    toast({ message: "Message copied!", tone: "success" });
                                  });
                                },
                              },
                              {
                                id: "quote",
                                label: "Quote in reply",
                                icon: <Quote size={14} />,
                                onSelect: () => setDmDraft((d) => `> ${m.text.slice(0, 80)}\n${d}`),
                              },
                            ]
                          : []
                      }
                      className="w-fit max-w-[82%]"
                    >
                      <div
                        style={mine ? { backgroundColor: CHAT_THEME_COLORS[tone] } : undefined}
                        className={
                          "w-full rounded-2xl px-4 py-2.5 text-sm " +
                          (mine
                            ? "rounded-br-sm bg-[#123f42] text-white"
                            : "rounded-bl-sm bg-[#EAF4F4] text-[#141923]")
                        }
                      >
                        {!mine && <small className="block text-[11px] font-bold opacity-75">{m.authorName}</small>}
                        {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                        <EmbeddedLinksPreview text={m.text} />
                        <ChatMediaPreview
                          session={session}
                          mediaId={m.mediaId}
                          mediaType={m.mediaType}
                          viewOnce={m.viewOnce}
                          alreadyViewed={Boolean(m.viewedBy?.includes(session.sub))}
                          isMine={mine}
                          onMarkViewed={async () => {
                            try {
                              const res = await apiFetch(session, `/v1/social/${room.id}`, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ action: "view", messageId: m.id }),
                              });
                              const data = await res.json();
                              if (data.message) {
                                setMessages((prev) => prev.map((x) => (x.id === data.message.id ? data.message : x)));
                              }
                            } catch {}
                          }}
                        />
                        <MessageTagsRow tags={tags} />
                        <MessageReactionsBar
                          reactions={m.reactions}
                          selfSub={session.sub}
                          darkBubble={mine}
                          onReact={(reaction) => void reactToMessage(m.id, reaction)}
                        />
                        <small className="mt-0.5 block text-right text-[10px] opacity-60">
                          {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </small>
                      </div>
                    </ContextMenuTrigger>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>

            <div className="space-y-2">
              <p className="text-xs text-[#526066]" role="status">
                {typing
                  ? `${typing} typing…`
                  : seen && latest?.authorSub === session.sub
                    ? `Seen by ${seen}`
                    : ""}
              </p>
              <TagAutocompleteStrip draft={dmDraft} existingTags={dmExistingTags} onPickTag={setDmDraft} />
              <input
                ref={dmFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,audio/mp4,audio/webm"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) await sendFile(file, dmViewOnce);
                  if (dmFileInputRef.current) dmFileInputRef.current.value = "";
                }}
              />
              {room.kind === "group" && (
                <button
                  type="button"
                  className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#123f42]"
                  onClick={() =>
                    setDmDraft((value) =>
                      value.includes("@Safar Saathi") ? value : (`@Safar Saathi ${value}`).slice(0, 1000)
                    )
                  }
                >
                  @Safar Saathi
                </button>
              )}
              <form
                className="flex items-center gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const text = dmDraft.trim();
                  if (!text) return;
                  const tags = extractChatTags(text);
                  const sent = await onPost({ action: "message", text, tags: tags.length ? tags : undefined });
                  if (sent) setDmDraft((curr) => (curr.trim() === text ? "" : curr));
                }}
              >
                <Tooltip label={dmViewOnce ? "View-once enabled" : "Send next file as View-Once"} side="top">
                  <button
                    type="button"
                    aria-label={dmViewOnce ? "Disable view once" : "Send next attachment view once"}
                    aria-pressed={dmViewOnce}
                    onClick={() => setDmViewOnce((v) => !v)}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition ${
                      dmViewOnce ? "bg-[#EE7A44] text-white" : "bg-[#FAF8F5] text-[#6B7280]"
                    }`}
                  >
                    1
                  </button>
                </Tooltip>
                <Tooltip label="Attach photo, video, or audio (or drag & drop)" side="top">
                  <button
                    type="button"
                    aria-label="Attach photo, video, or audio"
                    disabled={dmUploading || busy}
                    onClick={() => dmFileInputRef.current?.click()}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FAF8F5] text-[#141923] hover:bg-[#EAF4F4] disabled:opacity-40"
                  >
                    <Paperclip size={17} />
                  </button>
                </Tooltip>
                <button
                  type="button"
                  aria-label={dmRecording ? "Stop and send voice note" : "Record voice note"}
                  disabled={dmUploading || busy}
                  onClick={toggleDmRecording}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                    dmRecording ? "bg-[#C0392B] text-white" : "bg-[#FCE0CE] text-[#B85C14]"
                  }`}
                >
                  {dmRecording ? <Square size={15} /> : <Mic size={16} />}
                </button>
                <input
                  className={MESSAGE_FIELD_CLASS + " min-w-0 flex-1 rounded-full px-4"}
                  value={dmDraft}
                  onChange={(e) => typeMessage(e.target.value)}
                  placeholder="Message… type # for tags"
                  disabled={busy || dmUploading}
                />
                <button
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#123f42] text-white disabled:opacity-40"
                  disabled={busy || dmUploading || !dmDraft.trim()}
                  aria-label="Send"
                >
                  <Send size={16} />
                </button>
              </form>
            </div>
          </>
        )}
      </section>
    </DropZone>
  );
}
