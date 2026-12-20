"use client";

import { useEffect, useState, type FormEvent } from "react";
import { INDIA_REGIONS, SPOT_CATEGORIES, type Spot, type SpotCategory } from "@jaaukya/shared";
import type { AuthSession } from "@/lib/auth";
import { createAdminCuratedSpot, fetchRegionSpots, uploadPhoto, validateImageFile } from "@/lib/api";
import { ApiClientError, toConsumerErrorMessage } from "@/lib/errors";

const input = "mt-1 block w-full rounded-xl border border-[#D9DFE4] bg-white px-3 py-2.5 text-sm font-normal text-[#141923]";
const button = "rounded-full border border-[#CBD3D7] px-4 py-2 text-sm font-semibold disabled:opacity-50";
type Artwork = { id?:string; file?:File; url:string };

function ArtworkPreview({item,label}:{item:Artwork;label:string}) {
  const [url,setUrl] = useState(item.url);
  useEffect(()=>{
    if (!item.file) {setUrl(item.url); return;}
    const local = URL.createObjectURL(item.file);
    setUrl(local);
    return ()=>URL.revokeObjectURL(local);
  },[item]);
  return url ? <img src={url} alt={label} className="aspect-[16/9] w-full rounded-xl object-cover" /> : <span>Preview unavailable</span>;
}

