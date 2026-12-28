"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Camera, ChevronDown, Clapperboard, Grid2X2, Images, MapPin, MapPinned, Search, UserRound, X } from "lucide-react";
import { INDIA_REGIONS, type CommunityThread, type IndiaRegion, type UserProfile } from "@jaaukya/shared";
import { Suspense, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { PhotoComposer } from "@/components/gallery/PhotoComposer";
import { PhotoGridCard, PhotoPost, PhotoComments, type GalleryAuthor } from "@/components/gallery/PhotoPost";
import { GestureHint } from "@/components/ui/GestureHint";
import { Tooltip } from "@/components/ui/Tooltip";
import { fetchPhotoFeed, fetchRegions, toggleThreadHelpful } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

export default function GalleryPage() {
  return <AuthGate>{({ session, profile, signOut }) => (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      <Suspense fallback={<p role="status" className="p-5 text-sm">Loading stories…</p>}>
        <GalleryEntry session={session} profile={profile} />
      </Suspense>
    </AppShell>
  )}</AuthGate>;
}

function GalleryEntry({ session, profile }: { session: AuthSession; profile: UserProfile }) {
  const ownPhotos = useSearchParams().get("photos") === "mine";
  return <TravelGallery key={ownPhotos ? "mine" : "all"} session={session} profile={profile} ownPhotos={ownPhotos} />;
}

type GalleryAlbum = { id: string; destination?: string };

function TravelGallery({ session, profile, ownPhotos }: { session: AuthSession; profile: UserProfile; ownPhotos: boolean }) {
  const [regions, setRegions] = useState<readonly IndiaRegion[]>(INDIA_REGIONS);
  const [draft, setDraft] = useState("");
  const [q, setQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(draft.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [draft]);
  const [regionCode, setRegionCode] = useState("");
  const [author, setAuthor] = useState<GalleryAuthor | null>(() => ownPhotos ? { sub: profile.userSub, name: profile.displayName, avatarUrl: profile.avatarUrl } : null);
  const [album, setAlbum] = useState<GalleryAlbum | null>(null);
  const [view, setView] = useState<"grid" | "feed">("grid");
  const [posts, setPosts] = useState<CommunityThread[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [composer, setComposer] = useState(false);
  const [commentPost, setCommentPost] = useState<CommunityThread | null>(null);
  const [jumpTo, setJumpTo] = useState("");
  const [pendingLikes, setPendingLikes] = useState<Set<string>>(new Set());
  const feed = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const authorSub = author?.sub;
  const albumId = album?.id;
  const region = regions.find((item) => item.code === regionCode);
  const regionLabel = region?.name || "All India";

  useEffect(() => {
    let active = true;
    void fetchRegions(session).then((result) => {
      if (active && result.regions.length) {
        const fetched = new Map(result.regions.map((item) => [item.code, item]));
        setRegions(INDIA_REGIONS.map((item) => fetched.get(item.code) ?? item));
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    const id = ++request.current;
    setLoading(true);
    setLoadingMore(false);
    setLoadError("");
    setPosts([]);
    setCursor(undefined);
    void fetchPhotoFeed(session, { regionCode, authorSub, albumId, q }).then((result) => {
      if (id !== request.current) return;
      setPosts(result.threads);
      setCursor(result.nextCursor);
    }).catch((err) => {
      if (id === request.current) setLoadError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    }).finally(() => {
      if (id === request.current) setLoading(false);
    });
    return () => { request.current++; };
  }, [session, regionCode, authorSub, albumId, reload, q]);

  useEffect(() => {
    const container = feed.current;
    if (view !== "feed" || !container) return;
    if (jumpTo) {
      const article = document.getElementById(`photo-${jumpTo}`);
      if (article) {
        container.scrollTop += article.getBoundingClientRect().top - container.getBoundingClientRect().top;
        article.focus({ preventScroll: true });
      }
      setJumpTo("");
    }
  }, [view, jumpTo]);

  function selectRegion(code: string) {
    setRegionCode(code);
    setView("grid");
    setCommentPost(null);
    setNotice("");
  }

  function selectAuthor(selected: GalleryAuthor | null) {
    setDraft("");
    setQuery("");
    setAuthor(selected);
    setAlbum(null);
    setRegionCode("");
    setView("grid");
    setCommentPost(null);
    setNotice("");
  }

  function openAlbum(selected: GalleryAlbum | null) {
    selectAuthor(null);
    setAlbum(selected);
  }

  async function loadMore() {
    if (!cursor || loadingMore) return;
    const id = request.current;
    setLoadingMore(true);
    setLoadError("");
    try {
      const result = await fetchPhotoFeed(session, { regionCode, authorSub, albumId, cursor, q });
      if (id !== request.current) return;
      setPosts((current) => [...current, ...result.threads.filter((post) => !current.some((item) => item.id === post.id))]);
      setCursor(result.nextCursor);
    } catch (err) {
      if (id === request.current) setLoadError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    } finally {
      if (id === request.current) setLoadingMore(false);
    }
  }

  async function like(post: CommunityThread) {
    if (pendingLikes.has(post.id)) return;
    setPendingLikes((current) => new Set([...current, post.id]));
    setNotice("");
    try {
      const result = await toggleThreadHelpful(session, post.id);
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, liked: result.likedByUser, likeCount: result.likeCount } : item));
    } catch (err) {
      setNotice(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setPendingLikes((current) => new Set([...current].filter((id) => id !== post.id)));
    }
  }

  function published(post: CommunityThread) {
    selectAuthor({ sub: profile.userSub, name: profile.displayName, avatarUrl: profile.avatarUrl });
    setComposer(false);
    setReload((current) => current + 1);
    setNotice(post.moderationStatus === "active" ? "Your photo post was published." : "Your photo post was submitted for review.");
  }

  return <div className="space-y-5 pb-6">
    <header className="relative isolate overflow-hidden rounded-[28px] bg-[#153C33] text-white sm:rounded-[34px]">
      <img src={`/regions/${region?.slug || "ladakh"}.webp`} alt="" className="pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-center" fetchPriority="high" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#132C26] via-[#132C26]/85 to-[#132C26]/25" />
      <div className="relative flex min-h-32 flex-col justify-end gap-5 px-5 py-7 sm:min-h-40 sm:flex-row sm:items-end sm:justify-between sm:px-8 sm:py-8">
        <div className="max-w-md">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Travel Stories</h1>
          <p className="mt-2 text-sm font-medium text-white/90 sm:text-base">Find travelers, places and ideas for your next trip.</p>
        </div>
        <button type="button" aria-expanded={composer} onClick={() => setComposer((current) => !current)} className="inline-flex min-h-11 w-fit shrink-0 items-center gap-2 rounded-full bg-[#FFE2B5] px-5 py-2.5 text-sm font-extrabold text-[#332419] hover:bg-[#FFF1D7]">
          <Camera size={18} aria-hidden="true" /> Share photos
        </button>
      </div>
    </header>

    <label className="flex items-center gap-3 rounded-full border border-[#EAE4DA] bg-white px-4 py-3 focus-within:ring-2 focus-within:ring-[#EE7A44]">
      <Search size={19} aria-hidden />
      <input type="search" aria-label="Search stories by people, places or keywords" placeholder="People, places or keywords" maxLength={100}
        className="w-full min-w-0 bg-transparent outline-none" value={draft} onChange={event => { setDraft(event.target.value); setView("grid"); }} />
    </label>
    {q && !author && <div className="flex gap-2 overflow-x-auto">
      {[...new Map(posts.filter(post => post.authorName.toLowerCase().includes(q.replace(/^@/, "").toLowerCase()))
        .map(post => [post.authorSub, post] as const)).values()].slice(0, 8).map(post => (
        <button key={post.authorSub} type="button" onClick={() => selectAuthor({ sub: post.authorSub, name: post.authorName, avatarUrl: post.authorAvatarUrl })}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold">
          <UserRound size={16} aria-hidden />{post.authorName}
        </button>
      ))}
    </div>}
    {composer && <PhotoComposer session={session} regions={regions} initialRegion={regionCode || profile.homeRegionCode || INDIA_REGIONS[0].code} onClose={() => setComposer(false)} onPublish={published} />}
    {notice && <p role="status" className="rounded-xl bg-[#EAF4EF] px-4 py-3 text-sm font-bold text-[#153C33]">{notice}</p>}

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <RegionPicker regions={regions} code={regionCode} onChange={selectRegion} />
        {author ? <button type="button" onClick={() => selectAuthor(null)} aria-label={`Clear ${author.name}'s profile filter`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#E8F0E9] px-3.5 text-sm font-extrabold text-[#153C33]">
          <UserRound size={16} /> {author.sub === profile.userSub ? "My photos" : author.name} <X size={14} />
        </button> : <button type="button" onClick={() => selectAuthor({ sub: profile.userSub, name: profile.displayName, avatarUrl: profile.avatarUrl })} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-3.5 text-sm font-bold text-[#424D48] hover:bg-[#E8F0E9]">
          <UserRound size={16} /> My photos
        </button>}
      </div>
      <div aria-label="Story view" role="group" className="flex gap-0.5 rounded-full border border-[#EAE4DA] bg-white p-1">
        <Tooltip label="Browse stories in a grid">
          <button type="button" aria-pressed={view === "grid"} onClick={() => setView("grid")} className={viewStyle(view === "grid")}><Grid2X2 size={16} /> Grid</button>
        </Tooltip>
        <Tooltip label="Full-screen Reels view · Double-tap ♥">
          <button type="button" aria-pressed={view === "feed"} onClick={() => setView("feed")} className={viewStyle(view === "feed")}><Clapperboard size={16} /> Feed</button>
        </Tooltip>
      </div>
    </div>

    {posts.length > 0 && view === "grid" && (
      <GestureHint
        storageKey="stories_grid_context_hint"
        text="Tip: Right-click or hold any story card for quick like & share"
      />
    )}

    {album && <section aria-label="Shared trip album" className="flex items-center justify-between gap-3 rounded-[24px] border border-[#EAE4DA] bg-white p-4">
      <div>
        <h2 className="flex items-center gap-2 font-extrabold"><MapPinned size={18} aria-hidden="true" />{album.destination ? `${album.destination} shared album` : "Shared trip album"}</h2>
        <p className="mt-1 text-sm text-[#505965]">Each photo follows the sharing settings chosen by its contributor.</p>
      </div>
      <button type="button" onClick={() => openAlbum(null)} aria-label="Close album filter" className="rounded-full bg-[#FAF8F5] p-2"><X size={18} /></button>
    </section>}

    {author && <section aria-label="Traveler profile" className="flex items-center gap-3 rounded-[24px] border border-[#EAE4DA] bg-white p-4">
      {author.avatarUrl ? <img src={author.avatarUrl} alt="" className="h-11 w-11 rounded-full object-cover" /> : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E8F0E9] font-extrabold text-[#153C33]">{author.name.charAt(0).toUpperCase()}</span>}
      <div><h2 className="font-extrabold">{author.name}</h2><p className="text-sm text-[#505965]">{author.sub === profile.userSub ? "Your photo posts" : "Traveler photos"}</p></div>
    </section>}

    <section aria-label={`Photos in ${regionLabel}`} aria-busy={loading}>
      {loading ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="status"><span className="sr-only">Loading photos</span>{[0, 1, 2].map((item) => <div key={item} className="aspect-[4/5] animate-pulse rounded-[22px] bg-[#EAE4DA] motion-reduce:animate-none" />)}</div>
      : posts.length ? view === "grid" ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {posts.map((post) => <PhotoGridCard key={post.id} post={post} regionName={regions.find((item) => item.code === post.regionCode)?.name ?? post.regionCode} onOpen={() => { setJumpTo(post.id); setView("feed"); }} onLike={() => void like(post)} />)}
      </div> : <div ref={feed} tabIndex={0} aria-label="Vertical story feed" className="relative mx-auto h-[min(710px,74dvh)] min-h-[380px] max-w-xl snap-y snap-mandatory space-y-4 overflow-y-auto overscroll-contain rounded-[28px] bg-[#FAF8F5] p-1">
        {posts.map((post) => (
          <PhotoPost
            key={post.id}
            post={post}
            session={session}
            isOwn={post.authorSub === profile.userSub || profile.role === "admin"}
            region={regions.find((item) => item.code === post.regionCode)}
            likedPending={pendingLikes.has(post.id)}
            onLike={() => void like(post)}
            onComments={() => setCommentPost(post)}
            onAuthor={selectAuthor}
            onAlbum={openAlbum}
            onUpdated={(updated) => {
              setPosts((cur) => cur.map((p) => (p.id === updated.id ? updated : p)));
              setNotice("Story updated.");
            }}
            onDeleted={(deletedId) => {
              setPosts((cur) => cur.filter((p) => p.id !== deletedId));
              setNotice("Story deleted.");
            }}
            onShareNotice={(msg) => setNotice(msg)}
          />
        ))}
      </div> : !loadError && <div className="rounded-[26px] border border-[#EAE4DA] bg-white px-5 py-12 text-center">
        <Images className="mx-auto text-[#39745E]" size={36} aria-hidden="true" />
        <h2 className="mt-3 text-lg font-extrabold">{q ? "No matching stories" : region ? `No photos from ${region.name} yet` : "No photos yet"}</h2>
        {q ? <button type="button" className="mt-3 underline" onClick={() => setDraft("")}>Clear search</button> : author && author.sub !== profile.userSub ? <p className="mt-1 text-sm text-[#505965]">This traveler has no visible photos here.</p> : <button type="button" onClick={() => setComposer(true)} className="mt-4 rounded-full bg-[#E8F0E9] px-4 py-2 text-sm font-extrabold text-[#153C33]">Share a photo</button>}
      </div>}
      {loadError && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0E5] px-4 py-3 text-sm font-bold text-[#8B3D14]">{loadError} {!cursor && <button type="button" className="underline" onClick={() => setReload((current) => current + 1)}>Retry</button>}</p>}
      {cursor && <div className="mt-4 text-center"><button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="rounded-full bg-[#E8F0E9] px-5 py-2.5 text-sm font-extrabold text-[#153C33] disabled:opacity-50">{loadingMore ? "Loading…" : "Load more photos"}</button></div>}
    </section>
    {commentPost && <PhotoComments key={commentPost.id} session={session} post={commentPost} onClose={() => setCommentPost(null)} onCount={(count) => setPosts((current) => current.map((item) => item.id === commentPost.id ? { ...item, commentCount: count } : item))} />}
    <p className="text-right text-sm text-[#505965]"><Link href={region ? `/regions/${region.slug}` : "/explore"} className="font-bold underline decoration-[#A6C2AE] underline-offset-4">{region ? `Explore ${region.name}` : "Explore regional guides"}</Link></p>
  </div>;
}

const viewStyle = (selected: boolean) => `inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-extrabold ${selected ? "bg-[#153C33] text-white" : "text-[#505965] hover:bg-[#E8F0E9]"}`;

function RegionPicker({ regions, code, onChange }: { regions: readonly IndiaRegion[]; code: string; onChange: (code: string) => void }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = regions.find((region) => region.code === code);
  const term = search.toLowerCase().trim();
  const results = regions.filter((region) => `${region.name} ${region.code}`.toLowerCase().includes(term));

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function choose(value: string) {
    onChange(value);
    setOpen(false);
    trigger.current?.focus();
  }

  return <div ref={picker} className="relative" onKeyDown={(event) => {
    if (event.key === "Escape" && open) { setOpen(false); trigger.current?.focus(); }
  }}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls="gallery-regions" onClick={() => { setSearch(""); setOpen((current) => !current); }} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#EAE4DA] bg-white px-3.5 text-sm font-extrabold text-[#153C33] hover:bg-[#E8F0E9]">
      <MapPin size={16} aria-hidden="true" /> {selected?.name ?? "All India"} <ChevronDown size={16} aria-hidden="true" />
    </button>
    {open && <div id="gallery-regions" className="absolute left-0 top-full z-20 mt-2 w-[min(83vw,310px)] rounded-2xl border border-[#EAE4DA] bg-white p-2.5 shadow-xl">
      <label className="flex items-center gap-2 rounded-xl bg-[#FAF8F5] px-3 py-2 text-[#505965]"><Search size={17} aria-hidden="true" /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search states or union territories" placeholder="Search states or union territories" className="min-w-0 grow bg-transparent text-sm outline-none" /></label>
      <div className="mt-1.5 max-h-60 overflow-y-auto">
        {(!term || "all india".includes(term)) && <button type="button" aria-pressed={!code} onClick={() => choose("")} className="block w-full rounded-lg px-3 py-2 text-left text-sm font-bold aria-pressed:bg-[#E8F0E9] hover:bg-[#FAF8F5]">All India</button>}
        {results.map((region) => <button type="button" key={region.code} aria-pressed={region.code === code} onClick={() => choose(region.code)} className="block w-full rounded-lg px-3 py-2 text-left text-sm font-bold aria-pressed:bg-[#E8F0E9] hover:bg-[#FAF8F5]">{region.name}</button>)}
        {!results.length && !"all india".includes(term) && <p className="px-3 py-2 text-sm text-[#505965]">No matching regions.</p>}
      </div>
    </div>}
  </div>;
}
