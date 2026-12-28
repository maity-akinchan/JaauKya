"use client";

import { NearbyPins } from "./NearbyPins";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  extractChatTags,
  type ChatReactionKey,
  type ChatToolPayload,
  type CircleConnection,
} from "@jaaukya/shared";
import {
  BarChart3,
  BedDouble,
  Copy,
  ExternalLink,
  IndianRupee,
  MapPin,
  Mic,
  Paperclip,
  Plus,
  Quote,
  Route,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { DropZone } from "@/components/ui/DropZone";
import { GestureHint } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import type { AuthSession } from "@/lib/auth";
import {
  fetchTripPlanForPreview,
  addTripFriend,
  fetchCircle,
  markTripMessageViewed,
  reactTripMessage,
  removeTripFriend,
  tripRoom,
  uploadChatAttachment,
  voteTripPoll,
  type ChatMediaKind,
  type TripMessage,
} from "@/lib/api";
import {
  ChatMediaPreview,
  EmbeddedLinksPreview,
  MessageReactionsBar,
  MessageTagsRow,
  TagAutocompleteStrip,
  useRotatingChatTip,
} from "@/components/ChatRichParts";

type ToolKind = "" | "menu" | "poll" | "stay" | "route" | "expense" | "map";

export function TripRoom({
  session,
  id,
  regionCode: _regionCode,
}: {
  session: AuthSession;
  id: string;
  regionCode?: string | null;
}) {
  const [messages, setMessages] = useState<TripMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string>();
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [owner, setOwner] = useState(false);
  const [members, setMembers] = useState<{ name: string; userSub: string }[]>([]);
  const [friends, setFriends] = useState<CircleConnection[]>([]);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewOnceNext, setViewOnceNext] = useState(false);
  const [recording, setRecording] = useState(false);
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState(true);

  const [activeTool, setActiveTool] = useState<ToolKind>("");
  const [toolTitle, setToolTitle] = useState("");
  const [toolDetail, setToolDetail] = useState("");
  const [toolAmount, setToolAmount] = useState("");
  const [toolTravelers, setToolTravelers] = useState("2");
  const [toolUrl, setToolUrl] = useState("");
  const [toolIsBackup, setToolIsBackup] = useState(false);
  const [pollOpt1, setPollOpt1] = useState("");
  const [pollOpt2, setPollOpt2] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const tip = useRotatingChatTip(`trip_${id}`);
  const { toast } = useToast();

  const existingTags = useMemo(() => {
    const all = new Set<string>();
    for (const m of messages) {
      for (const t of m.tags ?? extractChatTags(m.text)) all.add(t);
    }
    return [...all];
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        if (!document.hidden) {
          const data = await tripRoom(session, id);
          if (!stopped) {
            const incoming = data.messages ?? [];
            setMessages((old) => {
              const byId = new Map([...old, ...incoming].map((m) => [m.id, m]));
              return [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt)).slice(-300);
            });
            setNextCursor(data.nextCursor);
            setOwner(!!data.owner);
            setMembers(data.members ?? []);
            setOffline(false);
          }
        }
      } catch {
        if (!stopped) {
          setOffline(true);
        }
      } finally {
        if (!stopped) timer = setTimeout(refresh, 15000);
      }
    }
    void refresh();
    void fetchCircle(session)
      .then((list) => {
        if (!stopped) {
          setFriends(
            list.filter(
              (f) =>
                f.contactSub &&
                f.contactSub !== session.sub &&
                f.status === "active" &&
                f.role === "traveler" &&
                f.relation === "friend"
            )
          );
        }
      })
      .catch(() => {
        if (!stopped) setNotice("Couldn’t load friends right now.");
      });
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [open, id, session]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    };
  }, []);

  async function send(opts?: {
    toolPayload?: ChatToolPayload;
    overrideText?: string;
    mediaId?: string;
    mediaType?: ChatMediaKind;
    viewOnce?: boolean;
  }) {
    const text = (opts?.overrideText ?? draft).trim();
    if (busy || (!text && !opts?.mediaId && !opts?.toolPayload)) return;
    setBusy(true);
    setNotice("");
    try {
      const tags = extractChatTags(text);
      const { message, answer: reply } = await tripRoom(session, id, {
        topic: "Chat",
        text,
        tags: tags.length ? tags : undefined,
        toolPayload: opts?.toolPayload,
        mediaId: opts?.mediaId,
        mediaType: opts?.mediaType,
        viewOnce: opts?.viewOnce,
      });
      if (message?.moderationStatus === "pending") {
        setNotice("Your message is saved and awaiting review before it can be shared.");
      } else if (message) {
        setMessages((old) =>
          [...old.filter((m) => m.id !== message.id && m.id !== reply?.id), message, ...(reply ? [reply] : [])].slice(
            -300
          )
        );
      }
      if (!opts?.toolPayload && !opts?.mediaId) setDraft("");
      return Boolean(message);
    } catch {
      setNotice("Couldn’t send. Your draft is still here.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelected(file: File | undefined, forceViewOnce?: boolean) {
    if (!file || uploading) return;
    setUploading(true);
    setNotice("");
    setActiveTool("");
    try {
      const uploaded = await uploadChatAttachment(session, file, file.name, file.type, "trip", id);
      const useViewOnce = forceViewOnce ?? viewOnceNext;
      const sent = await send({
        overrideText: draft.trim(),
        mediaId: uploaded.mediaId,
        mediaType: uploaded.mediaType,
        viewOnce: useViewOnce || undefined,
      });
      if (sent) {
        setDraft("");
        setViewOnceNext(false);
        toast({ message: useViewOnce ? "View-once attachment sent!" : "Attachment sent!", tone: "success" });
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn’t upload attachment.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function toggleVoiceNote() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Voice notes aren’t supported on this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const resolvedMime = (mimeType || recorder.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        if (blob.size < 256) return;
        setUploading(true);
        setNotice("");
        try {
          const ext = resolvedMime.includes("mp4") ? "m4a" : "webm";
          const uploaded = await uploadChatAttachment(
            session,
            blob,
            `voice-${Date.now()}.${ext}`,
            resolvedMime,
            "trip",
            id
          );
          await send({ overrideText: "Voice message", mediaId: uploaded.mediaId, mediaType: "audio" });
        } catch (err) {
          setNotice(err instanceof Error ? err.message : "Couldn’t send voice note.");
        } finally {
          setUploading(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setNotice("Recording voice note… tap stop to send.");
    } catch {
      setNotice("Allow microphone access to record a voice note.");
    }
  }

  async function handleVote(messageId: string, optionId: string) {
    try {
      const updated = await voteTripPoll(session, id, messageId, optionId);
      setMessages((old) => old.map((m) => (m.id === updated.id ? updated : m)));
    } catch {
      setNotice("Couldn’t record your vote right now.");
    }
  }

  async function handleReact(messageId: string, reaction: ChatReactionKey) {
    try {
      const updated = await reactTripMessage(session, id, messageId, reaction);
      setMessages((old) => old.map((m) => (m.id === updated.id ? updated : m)));
    } catch {
      setNotice("Couldn’t update reaction right now.");
    }
  }

  function resetTool() {
    setToolTitle("");
    setToolDetail("");
    setToolAmount("");
    setToolTravelers("2");
    setToolUrl("");
    setPollOpt1("");
    setPollOpt2("");
    setToolIsBackup(false);
    setActiveTool("");
  }

  function submitTool() {
    const title = toolTitle.trim();
    if (!title) return;
    let payload: ChatToolPayload | null = null;
    if (activeTool === "poll") {
      if (pollOpt1.trim() && pollOpt2.trim()) {
        payload = {
          type: "poll",
          question: title,
          kind: "general",
          options: [
            { id: "opt-1", label: pollOpt1.trim(), votes: [] },
            { id: "opt-2", label: pollOpt2.trim(), votes: [] },
          ],
        };
      }
    } else if (activeTool === "stay") {
      payload = {
        type: "stay_proposal",
        role: toolIsBackup ? "backup" : "primary",
        name: title,
        city: "",
        amountPaise: toolAmount ? Math.round(Number(toolAmount) * 100) : null,
        mapUrl: toolUrl.trim().startsWith("https://") ? toolUrl.trim() : "",
        reviewUrl: "",
        notes: toolDetail.trim(),
      };
    } else if (activeTool === "route") {
      payload = {
        type: "route_proposal",
        role: toolIsBackup ? "backup" : "primary",
        mode: "Bus",
        summary: title,
        departure: "",
        amountPaise: toolAmount ? Math.round(Number(toolAmount) * 100) : null,
        notes: toolDetail.trim(),
      };
    } else if (activeTool === "expense") {
      const amount = Number(toolAmount);
      const count = Math.max(1, Number.parseInt(toolTravelers, 10) || 1);
      if (amount > 0) {
        payload = {
          type: "expense_split",
          title,
          totalPaise: Math.round(amount * 100),
          travelers: count,
          notes: toolDetail.trim(),
        };
      }
    }
    if (!payload) return;
    void send({ toolPayload: payload, overrideText: title });
    resetTool();
  }

  return (
    <DropZone
      onFiles={(files, { shiftKey }) => void handleFileSelected(files[0], shiftKey || undefined)}
      title="Drop to attach to Trip Chat"
      subtitle="Hold Shift while dropping to send as View-Once"
      disabled={!open || uploading}
      className="mt-4 rounded-[28px]"
    >
    <details
      open={open}
      className="rounded-[28px] bg-white p-4 shadow-xs sm:p-5"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-base font-extrabold text-[#141923]">
        Trip chat & planning
      </summary>

      {owner && (
        <details className="mt-3 rounded-2xl bg-[#FAF8F5] px-3 py-2 text-xs">
          <summary className="cursor-pointer font-bold text-[#123f42]">Manage trip members</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {members.map((m) => (
              <button
                key={m.userSub}
                type="button"
                className="rounded-full bg-white px-3 py-1 font-bold text-[#141923] shadow-xs"
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm("Remove " + m.name + " from the trip and chat?")) return;
                  setBusy(true);
                  try {
                    await removeTripFriend(session, id, m.userSub);
                    setMembers((old) => old.filter((row) => row.userSub !== m.userSub));
                    setNotice("Trip access removed.");
                  } catch {
                    setNotice("Couldn’t remove access. Please retry.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Remove {m.name}
              </button>
            ))}
            {friends
              .filter((f) => !members.some((m) => m.userSub === f.contactSub))
              .map((friend) => (
                <button
                  key={friend.connectionId}
                  type="button"
                  disabled={busy}
                  className="rounded-full bg-[#EAF4F4] px-3 py-1 font-bold text-[#123f42]"
                  onClick={async () => {
                    if (!window.confirm("Share this trip and group history with " + friend.displayName + "?")) return;
                    setBusy(true);
                    try {
                      await addTripFriend(session, id, friend);
                      setMembers((old) => [...old, { name: friend.displayName, userSub: friend.contactSub! }]);
                      setNotice(friend.displayName + " has access to this trip.");
                    } catch {
                      setNotice("Couldn’t add this friend. Check that you own this trip.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  + Add {friend.displayName}
                </button>
              ))}
          </div>
        </details>
      )}

      {offline && <p role="status" className="mt-2 text-xs text-[#B85C14]">Chat couldn’t refresh. Retrying shortly.</p>}

      {nextCursor && (
        <button
          type="button"
          disabled={loadingEarlier}
          className="mt-3 rounded-full bg-[#FAF8F5] px-3 py-1 text-xs font-bold"
          onClick={async () => {
            setLoadingEarlier(true);
            try {
              const page = await tripRoom(session, id, undefined, nextCursor);
              setMessages((old) => {
                const byId = new Map([...(page.messages ?? []), ...old].map((m) => [m.id, m]));
                return [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt)).slice(-300);
              });
              setNextCursor(page.nextCursor);
            } catch {
              setNotice("Couldn’t load earlier messages.");
            } finally {
              setLoadingEarlier(false);
            }
          }}
        >
          {loadingEarlier ? "Loading…" : "Load earlier messages"}
        </button>
      )}

      {/* Messages Stream */}
      {messages.length > 0 && (
        <div className="mt-2.5 flex justify-center">
          <GestureHint
            storageKey="trip_chat_context"
            text="Right-click or hold any message to react or quote · Drop files to attach"
          />
        </div>
      )}
      <ol className="mt-3 max-h-[48dvh] space-y-2.5 overflow-y-auto pr-1">
        <p className="px-2 text-center text-[11px] text-[#6B7280]">{tip}</p>
        {messages.map((m) => {
          const isAssistant = m.topic === "Assistant";
          const tags = m.tags?.length ? m.tags : extractChatTags(m.text);
          const reactionsList: Array<{ key: ChatReactionKey; emoji: string; label: string }> = [
            { key: "up", emoji: "👍", label: "Thumbs up" },
            { key: "down", emoji: "👎", label: "Thumbs down" },
            { key: "heart", emoji: "❤️", label: "Heart" },
            { key: "celebrate", emoji: "🎉", label: "Celebrate" },
          ];
          return (
            <ContextMenuTrigger
              key={m.id}
              title={m.author}
              reactions={reactionsList.map((r) => ({
                ...r,
                active: Boolean(m.reactions?.[r.key]?.includes(session.sub)),
                onSelect: () => void handleReact(m.id, r.key),
              }))}
              items={[
                ...(m.text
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
                        onSelect: () => setDraft((d) => `> ${m.text.slice(0, 80)}\n${d}`),
                      },
                      {
                        id: "saathi",
                        label: "Ask @SafarSaathi",
                        icon: <Sparkles size={14} />,
                        onSelect: () => setDraft(`@SafarSaathi ${m.text.slice(0, 100)}`),
                      },
                    ]
                  : []),
              ]}
            >
            <li
              className={`rounded-2xl p-3 text-sm ${
                isAssistant ? "bg-[#FFF4EA] text-[#141923]" : "bg-[#FAF8F5] text-[#141923]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-xs font-extrabold text-[#123f42]">
                  {isAssistant ? "SafarSaathi" : m.author}
                </strong>
                <span className="text-[10px] text-[#6B7280]">
                  {new Date(m.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>

              {m.toolPayload ? (
                <div className="mt-1.5 space-y-2 rounded-xl bg-white p-3">
                  <span className="inline-block rounded-full bg-[#EAF4F4] px-2.5 py-0.5 text-[11px] font-bold text-[#141923]">
                    {m.toolPayload.type === "poll"
                      ? "Group Poll"
                      : m.toolPayload.type === "stay_proposal"
                        ? m.toolPayload.role === "backup" ? "Plan B Stay" : "Stay Proposal"
                        : m.toolPayload.type === "route_proposal"
                          ? m.toolPayload.role === "backup" ? "Backup Route" : "Route Proposal"
                          : m.toolPayload.type === "expense_split"
                            ? "Expense Split"
                            : m.toolPayload.type === "map_location"
                              ? "Map Location"
                              : "Planning Card"}
                  </span>
                  <p className="font-bold text-[#141923]">
                    {m.toolPayload.type === "poll"
                      ? m.toolPayload.question
                      : m.toolPayload.type === "stay_proposal"
                        ? m.toolPayload.name
                        : m.toolPayload.type === "route_proposal"
                          ? m.toolPayload.summary
                          : m.toolPayload.type === "expense_split"
                            ? `${m.toolPayload.title} · ₹${(m.toolPayload.totalPaise / 100).toFixed(0)} ÷ ${m.toolPayload.travelers} = ₹${(m.toolPayload.totalPaise / 100 / m.toolPayload.travelers).toFixed(0)} each`
                            : m.toolPayload.type === "map_location"
                              ? m.toolPayload.label
                              : m.text}
                  </p>
                  {(m.toolPayload.type === "stay_proposal" ||
                    m.toolPayload.type === "route_proposal" ||
                    m.toolPayload.type === "expense_split" ||
                    m.toolPayload.type === "map_location") &&
                    m.toolPayload.notes && <p className="text-xs text-[#6B7280]">{m.toolPayload.notes}</p>}
                  {m.toolPayload.type === "map_location" && m.toolPayload.mapUrl && (
                    <a
                      href={m.toolPayload.mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-[#123f42] px-3 py-1 text-xs font-bold text-white"
                    >
                      <MapPin className="h-3 w-3" /> Open map <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {m.toolPayload.type === "poll" && m.toolPayload.options && (
                    <div className="space-y-1.5">
                      {m.toolPayload.options.map((opt) => {
                        const voted = opt.votes.includes(session.sub);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void handleVote(m.id, opt.id)}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold ${
                              voted ? "bg-[#FCE0CE] text-[#B85C14]" : "bg-[#FAF8F5] text-[#141923]"
                            }`}
                          >
                            <span>{opt.label}</span>
                            <span>
                              {opt.votes.length} vote{opt.votes.length === 1 ? "" : "s"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {m.text && <p className="mt-1 break-words whitespace-pre-wrap">{m.text}</p>}
                  <EmbeddedLinksPreview text={m.text} />
                </>
              )}

              <ChatMediaPreview
                session={session}
                mediaId={m.mediaId}
                mediaType={m.mediaType}
                viewOnce={m.viewOnce}
                alreadyViewed={!!m.viewedBy?.includes(session.sub)}
                isMine={m.author === (session.name || "")}
                onMarkViewed={() => {
                  void markTripMessageViewed(session, id, m.id).then((updated) => {
                    setMessages((old) => old.map((x) => (x.id === updated.id ? updated : x)));
                  }).catch(() => {});
                }}
              />
              <MessageTagsRow tags={tags} />
              <MessageReactionsBar
                reactions={m.reactions}
                selfSub={session.sub}
                onReact={(reaction) => void handleReact(m.id, reaction)}
              />
            </li>
            </ContextMenuTrigger>
          );
        })}
      </ol>

      {/* + Tool Launcher Menu (only visible when + is tapped) */}
      {activeTool === "menu" && (
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-2xl border border-[#ECEFF3] bg-[#FAF8F5] p-2.5 sm:grid-cols-6">
          {[
            { id: "poll" as const, label: "Poll", icon: BarChart3 },
            { id: "stay" as const, label: "Stay", icon: BedDouble },
            { id: "route" as const, label: "Route", icon: Route },
            { id: "expense" as const, label: "Expense", icon: IndianRupee },
            { id: "map" as const, label: "Location", icon: MapPin },
            { id: "file" as const, label: "Attach", icon: Paperclip },
          ].map(({ id: toolId, label, icon: Icon }) => (
            <button
              key={toolId}
              type="button"
              onClick={() => {
                if (toolId === "file") {
                  fileInputRef.current?.click();
                } else {
                  setActiveTool(toolId);
                }
              }}
              className="flex flex-col items-center gap-1 rounded-xl bg-white py-2.5 text-[11px] font-bold text-[#141923] shadow-xs hover:bg-[#EAF4F4]"
            >
              <Icon className="h-4 w-4 text-[#EE7A44]" />
              {label}
            </button>
          ))}
          <label className="col-span-3 flex cursor-pointer items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#485565] sm:col-span-6">
            <input
              type="checkbox"
              checked={viewOnceNext}
              onChange={(e) => setViewOnceNext(e.target.checked)}
            />
            Send next photo/video as view once (disappears after opening)
          </label>
        </div>
      )}

      {/* Active Tool Form */}
      {activeTool === "map" && <NearbyPins session={session} load={() => fetchTripPlanForPreview(session, id)} pick={(label, mapUrl) => {
        void send({ toolPayload: { type: "map_location", label, mapUrl, notes: "" }, overrideText: label });
        resetTool();
      }} />}
      {activeTool && activeTool !== "menu" && activeTool !== "map" && (
        <div className="mt-3 space-y-2 rounded-2xl bg-[#FAF8F5] p-3 text-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold text-[#141923]">
              {activeTool === "poll"
                ? "Create poll"
                : activeTool === "stay"
                  ? "Propose stay"
                  : activeTool === "route"
                    ? "Propose route"
                    : activeTool === "expense"
                      ? "Split expense"
                      : "Share map location"}
            </p>
            <button type="button" onClick={resetTool} aria-label="Close tool" className="text-[#6B7280]">
              <X className="h-4 w-4" />
            </button>
          </div>
          <input
            type="text"
            value={toolTitle}
            onChange={(e) => setToolTitle(e.target.value)}
            placeholder={
              activeTool === "poll"
                ? "Poll question"
                : activeTool === "stay"
                  ? "Hotel or homestay name"
                  : activeTool === "route"
                    ? "Bus / train / route name"
                    : activeTool === "expense"
                      ? "What is this expense for?"
                      : "Place or meetup label"
            }
            className="w-full rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm outline-none focus:border-[#EE7A44]"
          />
          {activeTool === "poll" && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={pollOpt1}
                onChange={(e) => setPollOpt1(e.target.value)}
                placeholder="Option 1"
                className="rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={pollOpt2}
                onChange={(e) => setPollOpt2(e.target.value)}
                placeholder="Option 2"
                className="rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm"
              />
            </div>
          )}
          {activeTool === "expense" && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="1"
                value={toolAmount}
                onChange={(e) => setToolAmount(e.target.value)}
                placeholder="Total ₹"
                className="rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm"
              />
              <input
                type="number"
                min="1"
                max="50"
                value={toolTravelers}
                onChange={(e) => setToolTravelers(e.target.value)}
                placeholder="People"
                className="rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm"
              />
            </div>
          )}
          {activeTool === "stay" && (
            <input
              type="url"
              value={toolUrl}
              onChange={(e) => setToolUrl(e.target.value)}
              placeholder={"Optional map URL (https://…)"}
              className="w-full rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm"
            />
          )}
          {activeTool !== "poll" && (
            <input
              type="text"
              value={toolDetail}
              onChange={(e) => setToolDetail(e.target.value)}
              placeholder="Short note (optional)"
              className="w-full rounded-xl border border-[#ECEFF3] bg-white px-3 py-2 text-sm"
            />
          )}
          {(activeTool === "stay" || activeTool === "route") && (
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={toolIsBackup} onChange={(e) => setToolIsBackup(e.target.checked)} />
              Mark as Plan B backup
            </label>
          )}
          <button
            type="button"
            disabled={busy || !toolTitle.trim()}
            onClick={submitTool}
            className="rounded-full bg-[#EE7A44] px-4 py-1.5 text-xs font-extrabold text-white disabled:opacity-50"
          >
            Post to group
          </button>
        </div>
      )}

      {/* Dynamic #Tag Autocomplete (ONLY visible while typing #...) */}
      <div className="mt-3 space-y-2">
        <TagAutocompleteStrip draft={draft} existingTags={existingTags} onPickTag={setDraft} />

        {notice && (
          <p role="status" className="text-xs font-semibold text-[#B85C14]">
            {notice}
          </p>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,video/mp4,audio/mp4,audio/webm"
          className="hidden"
          onChange={(e) => void handleFileSelected(e.target.files?.[0])}
        />

        {/* Composer Row */}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <button
            type="button"
            aria-label="Open planning tools"
            onClick={() => setActiveTool((cur) => (cur ? "" : "menu"))}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
              activeTool ? "bg-[#141923] text-white" : "bg-[#FAF8F5] text-[#141923] hover:bg-[#EAF4F4]"
            }`}
          >
            {activeTool ? <X className="h-4 w-4" /> : <Plus className="h-5 w-5" />}
          </button>
          <button
            type="button"
            aria-label={recording ? "Stop and send voice note" : "Record voice note"}
            disabled={uploading}
            onClick={() => void toggleVoiceNote()}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
              recording ? "bg-[#C0392B] text-white" : "bg-[#FCE0CE] text-[#B85C14] hover:opacity-90"
            }`}
          >
            {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <input
            aria-label="Message group"
            className="min-w-0 flex-1 rounded-full border border-[#ECEFF3] bg-[#FAF8F5] px-4 py-2.5 text-sm outline-none focus:border-[#EE7A44]"
            maxLength={600}
            value={draft}
            disabled={busy || uploading}
            placeholder="Message… type # for tags or @SafarSaathi"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy || uploading || !draft.trim()}
            aria-label={/@safarsaathi\b/i.test(draft) ? "Ask SafarSaathi" : "Send"}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#141923] text-white disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>


      </div>
    </details>
    </DropZone>
  );
}
