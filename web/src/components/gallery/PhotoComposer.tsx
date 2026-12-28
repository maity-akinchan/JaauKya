"use client";

import { ALLOWED_IMAGE_MIMES, MAX_IMAGE_UPLOAD_BYTES, MAX_SOCIAL_UPLOAD_BYTES, type CircleConnection, type CommunityThread, type IndiaRegion, type Trip } from "@jaaukya/shared";
import { Camera, Film, GripVertical, ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createThread, fetchCircle, fetchTrips, uploadPhoto, uploadStoryMedia, validateImageFile } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { DropZone } from "@/components/ui/DropZone";
import { GestureHint, markHintSeen } from "@/components/ui/GestureHint";

type Visibility = NonNullable<CommunityThread["visibility"]>;
type DraftPhoto = { file: File; media?: { regionCode: string; id: string } };

const VISIBILITY: Record<Visibility, { label: string; description: string }> = {
  public: { label: "Public", description: "Anyone signed in can see this post." },
  friends: { label: "Friends", description: "Only linked friends in your circle can see this post." },
  close_friends: { label: "Close friends", description: "Only the people you select can see this post." },
  private: { label: "Only me", description: "This post is visible only to you." },
};

const field = "w-full rounded-xl border border-[#E7E3DC] bg-[#FAF8F5] px-3.5 py-2.5 text-base outline-none focus:border-[#B85C14]";

