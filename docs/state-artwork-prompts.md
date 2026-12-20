# Jaau Kya? — 36 Indian States & UTs Artwork Prompt Guide

This guide defines the **Jaau Kya?** visual art direction grounded in the reference UI palette and provides **36 bespoke prompts** (all 28 Indian States + 8 Union Territories) so custom illustrations can be generated and dropped cleanly into Android and Web.

---

## 1. Master Art-Direction & Palette Prompt

### Reference Color Tokens
| Token | Hex | Usage |
|---|---|---|
| Warm Canvas | `#FAF8F5` / `#F7F8FA` | App background canvas |
| Crisp Card Sheet | `#FFFFFF` | Card borders & circular vignette frames |
| Terracotta Coral | `#E87A3D` / `#EE7A44` | Focal roofs, boats, domes, warm accents |
| Deep Charcoal | `#1C2120` / `#141923` | Crisp vector silhouettes & selected pills |
| Mint-Sky Tint | `#EAF4F4` / `#E6F3F6` | Soft sky & coastal card backdrop |
| Sage Mist | `#EAF6F0` | Soft hills & tea/meadow backdrop |
| Warm Cream | `#FFF4EA` | Heritage sandstone & sunset backdrop |
| Sunburst Gold | `#F6C84C` | Warm sun disc & lantern highlights |

### Master Style Prefix (Prepend to Every Prompt)
> **Master Style Prefix**:
> `Flat-vector editorial travel illustration inside a clean circular scenic vignette with a crisp #FFFFFF border on a #FAF8F5 warm paper background. Minimal geometric shapes, gentle layered horizons, matte pastel fills, warm #F6C84C sun disc, #E87A3D terracotta coral focal accent, #1C2120 dark charcoal micro-details, balanced negative space, zero text, zero watermarks, zero photorealism, 1:1 square aspect ratio, 1024x1024.`

---

## 2. Shipped Artwork and Responsive Crops

Every region in the shared catalog has an original AI-generated, people-free landmark or landscape illustration on Android and web. Large WebP covers are 960 × 640. Their centered 384 × 384 crops serve small region cards. The welcome scene has a wide mobile strip and a taller desktop crop. Landmark illustrations are interpretive.

[View all 36 regional illustrations](region-art-gallery.jpg).

| Surface | Large cover | Thumbnail |
| --- | --- | --- |
| Android | `res/drawable-nodpi/region_<slug_underscored>.webp` | `region_<slug_underscored>_thumb.webp` |
| Web | `public/regions/<slug>.webp` | `<slug>-thumb.webp` |

Android prefers the thumbnail for circular cards and uses the wider image on banners. Web uses a thumbnail and full-size `srcSet` for circular cards and the large version on banners and arches. Keep faces, crowds and words out of replacement artwork. Preserve open space around the landmark for centered cropping. Unrecognized region codes retain vector fallback. Register any new bundled slug in the `illustratedRegions` set in `web/src/components/RegionVectorArt.tsx`.

### Landmark selection in the shipped set

| Region | Subject | Region | Subject |
| --- | --- | --- | --- |
| Andhra Pradesh | Visakhapatnam coast | Arunachal Pradesh | Tawang Monastery |
| Assam | Kaziranga | Bihar | Mahabodhi Temple |
| Chhattisgarh | Chitrakote Falls | Goa | Basilica of Bom Jesus |
| Gujarat | Rani ki Vav | Haryana | Brahma Sarovar |
| Himachal Pradesh | Hadimba Devi Temple | Jharkhand | Hundru Falls |
| Karnataka | Hampi stone chariot | Kerala | Backwaters houseboat |
| Madhya Pradesh | Great Stupa of Sanchi | Maharashtra | Gateway of India |
| Manipur | Loktak Lake | Meghalaya | Living root bridge |
| Mizoram | Reiek hills | Nagaland | Dzukou Valley |
| Odisha | Konark Sun Temple | Punjab | Golden Temple |
| Rajasthan | Hawa Mahal | Sikkim | Alpine lake and Kanchenjunga |
| Tamil Nadu | Brihadisvara Temple | Telangana | Charminar |
| Tripura | Neermahal | Uttar Pradesh | Taj Mahal |
| Uttarakhand | Kedarnath | West Bengal | Darjeeling toy train |
| Andaman and Nicobar Islands | Radhanagar Beach | Chandigarh | Open Hand Monument |
| Dadra and Nagar Haveli and Daman and Diu | Diu Fort | Delhi | India Gate |
| Jammu and Kashmir | Dal Lake | Ladakh | Thiksey Monastery |
| Lakshadweep | Bangaram atoll | Puducherry | French Quarter |