export function DestinationEditor({session,onSaved}:{session:AuthSession;onSaved:()=>Promise<void>}) {
  const [code,setCode] = useState("IN-HP");
  const [query,setQuery] = useState("");
  const [list,setList] = useState<Spot[]>([]);
  const [loading,setLoading] = useState(true);
  const [version,setVersion] = useState(0);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [selected,setSelected] = useState<Spot|null|undefined>(undefined);
  const [images,setImages] = useState<Artwork[]>([]);
  const [formKey,setFormKey] = useState(0);
  const [dirty,setDirty] = useState(false);
  const region = INDIA_REGIONS.find(r=>r.code===code);
  useEffect(()=>{
    let live = true;
    setLoading(true);
    setList([]);
    fetchRegionSpots(session,code).then(rows=>{
      if (live) setList(rows.filter(s=>s.source==="curated").sort((a,b)=>a.name.localeCompare(b.name)));
    }).catch(err=>{if (live) setError(toConsumerErrorMessage(err));})
      .finally(()=>{if(live) setLoading(false);});
    return ()=>{live=false;};
  },[code,session,version]);

  function open(place:Spot|null|undefined) {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return false;
    setDirty(false);
    setError("");
    setNotice("");
    setFormKey(n=>n+1);
    setSelected(place);
    setImages(place?.mediaIds.map((id,i)=>({id,url:place.photoUrls[i] ?? ""})) ?? []);
    return true;
  }

  function addImages(files:File[]) {
    setError("");
    if (files.length + images.length > 6) return setError("Choose up to six images in total.");
    for (const file of files) {
      const issue = validateImageFile(file);
      if (issue) return setError(issue);
    }
    setImages(old=>[...old,...files.map(file=>({file,url:""}))]);
    setDirty(true);
  }

  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const read = (key:string)=>String(data.get(key)??"").trim();
    const published = read("visibility")==="published";
    const tags = [...new Set(read("tags").split(",").map(t=>t.trim()).filter(Boolean))];
    const lat = read("lat"), lng = read("lng");
    if (!!lat !== !!lng) return setError("Enter both coordinates or leave both blank.");
    if (tags.length>10 || tags.some(tag=>tag.length>32)) return setError("Use up to ten tags of 32 characters each.");
    if (selected?.moderationStatus==="active" && !published && !window.confirm("Unpublish this place for travellers?")) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const mediaIds:string[] = [];
      for (const [index,item] of images.entries()) {
        if (item.id) mediaIds.push(item.id);
        else if (item.file) {
          const uploaded = await uploadPhoto(session,item.file,"spot","catalog-"+code);
          mediaIds.push(uploaded.mediaId);
          setImages(old=>old.map((entry,i)=>i===index?{id:uploaded.mediaId,url:uploaded.previewUrl}:entry));
        }
      }
      const result = await createAdminCuratedSpot(session,{
        regionCode:code,name:read("name"),category:read("category") as SpotCategory,
        city:read("city"),address:read("address"),summary:read("summary"),tags,mediaIds,published,
        coordinates:lat?{lat:Number(lat),lng:Number(lng)}:undefined,
        expectedRevision:selected?.catalogRevision ?? 0,
      },selected?.id);
      setNotice(result.spot.name + (published?" is now published.":" is saved and hidden from travellers."));
      setSelected(undefined);
      setImages([]);
      setDirty(false);
      setQuery("");
      setVersion(v=>v+1);
      await onSaved();
    } catch(err) {
      setError(err instanceof ApiClientError && err.statusCode===409
        ?"Someone updated this place. Reload the catalogue and reopen the place before saving."
        :toConsumerErrorMessage(err));
    } finally {setBusy(false);}
  }

  const filtered = list.filter(place=>[place.name,place.city,place.category,...place.tags].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="mt-5 rounded-3xl bg-white p-4 text-[#141923] sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-extrabold">Destination catalogue</h2>
      <button type="button" className={button} disabled={busy} onClick={()=>{if(open(undefined))setVersion(v=>v+1);}}>Reload catalogue</button>
    </div>
    {notice && <p role="status" className="my-3 rounded-xl bg-[#EAF6F0] p-3 text-sm">{notice}</p>}
    <div className="mt-5 grid items-start gap-6 lg:grid-cols-[minmax(230px,1fr)_2fr]">
      <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm font-semibold">
        <label className="block">State or Union Territory
          <select className={input} value={code} onChange={e=>{if(open(undefined)){setCode(e.target.value);setQuery("");setLoading(true);}}}>
            {INDIA_REGIONS.map(r=><option key={r.code} value={r.code}>{r.name}</option>)}
          </select>
        </label>
        <input aria-label="Find a destination" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search places, cities or tags" className={input}/>
        <button className="w-full rounded-full bg-[#141923] py-3 text-white" onClick={()=>open(null)}>Add a place</button>
        <div className="max-h-56 space-y-2 overflow-auto lg:max-h-[580px]">
          {loading ? <p>Loading places…</p> : !filtered.length ? <p>No matching places.</p> :
            filtered.map(place=><button key={place.id} onClick={()=>open(place)} aria-pressed={selected?.id===place.id}
              className="flex w-full items-center gap-3 rounded-xl bg-[#FAF8F5] p-3 text-left aria-pressed:bg-[#FCE0CE]">
              {place.photoUrls[0] && <img src={place.photoUrls[0]} alt="" className="h-12 w-12 rounded-lg object-cover"/>}
              <span className="min-w-0 break-words">{place.name}<span className="block text-xs font-normal">{place.city} · {place.moderationStatus==="active"?"Published":"Hidden"}</span></span>
            </button>)}
        </div>
      </fieldset>
      <div className="min-w-0">
        {error && <p role="alert" className="mb-3 rounded-xl bg-[#FFF0E5] p-3 text-sm text-[#90360E]">{error}</p>}
        {selected===undefined ? <p className="rounded-2xl bg-[#FAF8F5] p-6 text-sm">Choose a place in {region?.name} to update its details and artwork, or add a new place.</p> :
          <form key={formKey} onSubmit={save} onChange={()=>setDirty(true)}>
            <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm font-semibold">
              <legend className="mb-3 text-lg font-bold">{selected?"Edit place":"New place"} · {region?.name}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>Place name<input required name="name" minLength={2} maxLength={120} defaultValue={selected?.name} className={input}/></label>
                <label>Category<select name="category" defaultValue={selected?.category??"nature"} className={input}>{SPOT_CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
                <label>Town or city<input name="city" required maxLength={80} defaultValue={selected?.city} className={input}/></label>
                <label>Address<input name="address" maxLength={240} defaultValue={selected?.address} className={input}/></label>
                <label>Latitude<input name="lat" type="number" min={-90} max={90} step="any" defaultValue={selected?.coordinates?.lat} className={input}/></label>
                <label>Longitude<input name="lng" type="number" min={-180} max={180} step="any" defaultValue={selected?.coordinates?.lng} className={input}/></label>
              </div>
              <label className="block">Description<textarea name="summary" required minLength={5} maxLength={600} rows={4} defaultValue={selected?.summary} className={input}/></label>
              <label className="block">Tags, separated by commas<input name="tags" defaultValue={selected?.tags.join(", ")} className={input}/></label>
              <div className="space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
                <label className="block">Artwork and gallery
                  <span className="mt-1 block text-xs font-normal">Choose up to six JPG, PNG or WebP images, each up to 5 MB. For covers, use a landscape illustration without people or lettering. Keep the landmark near the centre.</span>
                  <input type="file" className={input} multiple accept="image/jpeg,image/png,image/webp" onChange={e=>{addImages(Array.from(e.target.files??[]));e.target.value="";}}/>
                </label>
                {images.map((item,i)=><div key={item.id??i} className={i?"grid items-center gap-2 sm:grid-cols-2":""}>
                  <ArtworkPreview item={item} label={i?"Gallery image "+i:"Cover preview"}/>
                  <div className="flex flex-wrap items-center gap-2 py-2">
                    {i===0?<span>Cover</span>:<button type="button" className={button} onClick={()=>{setImages([item,...images.filter(x=>x!==item)]);setDirty(true);}}>Make cover</button>}
                    <button type="button" className={button} onClick={()=>{setImages(images.filter(x=>x!==item));setDirty(true);}}>Remove</button>
                  </div>
                </div>)}
              </div>
              <label className="block">Visibility<select name="visibility" defaultValue={selected?.moderationStatus==="active"?"published":"hidden"} className={input}>
                <option value="hidden">Hidden from travellers</option><option value="published">Published</option>
              </select></label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="rounded-full bg-[#141923] px-5 py-3 text-white">{busy?"Saving…":"Save place"}</button>
                <button type="button" className={button} onClick={()=>open(undefined)}>Cancel</button>
              </div>
            </fieldset>
          </form>}
      </div>
    </div>
  </section>;
}