export function PhotoComposer({ session, regions, initialRegion, onClose, onPublish }: {
  session: AuthSession;
  regions: readonly IndiaRegion[];
  initialRegion: string;
  onClose: () => void;
  onPublish: (post: CommunityThread) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [regionCode, setRegionCode] = useState(initialRegion);
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [postAsCarousel, setPostAsCarousel] = useState(true);
  const [contacts, setContacts] = useState<CircleConnection[]>([]);
  const [circleStatus, setCircleStatus] = useState<"loading" | "ready" | "error">("loading");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [tripsStatus, setTripsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [audienceSubs, setAudienceSubs] = useState<string[]>([]);
  const [taggedSubs, setTaggedSubs] = useState<string[]>([]);
  const [tripId, setTripId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  function reorderPhotos(from: number, to: number) {
    if (from === to || from < 0 || to < 0) return;
    markHintSeen("composer_reorder");
    setPhotos((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  }

  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);

  useEffect(() => {
    let active = true;
    void fetchCircle(session).then((data) => {
      if (!active) return;
      const linked = data.filter((contact) => contact.status === "active" && contact.relation === "friend" && contact.contactSub && contact.contactSub !== session.sub);
      setContacts(linked);
      setAudienceSubs(linked.filter(c => c.closeFriend).map(c => c.contactSub!));
      setCircleStatus("ready");
    }).catch(() => { if (active) setCircleStatus("error"); });
    void fetchTrips(session).then((data) => {
      if (!active) return;
      setTrips(data);
      setTripsStatus("ready");
    }).catch(() => { if (active) setTripsStatus("error"); });
    return () => { active = false; };
  }, [session]);

  function addPhotos(files: FileList) {
    const available = 8 - photos.length;
    const additions: DraftPhoto[] = [];
    let message = "";
    for (const file of Array.from(files)) {
      const isVideo = file.type === "video/mp4";
      const invalid = isVideo
        ? (file.size > MAX_SOCIAL_UPLOAD_BYTES ? "Videos must be under 25 MB." : null)
        : validateImageFile(file);
      if (invalid) {
        message ||= invalid;
      } else if (additions.length < available) {
        additions.push({ file });
      } else {
        message ||= "You can add up to eight photos or videos.";
      }
    }
    setPhotos((current) => [...current, ...additions]);
    setError(message);
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!photos.length || title.trim().length < 3 || body.trim().length < 3) {
      setError("Add a photo, title, and caption before publishing.");
      return;
    }
    if (visibility === "friends" && (contacts.length === 0 || contacts.length > 100)) {
      setError(contacts.length > 100 ? "Choose Close friends to share with up to 100 people." : "Friends-only posts need at least one linked friend in your circle.");
      return;
    }
    if (visibility === "close_friends" && !audienceSubs.length) {
      setError("Choose at least one close friend.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const mediaIds: string[] = [];
      for (const photo of photos) {
        if (photo.media?.regionCode === regionCode) {
          mediaIds.push(photo.media.id);
          continue;
        }
        const { mediaId } = photo.file.type === "video/mp4"
          ? await uploadStoryMedia(session, photo.file, regionCode)
          : await uploadPhoto(session, await preparePhoto(photo.file), "thread", regionCode);
        setPhotos((current) => current.map((item) => item.file === photo.file ? { ...item, media: { regionCode, id: mediaId } } : item));
        mediaIds.push(mediaId);
      }
      const audienceList = visibility === "friends" ? contacts.map(c => c.contactSub!) : visibility === "close_friends" ? audienceSubs : undefined;
      if (postAsCarousel || mediaIds.length === 1) {
        const post = await createThread(session, {
          regionCode, title: title.trim(), body: body.trim(), postType: "spot_highlight", mediaIds, visibility,
          audienceSubs: audienceList, taggedSubs, tripId: tripId || undefined,
        });
        onPublish(post);
      } else {
        let lastPost: CommunityThread | null = null;
        for (const id of mediaIds) {
          lastPost = await createThread(session, {
            regionCode, title: title.trim(), body: body.trim(), postType: "spot_highlight", mediaIds: [id], visibility,
            audienceSubs: audienceList, taggedSubs, tripId: tripId || undefined,
          });
        }
        if (lastPost) onPublish(lastPost);
      }
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  const updateSelection = (current: string[], sub: string) => current.includes(sub) ? current.filter((id) => id !== sub) : [...current, sub];

  return (
    <DropZone
      onFiles={(files) => addPhotos(files)}
      title="Drop photos or MP4s to add"
      subtitle="Up to 8 items · Drag thumbnails to pick your cover"
      disabled={busy}
      className="scroll-mt-20 rounded-[28px]"
    >
    <form ref={form} onSubmit={publish} className="rounded-[28px] border border-[#EAE4DA] bg-white p-5 sm:p-7">
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 className="flex items-center gap-2 text-xl font-extrabold"><Camera size={21} className="text-[#B85C14]" /> Share a photo</h2>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Close composer" className="rounded-full bg-[#FAF8F5] p-2 disabled:opacity-50"><X size={19} /></button>
      </div>
      <fieldset disabled={busy} className="grid min-w-0 gap-5 md:grid-cols-2">
        <div className="space-y-3">
          <label className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-[#E6C8AD] bg-[#FFF8EF] p-4 text-center transition hover:border-[#EE7A44] hover:bg-[#FFF4EA] focus-within:ring-2 focus-within:ring-[#B85C14]">
            <ImagePlus size={27} className="text-[#B85C14]" />
            <span className="text-sm font-extrabold">Choose or drop photos &amp; videos</span>
            <span className="text-xs text-[#505965]">Up to 8 photos (JPG/PNG/WebP) or MP4 videos</span>
            <input type="file" multiple accept={[...ALLOWED_IMAGE_MIMES, "video/mp4"].join(",")} className="sr-only" onChange={(event) => {
              if (event.target.files) addPhotos(event.target.files);
              event.target.value = "";
            }} />
          </label>
          {photos.length > 1 && (
            <>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPostAsCarousel(true)} className={`flex-1 rounded-full px-3 py-2 text-xs font-extrabold ${postAsCarousel ? "bg-[#141923] text-white" : "bg-[#FAF8F5] text-[#505965]"}`}>Carousel (1 post)</button>
                <button type="button" onClick={() => setPostAsCarousel(false)} className={`flex-1 rounded-full px-3 py-2 text-xs font-extrabold ${!postAsCarousel ? "bg-[#141923] text-white" : "bg-[#FAF8F5] text-[#505965]"}`}>Individual ({photos.length} posts)</button>
              </div>
              <GestureHint
                storageKey="composer_reorder"
                icon={<GripVertical size={13} />}
                text="Drag thumbnails to reorder · #1 is your cover"
              />
            </>
          )}
          {photos.length > 0 && <div className="grid grid-cols-4 gap-2">
            {photos.map((photo, index) => (
              <div
                key={`${photo.file.name}-${index}`}
                draggable={photos.length > 1}
                onDragStart={() => setDragIdx(index)}
                onDragOver={(e) => {
                  if (dragIdx !== null) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIdx !== null) reorderPhotos(dragIdx, index);
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className={`relative aspect-square overflow-hidden rounded-xl bg-[#FAF8F5] transition ${
                  photos.length > 1 ? "cursor-grab active:cursor-grabbing" : ""
                } ${dragIdx === index ? "opacity-50 ring-2 ring-[#EE7A44]" : ""}`}
              >
                <DraftPreview file={photo.file} />
                {index === 0 && photos.length > 1 && postAsCarousel && (
                  <span className="absolute bottom-1 left-1 rounded-full bg-[#141923]/85 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                    Cover
                  </span>
                )}
                <button type="button" onClick={() => setPhotos((current) => current.filter((_, i) => i !== index))} aria-label={`Remove photo ${index + 1}`} className="absolute right-1 top-1 rounded-full bg-black/75 p-1 text-white"><X size={14} /></button>
              </div>
            ))}
          </div>}
          <label className="block space-y-1 text-sm font-bold"><span>Title</span><input className={field} required minLength={3} maxLength={140} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label className="block space-y-1 text-sm font-bold"><span>Caption</span><textarea className={field} required minLength={3} maxLength={1500} rows={3} value={body} onChange={(event) => setBody(event.target.value)} /></label>
        </div>
        <div className="space-y-3">
          <label className="block space-y-1 text-sm font-bold"><span>State or union territory</span>
            <select value={regionCode} onChange={(event) => setRegionCode(event.target.value)} className={field}>{regions.map((region) => <option key={region.code} value={region.code}>{region.name}</option>)}</select>
          </label>
          <label className="block space-y-1 text-sm font-bold"><span>Who can see this?</span>
            <select value={visibility} onChange={(event) => setVisibility(event.target.value as Visibility)} className={field}>{Object.entries(VISIBILITY).map(([value, entry]) => <option key={value} value={value}>{entry.label}</option>)}</select>
            <span className="block text-xs font-medium text-[#505965]">{VISIBILITY[visibility].description}</span>
          </label>
          {visibility === "close_friends" && <Contacts label="Select close friends" contacts={contacts} selected={audienceSubs} status={circleStatus} onToggle={(sub) => setAudienceSubs((current) => current.length < 100 || current.includes(sub) ? updateSelection(current, sub) : current)} />}
          <Contacts label="Tag friends (optional, up to 12)" contacts={contacts} selected={taggedSubs} status={circleStatus} onToggle={(sub) => setTaggedSubs((current) => current.length < 12 || current.includes(sub) ? updateSelection(current, sub) : current)} />
          <p className="text-xs text-[#505965]">Tags do not change who can see this post.</p>
          <label className="block space-y-1 text-sm font-bold"><span>Include a trip highlight (optional)</span>
            <select value={tripId} disabled={tripsStatus !== "ready"} onChange={(event) => setTripId(event.target.value)} className={field}>
              <option value="">{tripsStatus === "loading" ? "Loading your trips…" : tripsStatus === "error" ? "Trips unavailable" : "No trip"}</option>
              {trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.title}</option>)}
            </select>
            {tripId && <span className="block text-xs font-medium text-[#505965]">Your audience will see the destination, number of nights, and up to 12 sightseeing and food stops from the selected itinerary.</span>}
          </label>
        </div>
      </fieldset>
      {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0E5] px-4 py-2 text-sm font-bold text-[#8B3D14]">{error}</p>}
      <button type="submit" disabled={busy} className="mt-5 rounded-full bg-[#153C33] px-6 py-3 text-sm font-extrabold text-white disabled:opacity-50">{busy ? "Publishing…" : "Publish photo post"}</button>
    </form>
    </DropZone>
  );
}

function DraftPreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  if (!url) return null;
  if (file.type === "video/mp4") {
    return <div className="relative h-full w-full bg-[#141923]"><video src={url} muted playsInline className="h-full w-full object-cover" /><Film size={16} className="absolute bottom-1 left-1 text-white" /></div>;
  }
  return <img src={url} alt={file.name} className="h-full w-full object-cover" />;
}

function Contacts({ label, contacts, selected, status, onToggle }: {
  label: string;
  contacts: CircleConnection[];
  selected: string[];
  status: "loading" | "ready" | "error";
  onToggle: (sub: string) => void;
}) {
  return <fieldset className="rounded-xl border border-[#E7E3DC] px-3 pb-2">
    <legend className="px-1 text-sm font-bold">{label}</legend>
    <div className="max-h-32 space-y-1 overflow-y-auto py-1">
      {contacts.length ? contacts.map((contact) => <label key={contact.connectionId} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={selected.includes(contact.contactSub!)} onChange={() => onToggle(contact.contactSub!)} /> {contact.displayName}
      </label>) : <p className="text-xs text-[#505965]">{status === "loading" ? "Loading your circle…" : status === "error" ? "Circle contacts are unavailable." : "No eligible circle contacts."}</p>}
    </div>
  </fieldset>;
}

// Upload only the rendered pixels. Canvas encoding discards source metadata, including GPS.
async function preparePhoto(file: File): Promise<File> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This photo couldn't be opened. Choose another image.");
  });
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser couldn't prepare the photo.");
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    for (const longestEdge of [2560, 1800, 1280, 900]) {
      const scale = Math.min(1, longestEdge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
      if (blob && blob.size <= MAX_IMAGE_UPLOAD_BYTES) {
        const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
        return new File([blob], `travel-photo.${extension}`, { type: blob.type });
      }
    }
    throw new Error("This photo couldn't be prepared for upload. Choose a smaller image.");
  } finally {
    image.close();
  }
}