The prompts below describe additional directions for future replacements.

---

## 3. All 28 Indian States — Bespoke Artwork Prompts

### 1. Andhra Pradesh (`IN-AP`)
- **Slug**: `andhra-pradesh` · **Android**: `region_andhra_pradesh.webp` · **Web**: `andhra-pradesh.webp`
- **Palette**: Sky `#EAF4F4`, Back `#9AC7C2`, Front `#4D8E88`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Araku Valley misty green hills meeting a calm Bay of Bengal curve with tall coastal palms, a red-terracotta fishing boat on #EAF4F4 water, and a clean stepped temple gopuram silhouette under a warm #F6C84C sun.`

### 2. Arunachal Pradesh (`IN-AR`)
- **Slug**: `arunachal-pradesh` · **Android**: `region_arunachal_pradesh.webp` · **Web**: `arunachal-pradesh.webp`
- **Palette**: Sky `#E6F3F6`, Back `#A6C2CF`, Front `#5B8296`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> High Eastern Himalayan snow-tipped peaks behind slate-blue pine ridges, a cliffside monastery with #EE7A44 coral roof trim, and delicate colorful prayer flags fluttering beneath a #F6C84C morning sun.`

### 3. Assam (`IN-AS`)
- **Slug**: `assam` · **Android**: `region_assam.webp` · **Web**: `assam.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A3CBB0`, Front `#58916C`, Accent `#E87A3D`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Sweeping #58916C terraced tea gardens overlooking a broad #E6F3F6 Brahmaputra river bend with a small #E87A3D country wooden boat, bamboo groves, and distant low misty hills.`

### 4. Bihar (`IN-BR`)
- **Slug**: `bihar` · **Android**: `region_bihar.webp` · **Web**: `bihar.webp`
- **Palette**: Sky `#FFF4EA`, Back `#D4B6A2`, Front `#9C7158`, Accent `#EE7A44`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Ancient Nalanda-inspired warm terracotta brick arches and a serene Mahabodhi-style stepped spire framed by bodhi leaves against a #FFF4EA dawn sky and #F7D168 sun.`

### 5. Chhattisgarh (`IN-CG`)
- **Slug**: `chhattisgarh` · **Android**: `region_chhattisgarh.webp` · **Web**: `chhattisgarh.webp`
- **Palette**: Sky `#EAF6F0`, Back `#B5C5A3`, Front `#6F885A`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Wide horseshoe Chitrakote-style waterfall plunging into a soft turquoise pool, bordered by #6F885A sal forest canopies, sandstone cliffs, and a tiny #E87A3D wooden coracle.`

### 6. Goa (`IN-GA`)
- **Slug**: `goa` · **Android**: `region_goa.webp` · **Web**: `goa.webp`
- **Palette**: Sky `#EAF4F4`, Back `#9AC7C2`, Front `#4D8E88`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Curved palm-lined Arabian Sea cove with terracotta-roofed Fontainhas heritage cottages in #E87A3D and #F6C84C, gentle ocean waves, and a minimalist lighthouse silhouette on a headland.`

### 7. Gujarat (`IN-GJ`)
- **Slug**: `gujarat` · **Android**: `region_gujarat.webp` · **Web**: `gujarat.webp`
- **Palette**: Sky `#FFF4EA`, Back `#D4B6A2`, Front `#9C7158`, Accent `#EE7A44`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Geometric carved Rani ki Vav stepwell arches descending toward serene water beside gleaming white Rann salt plains, a #EE7A44 circular mud-mirror bhunga hut, and a glowing #F7D168 sun.`

### 8. Haryana (`IN-HR`)
- **Slug**: `haryana` · **Android**: `region_haryana.webp` · **Web**: `haryana.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A8CBB7`, Front `#5F9278`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Tranquil Sultanpur-inspired wetland lake reflecting soft reeds, graceful migratory cranes in flight, rolling Aravalli meadows, and a warm #EE7A44 sandstone sarovar pavilion.`

### 9. Himachal Pradesh (`IN-HP`)
- **Slug**: `himachal-pradesh` · **Android**: `region_himachal_pradesh.webp` · **Web**: `himachal-pradesh.webp`
- **Palette**: Sky `#E6F3F6`, Back `#A6C2CF`, Front `#5B8296`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Layered Himalayan peaks with snow caps, tall cedar deodar pines, a cozy timber-and-stone mountain cottage with a #EE7A44 pitched roof above a winding valley stream under a #F6C84C sun.`

### 10. Jharkhand (`IN-JH`)
- **Slug**: `jharkhand` · **Android**: `region_jharkhand.webp` · **Web**: `jharkhand.webp`
- **Palette**: Sky `#EAF6F0`, Back `#B5C5A3`, Front `#6F885A`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Netarhat pine-covered plateau ridges overlooking a tall Hundru-style stepped waterfall misting into a rocky gorge, framed by #6F885A foliage and a warm #E87A3D sunset ridge.`

### 11. Karnataka (`IN-KA`)
- **Slug**: `karnataka` · **Android**: `region_karnataka.webp` · **Web**: `karnataka.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A3CBB0`, Front `#58916C`, Accent `#E87A3D`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Sculpted Hampi granite boulders and stone chariot silhouette bathed in warm #E87A3D light alongside soft #58916C Coorg coffee hills and slender palms under a #F7D168 sky disc.`

### 12. Kerala (`IN-KL`)
- **Slug**: `kerala` · **Android**: `region_kerala.webp` · **Web**: `kerala.webp`
- **Palette**: Sky `#E6F3F6`, Back `#98C6B6`, Front `#4E8E78`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Calm Alleppey backwater lagoon with a traditional kettuvallam houseboat featuring a curved #EE7A44 woven canopy, leaning coconut palms, and soft misty Munnar tea slopes in the distance.`

### 13. Madhya Pradesh (`IN-MP`)
- **Slug**: `madhya-pradesh` · **Android**: `region_madhya_pradesh.webp` · **Web**: `madhya-pradesh.webp`
- **Palette**: Sky `#FFF4EA`, Back `#DFB89A`, Front `#BE7A52`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Sanchi-inspired sandstone dome stupa and riverside Orchha chhatri cenotaphs reflected in calm river water, framed by warm #BE7A52 cliff gorges and a #F6C84C morning sun.`

### 14. Maharashtra (`IN-MH`)
- **Slug**: `maharashtra` · **Android**: `region_maharashtra.webp` · **Web**: `maharashtra.webp`
- **Palette**: Sky `#EAF6F0`, Back `#B5C5A3`, Front `#6F885A`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Dramatic flat-topped Sahyadri hill fort ramparts draped in green plateau grass, twin silver monsoon-style cascades on basalt cliffs, and a #E87A3D stone gateway arch.`

### 15. Manipur (`IN-MN`)
- **Slug**: `manipur` · **Android**: `region_manipur.webp` · **Web**: `manipur.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A8CBB7`, Front `#5F9278`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Loktak Lake dotted with floating circular green phumdi islands, a tiny #EE7A44 canoe gliding across pale teal water, and soft layered blue-green hills under a #F6C84C sun.`

### 16. Meghalaya (`IN-ML`)
- **Slug**: `meghalaya` · **Android**: `region_meghalaya.webp` · **Web**: `meghalaya.webp`
- **Palette**: Sky `#EAF6F0`, Back `#B5C5A3`, Front `#6F885A`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Lush Khasi emerald canyon with twin slender waterfalls dropping into a crystal-teal Dawki river pool, crossed by a woven living-root arch bridge and a #E87A3D wooden kayak.`

### 17. Mizoram (`IN-MZ`)
- **Slug**: `mizoram` · **Android**: `region_mizoram.webp` · **Web**: `mizoram.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A8CBB7`, Front `#5F9278`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Rolling blue-green Aizawl hilltop ridges with pastel stilted cottages featuring #EE7A44 roofs nestled among bamboo groves and sweeping mist-filled valleys.`

### 18. Nagaland (`IN-NL`)
- **Slug**: `nagaland` · **Android**: `region_nagaland.webp` · **Web**: `nagaland.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A8CBB7`, Front `#5F9278`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Dzukou-inspired emerald bamboo-grass valley waves meeting terraced hillside villages, a #EE7A44 timber community morung gable silhouette, and soft dawn clouds.`

### 19. Odisha (`IN-OD`)
- **Slug**: `odisha` · **Android**: `region_odisha.webp` · **Web**: `odisha.webp`
- **Palette**: Sky `#FFF4EA`, Back `#D4B6A2`, Front `#9C7158`, Accent `#EE7A44`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Konark-inspired carved stone temple wheel and stepped sandstone shikhara overlooking tranquil Chilika coastal lagoon waters with a #EE7A44 sailboat under a bright #F7D168 sun.`

### 20. Punjab (`IN-PB`)
- **Slug**: `punjab` · **Android**: `region_punjab.webp` · **Web**: `punjab.webp`
- **Palette**: Sky `#FFF4EA`, Back `#CBB59D`, Front `#8C6F56`, Accent `#E87A3D`, Sun `#F4BA41`
- **Prompt**: `<Master Style Prefix> Glistening #F4BA41 golden domed pavilion and white marble causeway reflected in a calm sacred sarovar pool, framed by mustard-yellow fields and warm #E87A3D heritage arches.`

### 21. Rajasthan (`IN-RJ`)
- **Slug**: `rajasthan` · **Android**: `region_rajasthan.webp` · **Web**: `rajasthan.webp`
- **Palette**: Sky `#FFF4EA`, Back `#DFB89A`, Front `#BE7A52`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Sandstone hilltop Mehrangarh-style fort battlements and scalloped #EE7A44 jharokha arches overlooking a calm Pichola lake with a small white palace island and warm desert dunes.`

### 22. Sikkim (`IN-SK`)
- **Slug**: `sikkim` · **Android**: `region_sikkim.webp` · **Web**: `sikkim.webp`
- **Palette**: Sky `#E6F3F6`, Back `#A6C2CF`, Front `#5B8296`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Majestic Kanchenjunga snow peaks glowing softly in morning light above a serene turquoise glacial Tsomgo lake, rhododendron hills, and a #EE7A44 chorten stupa with prayer flags.`

### 23. Tamil Nadu (`IN-TN`)
- **Slug**: `tamil-nadu` · **Android**: `region_tamil_nadu.webp` · **Web**: `tamil-nadu.webp`
- **Palette**: Sky `#FFF4EA`, Back `#D4B6A2`, Front `#9C7158`, Accent `#EE7A44`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Shore-temple stepped granite gopuram beside gentle #EAF4F4 Bay waves, balanced with misty #A3CBB0 Nilgiri hill slopes and a tiny #EE7A44 mountain toy-train silhouette.`

### 24. Telangana (`IN-TG`)
- **Slug**: `telangana` · **Android**: `region_telangana.webp` · **Web**: `telangana.webp`
- **Palette**: Sky `#FFF4EA`, Back `#DFB89A`, Front `#BE7A52`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Iconic four-minaret Charminar-inspired limestone gateway silhouette rising beside Golconda granite citadel walls and a tranquil lakefront promenade under a #F6C84C sunset.`

### 25. Tripura (`IN-TR`)
- **Slug**: `tripura` · **Android**: `region_tripura.webp` · **Web**: `tripura.webp`
- **Palette**: Sky `#E6F3F6`, Back `#98C6B6`, Front `#4E8E78`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Neermahal-inspired white and #EE7A44 coral lake palace floating serenely in the center of calm Rudrasagar water, framed by green bamboo hills and a gentle wooden boat.`

### 26. Uttar Pradesh (`IN-UP`)
- **Slug**: `uttar-pradesh` · **Android**: `region_uttar_pradesh.webp` · **Web**: `uttar-pradesh.webp`
- **Palette**: Sky `#FFF4EA`, Back `#CBB59D`, Front `#8C6F56`, Accent `#E87A3D`, Sun `#F4BA41`
- **Prompt**: `<Master Style Prefix> Curved stone river ghats descending to peaceful morning waters with #E87A3D wooden rowboats, arched sandstone pavilions, and glowing #F4BA41 earthen diyas along the steps.`

### 27. Uttarakhand (`IN-UK`)
- **Slug**: `uttarakhand` · **Android**: `region_uttarakhand.webp` · **Web**: `uttarakhand.webp`
- **Palette**: Sky `#E6F3F6`, Back `#A6C2CF`, Front `#5B8296`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Turquoise Himalayan river winding beneath a graceful suspension footbridge, oak-forested Rishikesh hills, and high snow-dusted peaks under a warm #F6C84C sun.`

### 28. West Bengal (`IN-WB`)
- **Slug**: `west-bengal` · **Android**: `region_west_bengal.webp` · **Web**: `west-bengal.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A3CBB0`, Front `#58916C`, Accent `#E87A3D`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Split-horizon editorial vignette combining #58916C Darjeeling tea hills and a #E87A3D heritage tram / bridge silhouette over calm river water with distant white peaks.`

---

## 4. All 8 Union Territories — Bespoke Artwork Prompts

### 29. Andaman and Nicobar Islands (`IN-AN`)
- **Slug**: `andaman-and-nicobar-islands` · **Android**: `region_andaman_and_nicobar_islands.webp` · **Web**: `andaman-and-nicobar-islands.webp`
- **Palette**: Sky `#E6F3F6`, Back `#8EC9D4`, Front `#3F8E9E`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Crescent white-sand Radhanagar cove bordered by dense coastal palms, layered #8EC9D4 and #3F8E9E turquoise coral lagoon bands, and a small #EE7A44 outrigger boat.`

### 30. Chandigarh (`IN-CH`)
- **Slug**: `chandigarh` · **Android**: `region_chandigarh.webp` · **Web**: `chandigarh.webp`
- **Palette**: Sky `#EAF6F0`, Back `#A8CBB7`, Front `#5F9278`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Clean modernist concrete pavilion arches beside tranquil Sukhna Lake water, tree-lined rose garden paths, a #EE7A44 lakeside boat, and distant Shivalik hills.`

### 31. Dadra and Nagar Haveli and Daman and Diu (`IN-DH`)
- **Slug**: `dadra-and-nagar-haveli-and-daman-and-diu` · **Android**: `region_dadra_and_nagar_haveli_and_daman_and_diu.webp` · **Web**: `dadra-and-nagar-haveli-and-daman-and-diu.webp`
- **Palette**: Sky `#EAF4F4`, Back `#9AC7C2`, Front `#4D8E88`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Coastal Diu sea-fort bastions in warm cream stone beside a crisp white lighthouse with #E87A3D stripes, swaying palms, and calm #EAF4F4 sea waves.`

### 32. Delhi (`IN-DL`)
- **Slug**: `delhi` · **Android**: `region_delhi.webp` · **Web**: `delhi.webp`
- **Palette**: Sky `#FFF4EA`, Back `#D4B6A2`, Front `#9C7158`, Accent `#EE7A44`, Sun `#F7D168`
- **Prompt**: `<Master Style Prefix> Red sandstone & white marble Humayun-inspired dome and arched gateway framed by leafy #5F9278 Lodhi garden trees, symmetrical reflection pool, and a #F7D168 sun.`

### 33. Jammu and Kashmir (`IN-JK`)
- **Slug**: `jammu-and-kashmir` · **Android**: `region_jammu_and_kashmir.webp` · **Web**: `jammu-and-kashmir.webp`
- **Palette**: Sky `#E6F3F6`, Back `#A6C2CF`, Front `#5B8296`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Mirror-still Dal Lake reflecting snow-clad Pir Panjal peaks, a carved wooden shikara with a #EE7A44 striped awning, floating lotus leaves, and golden chinar silhouettes.`

### 34. Ladakh (`IN-LA`)
- **Slug**: `ladakh` · **Android**: `region_ladakh.webp` · **Web**: `ladakh.webp`
- **Palette**: Sky `#E6F3F6`, Back `#A6C2CF`, Front `#5B8296`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Dramatic ochre-and-slate high-altitude desert mountains cradling deep azure Pangong lake water, a whitewashed cliffside Thiksey monastery with #EE7A44 trim, and crisp sky.`

### 35. Lakshadweep (`IN-LD`)
- **Slug**: `lakshadweep` · **Android**: `region_lakshadweep.webp` · **Web**: `lakshadweep.webp`
- **Palette**: Sky `#E6F3F6`, Back `#8EC9D4`, Front `#3F8E9E`, Accent `#EE7A44`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Ring-shaped coral atoll island seen in soft editorial perspective, glowing #8EC9D4 reef shallows, slender leaning palms, and a #EE7A44 Minicoy lighthouse tower.`

### 36. Puducherry (`IN-PY`)
- **Slug**: `puducherry` · **Android**: `region_puducherry.webp` · **Web**: `puducherry.webp`
- **Palette**: Sky `#EAF4F4`, Back `#9AC7C2`, Front `#4D8E88`, Accent `#E87A3D`, Sun `#F6C84C`
- **Prompt**: `<Master Style Prefix> Warm mustard-#F6C84C and #E87A3D White Town colonial arched facades draped in bougainvillea, overlooking a stone seaside promenade and calm #EAF4F4 Bay horizon.`
