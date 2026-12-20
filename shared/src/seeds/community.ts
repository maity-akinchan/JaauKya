import { CommunityThread } from "../v2-schemas.js";

const SEED_TS = "2026-01-12T10:30:00.000Z";

function starterThread(
  id: string,
  regionCode: string,
  postType: CommunityThread["postType"],
  title: string,
  body: string,
  tags: string[],
  _legacyLikeCount: number,
  spotId?: string,
  spotName?: string
): CommunityThread {
  // Curated local guides begin with honest zero likes/replies until real authenticated members engage.
  return {
    id,
    regionCode,
    title,
    body,
    postType,
    authorSub: "jaaukya-curated",
    authorName: "Jaau Kya? Local Guides",
    authorRole: "traveler",
    authorType: "curated_starter",
    isCuratedStarter: true,
    moderationStatus: "active",
    spotId,
    spotName,
    mediaIds: [],
    photoUrls: [],
    tags,
    likeCount: 0,
    commentCount: 0,
    createdAt: SEED_TS,
  };
}

export const SEEDED_COMMUNITY_THREADS: readonly CommunityThread[] = [
  // IN-AP
  starterThread(
    "thread-ap-1",
    "IN-AP",
    "tip",
    "Morning Vistadome train timing from Visakhapatnam to Araku",
    "Book the early morning Vistadome coach a few weeks ahead so the group sits together through the Borra tunnel stretch and arrives in Araku before midday.",
    ["train", "araku", "planning"],
    19
  ),
  starterThread(
    "thread-ap-2",
    "IN-AP",
    "spot_highlight",
    "Freshly roasted Eastern Ghats beans at Araku Tribal Coffee House",
    "Stop by for pour-overs and pick up whole-bean packs directly supporting local growers before heading to the Padmapuram gardens.",
    ["coffee", "araku"],
    15,
    "spot-ap-araku-coffee",
    "Araku Tribal Coffee House"
  ),

  // IN-AR
  starterThread(
    "thread-ar-1",
    "IN-AR",
    "tip",
    "Inner Line Permit checklist before entering Arunachal Pradesh",
    "Keep digital and printed copies of your ILP and government photo ID ready at Bhalukpong or Dirang check-posts to avoid delays.",
    ["permits", "tawang", "checklist"],
    24
  ),
  starterThread(
    "thread-ar-2",
    "IN-AR",
    "spot_highlight",
    "Quiet morning prayer bells at Tawang Monastery",
    "Arriving before 8 AM lets travelers see the main courtyard while monks prepare butter tea and morning chants.",
    ["monastery", "tawang"],
    21,
    "spot-ar-tawang-monastery",
    "Tawang Galden Namgyal Lhatse"
  ),

  // IN-AS
  starterThread(
    "thread-as-1",
    "IN-AS",
    "discussion",
    "Nimati Ghat ferry timings for a smooth Majuli island crossing",
    "Ferry schedules shift seasonally, so confirm the morning boat slot at Jorhat the evening before and leave buffer for return crossings.",
    ["majuli", "ferry", "timing"],
    18
  ),
  starterThread(
    "thread-as-2",
    "IN-AS",
    "spot_highlight",
    "Traditional Assamese thali stops along Guwahati's Uzan Bazar",
    "Brahmaputra Kitchen is an easy family lunch stop after visiting the riverfront ghats, with vegetarian and local fish thalis.",
    ["food", "guwahati"],
    16,
    "spot-as-guwahati-thali",
    "Brahmaputra Kitchen"
  ),

  // IN-BR
  starterThread(
    "thread-br-1",
    "IN-BR",
    "tip",
    "Combining Rajgir ropeway and Nalanda ruins in one day",
    "Start at Nalanda Mahavihara right when gates open at 9 AM, then take an afternoon cab 15 km south to Rajgir's Vishwa Shanti Stupa.",
    ["nalanda", "rajgir", "itinerary"],
    14
  ),
  starterThread(
    "thread-br-2",
    "IN-BR",
    "spot_highlight",
    "Evening lamp lighting at Mahabodhi Temple Complex",
    "Phones and cameras stay at the cloakroom counter, making the walk around the Bodhi tree calm and unhurried for families.",
    ["bodh-gaya", "spiritual"],
    22,
    "spot-br-mahabodhi",
    "Mahabodhi Temple Complex"
  ),

  // IN-CG
  starterThread(
    "thread-cg-1",
    "IN-CG",
    "discussion",
    "Planning a 3-day Bastar craft and waterfall loop from Jagdalpur",
    "Pair Chitrakote Falls in the late afternoon with a morning visit to Kondagaon artisan workshops so travel stays under 90 minutes per leg.",
    ["bastar", "jagdalpur", "loop"],
    13
  ),
  starterThread(
    "thread-cg-2",
    "IN-CG",
    "spot_highlight",
    "Watching artisans cast Dokra bell-metal in Kondagaon",
    "Workshop families happily demonstrate the lost-wax clay molding process before you browse finished pieces.",
    ["crafts", "kondagaon"],
    12,
    "spot-cg-bastar-haat",
    "Kondagaon Bell-Metal Craft Market"
  ),

  // IN-GA
  starterThread(
    "thread-ga-1",
    "IN-GA",
    "tip",
    "Comparing North Goa heritage lanes vs South Goa quiet beaches",
    "First-time groups often split 2 nights near Panaji's Fontainhas for cafes and forts, then 2 nights in Palolem or Agonda for calm mornings.",
    ["goa", "planning", "stays"],
    29
  ),
  starterThread(
    "thread-ga-2",
    "IN-GA",
    "spot_highlight",
    "Early morning pastries in Panaji's Fontainhas quarter",
    "Walk the ochre and indigo lanes before 10 AM and stop at Fontainhas Heritage Bakehouse for fresh poi and coffee.",
    ["fontainhas", "cafe"],
    23,
    "spot-ga-fontainhas-bakery",
    "Fontainhas Heritage Bakehouse"
  ),

  // IN-GJ
  starterThread(
    "thread-gj-1",
    "IN-GJ",
    "tip",
    "Full-moon dates and permit desk notes for White Rann of Kutch",
    "Keep an online Bhirandiyara permit printout handy and confirm tent-city shuttle timings if staying outside Dhordo.",
    ["kutch", "permits", "planning"],
    20
  ),
  starterThread(
    "thread-gj-2",
    "IN-GJ",
    "spot_highlight",
    "Exploring Rani ki Vav stepwell levels in Patan",
    "Morning light illuminates the upper pavilions cleanly; take a local heritage guide at the entrance to spot the carved Dashavatara panels.",
    ["patan", "stepwell"],
    19,
    "spot-gj-rani-ki-vav",
    "Rani ki Vav Stepwell"
  ),

  // IN-HR
  starterThread(
    "thread-hr-1",
    "IN-HR",
    "discussion",
    "Easy Chandigarh-Pinjore-Morni Hills weekend drive ideas",
    "Pinjore Gardens works well as a half-day heritage picnic stop on the way toward Morni Hills or Kalka.",
    ["weekend", "pinjore", "family"],
    11
  ),
  starterThread(
    "thread-hr-2",
    "IN-HR",
    "spot_highlight",
    "Terraced water channels at Yadavindra Mughal Gardens",
    "Late afternoon visits showcase the illuminated pavilions and shaded mango orchards without rushing.",
    ["gardens", "pinjore"],
    10,
    "spot-hr-pinjore",
    "Yadavindra Mughal Gardens"
  ),

  // IN-HP
  starterThread(
    "thread-hp-1",
    "IN-HP",
    "tip",
    "Overnight Volvo pickup points & transfer buffers in Manali",
    "Always confirm whether your stay is near Mall Road or Old Manali—autos from the ISBT or Patlikuhal drop point need 30–45 minutes of buffer.",
    ["manali", "bus", "pickup"],
    34
  ),
  starterThread(
    "thread-hp-2",
    "IN-HP",
    "spot_highlight",
    "Quiet riverside breakfast at Cedar Trail Cafe in Old Manali",
    "Great spot for groups comparing day plans over siddu, fresh bread, and kahwa away from Mall Road crowds.",
    ["old-manali", "cafe"],
    26,
    "spot-hp-old-manali-cafe",
    "Cedar Trail Cafe & Bakehouse"
  ),

  // IN-JH
  starterThread(
    "thread-jh-1",
    "IN-JH",
    "tip",
    "Day-trip timing from Ranchi to Hundru and Jonha Falls",
    "Leave Ranchi by 8 AM so you can visit both Hundru and Jonha comfortably and return well before dusk.",
    ["ranchi", "waterfalls", "day-trip"],
    14
  ),
  starterThread(
    "thread-jh-2",
    "IN-JH",
    "spot_highlight",
    "Morning viewpoints near Netarhat Pine Ridge Lodge",
    "Magnolia Point and Upper Ghaghri are within short driving range of the pine ridge guesthouses.",
    ["netarhat", "stay"],
    12,
    "spot-jh-netarhat-lodge",
    "Netarhat Pine Ridge Lodge"
  ),

  // IN-KA
  starterThread(
    "thread-ka-1",
    "IN-KA",
    "discussion",
    "Renting bicycles vs hiring an auto for Hampi's Royal Enclosure",
    "With parents or mixed-age groups, a full-day electric rickshaw or auto covers Vittala Temple and Hemakuta Hill comfortably between breaks.",
    ["hampi", "family", "transport"],
    25
  ),
  starterThread(
    "thread-ka-2",
    "IN-KA",
    "spot_highlight",
    "Morning estate walks at Madikeri Shade-Coffee Homestay",
    "Ask your host for a walk through the pepper vines and coffee drying yards right after traditional akki rotti breakfast.",
    ["coorg", "coffee"],
    21,
    "spot-ka-coorg-estate",
    "Madikeri Shade-Coffee Homestay"
  ),

  // IN-KL
  starterThread(
    "thread-kl-1",
    "IN-KL",
    "tip",
    "Choosing between an overnight houseboat and day shikara in Alleppey",
    "If someone in your group prefers spacious hotel rooms at night, a 4-hour morning shikara cruise through narrow village canals pairs nicely with a homestay.",
    ["alleppey", "backwaters", "family"],
    27
  ),
  starterThread(
    "thread-kl-2",
    "IN-KL",
    "spot_highlight",
    "Spiced tea breaks in Fort Kochi's Jew Town lanes",
    "Jew Town Spice Courtyard Cafe sits right along the antique-shop lane, ideal between Santa Cruz Basilica and the Chinese fishing nets.",
    ["fort-kochi", "cafe"],
    22,
    "spot-kl-fort-kochi-cafe",
    "Jew Town Spice Courtyard Cafe"
  ),

  // IN-MP
  starterThread(
    "thread-mp-1",
    "IN-MP",
    "tip",
    "Pairing Jhansi train arrivals with a peaceful Orchha weekend",
    "Orchha is just 25 minutes by auto from Jhansi Junction, making it one of central India's easiest heritage breaks without long highway rides.",
    ["orchha", "train", "heritage"],
    17
  ),
  starterThread(
    "thread-mp-2",
    "IN-MP",
    "spot_highlight",
    "Evening chhatri reflections along the Betwa in Orchha",
    "Walk down to Kanchana Ghat an hour before sunset for clear reflections of the cenotaphs on the river.",
    ["orchha", "monument"],
    19,
    "spot-mp-orchha-chhatris",
    "Orchha Betwa Cenotaphs"
  ),

  // IN-MH
  starterThread(
    "thread-mh-1",
    "IN-MH",
    "discussion",
    "Two-day Ajanta and Ellora itinerary from Chhatrapati Sambhajinagar",
    "Check closed days before booking—Ajanta closes on Mondays and Ellora closes on Tuesdays, so schedule them on consecutive days.",
    ["ajanta", "ellora", "planning"],
    23
  ),
  starterThread(
    "thread-mh-2",
    "IN-MH",
    "spot_highlight",
    "Art galleries and coffee breaks in Mumbai's Kala Ghoda",
    "Kala Ghoda Courtyard Roasters is a calm midpoint when walking between Jehangir Art Gallery and Horniman Circle.",
    ["mumbai", "cafe"],
    18,
    "spot-mh-kala-ghoda-cafe",
    "Kala Ghoda Courtyard Roasters"
  ),

  // IN-MN
  starterThread(
    "thread-mn-1",
    "IN-MN",
    "tip",
    "Early morning visits to Loktak Lake and Ima Keithel",
    "Visit Ima Keithel around 9 AM as stalls open, then drive an hour south to Sendra Hill for panoramic Loktak views.",
    ["imphal", "loktak", "itinerary"],
    15
  ),
  starterThread(
    "thread-mn-2",
    "IN-MN",
    "spot_highlight",
    "Handloom textiles at Ima Keithel Women's Market",
    "Look for handwoven phanek borders and bamboo kitchenware crafted by local cooperatives across Manipur.",
    ["imphal", "market"],
    14,
    "spot-mn-ima-keithel",
    "Ima Keithel Women's Market"
  ),

  // IN-ML
  starterThread(
    "thread-ml-1",
    "IN-ML",
    "tip",
    "Splitting Shillong city cafes and Sohra canyon trails",
    "Base in Laitumkhrah for music cafes and evening walks, then hire a local cab for a 2-night Sohra and Mawlynnong loop.",
    ["shillong", "sohra", "planning"],
    25
  ),
  starterThread(
    "thread-ml-2",
    "IN-ML",
    "spot_highlight",
    "Indie playlists and Khasi platters in Laitumkhrah",
    "Laitumkhrah Acoustic Kitchen stays lively on weekend evenings with local musicians and warm ginger tea.",
    ["shillong", "cafe"],
    20,
    "spot-ml-shillong-cafe",
    "Laitumkhrah Acoustic Kitchen"
  ),

  // IN-MZ
  starterThread(
    "thread-mz-1",
    "IN-MZ",
    "discussion",
    "Staying in Aizawl and planning a half-day hike to Reiek Peak",
    "Reiek is roughly 75 minutes west of Aizawl; pair the ridge trail with a traditional lunch at the heritage village.",
    ["aizawl", "reiek", "itinerary"],
    12
  ),
  starterThread(
    "thread-mz-2",
    "IN-MZ",
    "spot_highlight",
    "Puan handlooms along Aizawl's Zarkawt and Bara Bazaar",
    "Shopkeepers gladly explain traditional Mizo weave motifs and match shawls or stoles for gifts.",
    ["aizawl", "handloom"],
    11,
    "spot-mz-bara-bazaar",
    "Bara Bazaar Handloom Stalls"
  ),

  // IN-NL
  starterThread(
    "thread-nl-1",
    "IN-NL",
    "tip",
    "Guided village walks in Khonoma near Kohima",
    "Hire a local youth guide at the Khonoma gate to learn about terraced alder farming and traditional stone morungs.",
    ["khonoma", "kohima", "culture"],
    17
  ),
  starterThread(
    "thread-nl-2",
    "IN-NL",
    "spot_highlight",
    "Trying authentic Naga dishes in Kohima",
    "Naga Heritage Kitchen offers mild and classic spice levels so everyone at the table can sample bamboo-shoot curries.",
    ["kohima", "food"],
    15,
    "spot-nl-kohima-kitchen",
    "Naga Heritage Kitchen"
  ),

  // IN-OD
  starterThread(
    "thread-od-1",
    "IN-OD",
    "tip",
    "Bhubaneswar–Puri–Konark heritage triangle timing",
    "Take the coastal Marine Drive from Puri to Konark early morning so you reach the Sun Temple before afternoon tour buses.",
    ["konark", "puri", "triangle"],
    20
  ),
  starterThread(
    "thread-od-2",
    "IN-OD",
    "spot_highlight",
    "Meeting pattachitra painters in Raghurajpur village",
    "Walk through the shaded lanes and buy palm-leaf etchings directly from family studios.",
    ["raghurajpur", "crafts"],
    16,
    "spot-od-raghurajpur",
    "Raghurajpur Pattachitra Village"
  ),

  // IN-PB
  starterThread(
    "thread-pb-1",
    "IN-PB",
    "tip",
    "Visiting Sri Harmandir Sahib before sunrise vs late evening",
    "Early dawn (4:30–6:30 AM) offers peaceful reflection along the sarovar, while evening visits highlight the illuminated walkways.",
    ["amritsar", "spiritual", "timing"],
    28
  ),
  starterThread(
    "thread-pb-2",
    "IN-PB",
    "spot_highlight",
    "Crisp Amritsari kulcha stops near Hall Bazaar",
    "Pair a morning heritage walk with stuffed tandoor kulchas and lassi along the old-city lanes.",
    ["amritsar", "food"],
    24,
    "spot-pb-hall-bazaar",
    "Old Amritsar Kulcha & Phulkari Lane"
  ),

  // IN-RJ
  starterThread(
    "thread-rj-1",
    "IN-RJ",
    "tip",
    "Jaipur monument combo ticket and morning Amer Fort entry",
    "Pick up the composite monument ticket at Amer Fort at 8 AM—it covers Hawa Mahal, Nahargarh, and Jantar Mantar across two days.",
    ["jaipur", "tickets", "heritage"],
    31
  ),
  starterThread(
    "thread-rj-2",
    "IN-RJ",
    "spot_highlight",
    "Lakeside evening views from Pichola Courtyard Haveli",
    "Staying near Lal Ghat lets families walk to Bagore Ki Haveli's evening cultural show without parking hassles.",
    ["udaipur", "haveli"],
    23,
    "spot-rj-udaipur-haveli",
    "Pichola Courtyard Haveli"
  ),

  // IN-SK
  starterThread(
    "thread-sk-1",
    "IN-SK",
    "tip",
    "Documents needed in Gangtok for Tsomgo Lake & Nathula permits",
    "Carry two passport photos and original voter ID or passport per traveler; tour operators submit permits one day ahead.",
    ["sikkim", "gangtok", "permits"],
    22
  ),
  starterThread(
    "thread-sk-2",
    "IN-SK",
    "spot_highlight",
    "Evening walks along car-free MG Marg in Gangtok",
    "Benches, bakeries, and local tea rooms make MG Marg an effortless evening hangout for all ages.",
    ["gangtok", "cafe"],
    19,
    "spot-sk-mg-marg",
    "MG Marg Pedestrian Promenade"
  ),

  // IN-TN
  starterThread(
    "thread-tn-1",
    "IN-TN",
    "discussion",
    "Nilgiri Mountain Railway booking window for Ooty trips",
    "Heritage toy-train seats from Mettupalayam to Coonoor open 120 days prior; book early or ride the scenic Coonoor–Ooty shuttle.",
    ["ooty", "train", "nilgiris"],
    21
  ),
  starterThread(
    "thread-tn-2",
    "IN-TN",
    "spot_highlight",
    "Filter coffee and temple-tank walks in Mylapore",
    "Start at Kapaleeshwarar Temple at 7 AM and cross the street for brass-tumbler filter coffee and pongal.",
    ["chennai", "mylapore", "food"],
    18,
    "spot-tn-mylapore-coffee",
    "Mylapore Brass Dabara Coffee Spot"
  ),

  // IN-TG
  starterThread(
    "thread-tg-1",
    "IN-TG",
    "tip",
    "Pairing Golconda Fort with Chowmahalla Palace in Hyderabad",
    "Visit Chowmahalla Palace in the morning while halls are quiet, then head to Golconda Fort around 3:30 PM for sunset from the summit.",
    ["hyderabad", "itinerary", "fort"],
    18
  ),
  starterThread(
    "thread-tg-2",
    "IN-TG",
    "spot_highlight",
    "Lac bangles and Irani chai near Charminar",
    "Wander through Laad Bazaar's bright bangle stalls and pause for Osmania biscuits with Irani chai.",
    ["hyderabad", "market"],
    16,
    "spot-tg-laad-bazaar",
    "Laad Bazaar & Irani Chai Lane"
  ),

  // IN-TR
  starterThread(
    "thread-tr-1",
    "IN-TR",
    "discussion",
    "Boat timings to reach Neermahal Palace from Melaghar",
    "Shared rowboats and motorboats run from Rajghat jetty near Agartala; plan an afternoon visit to see the evening illumination.",
    ["neermahal", "tripura", "boat"],
    12
  ),
  starterThread(
    "thread-tr-2",
    "IN-TR",
    "spot_highlight",
    "Walking the stone-carved ridges of Unakoti",
    "Stone staircases weave past huge rock reliefs shaded by bamboo groves—wear grippy walking shoes.",
    ["unakoti", "heritage"],
    13,
    "spot-tr-unakoti",
    "Unakoti Bas-Relief Hills"
  ),

  // IN-UP
  starterThread(
    "thread-up-1",
    "IN-UP",
    "tip",
    "Sunrise boat rides and Sarnath half-day trip from Varanasi",
    "Catch a sunrise boat from Assi Ghat toward Manikarnika, rest midday, and take an afternoon cab to Sarnath's peaceful stupa park.",
    ["varanasi", "sarnath", "ghats"],
    30
  ),
  starterThread(
    "thread-up-2",
    "IN-UP",
    "spot_highlight",
    "Sunset across the Yamuna at Mehtab Bagh",
    "Even after visiting the Taj Mahal inside, Mehtab Bagh across the river offers a serene garden perspective at dusk.",
    ["agra", "monument"],
    25,
    "spot-up-taj-east",
    "Taj Mahal & Mehtab Bagh Axis"
  ),

  // IN-UK
  starterThread(
    "thread-uk-1",
    "IN-UK",
    "tip",
    "Avoiding Rishikesh highway bottlenecks on weekend arrivals",
    "Take the morning Shatabdi to Haridwar or Dehradun and use local shuttle cabs into Tapovan to skip highway parking queues.",
    ["rishikesh", "train", "timing"],
    26
  ),
  starterThread(
    "thread-uk-2",
    "IN-UK",
    "spot_highlight",
    "Deodar trails and waffles in Mussoorie's Landour",
    "Skip the main Mall Road rush and walk the quiet Chakkar loop around Landour Char Dukan.",
    ["mussoorie", "landour", "cafe"],
    24,
    "spot-uk-landour-bakery",
    "Landour Char Dukan Bakehouse"
  ),

  // IN-WB
  starterThread(
    "thread-wb-1",
    "IN-WB",
    "tip",
    "Darjeeling toy-train joyride vs NJP–Darjeeling shared jeep",
    "Travel up via Kurseong in a pre-booked cab for flexibility, then book the 2-hour Batasia Loop steam joyride separately in Darjeeling.",
    ["darjeeling", "toy-train", "planning"],
    27
  ),
  starterThread(
    "thread-wb-2",
    "IN-WB",
    "spot_highlight",
    "Afternoon adda at Kolkata's College Street Coffee House",
    "Climb the wooden stairs after browsing College Street bookstalls for classic infusion coffee and kobiraji cutlets.",
    ["kolkata", "cafe", "books"],
    22,
    "spot-wb-college-street",
    "College Street Coffee House"
  ),

  // IN-AN
  starterThread(
    "thread-an-1",
    "IN-AN",
    "tip",
    "Inter-island ferry booking tips between Port Blair, Havelock & Neil",
    "Book morning catamaran tickets at least two weeks out and keep a 3-hour buffer before your return flight at Port Blair.",
    ["andaman", "ferry", "planning"],
    25
  ),
  starterThread(
    "thread-an-2",
    "IN-AN",
    "spot_highlight",
    "Shaded padauk trees behind Radhanagar Beach",
    "Arrive around 3:30 PM for uncrowded shoreline walks and watch colors shift across the western horizon.",
    ["havelock", "beach"],
    23,
    "spot-an-radhanagar",
    "Radhanagar Crescent Shoreline"
  ),

  // IN-CH
  starterThread(
    "thread-ch-1",
    "IN-CH",
    "discussion",
    "Walking Sector 17 plazas, Rock Garden, and Sukhna Lake in a weekend",
    "Chandigarh's grid makes cycling between Rose Garden, Sector 17, and Sukhna Lake effortless with dedicated cycle tracks.",
    ["chandigarh", "cycling", "weekend"],
    14
  ),
  starterThread(
    "thread-ch-2",
    "IN-CH",
    "spot_highlight",
    "Maze courtyards at Nek Chand Rock Garden",
    "Allow at least 90 minutes to wander through all three sculpture phases with kids and parents.",
    ["chandigarh", "art"],
    15,
    "spot-ch-rock-garden",
    "Nek Chand Rock Garden"
  ),

  // IN-DH
  starterThread(
    "thread-dh-1",
    "IN-DH",
    "tip",
    "Weekend coastal break in Diu & Moti Daman",
    "Rent bicycles near Diu town to ride cleanly between Diu Fort, St. Paul's Church, and Nagoa Beach.",
    ["diu", "daman", "cycling"],
    12
  ),
  starterThread(
    "thread-dh-2",
    "IN-DH",
    "spot_highlight",
    "Sea breeze along Diu Fort's eastern ramparts",
    "The wide stone walkways facing Panikota Fort are great for quiet late-afternoon strolls.",
    ["diu", "fort"],
    11,
    "spot-dh-diu-fort",
    "Diu Sea Fort & Ramparts"
  ),

  // IN-DL
  starterThread(
    "thread-dl-1",
    "IN-DL",
    "tip",
    "Using Delhi Metro Violet & Yellow lines for a stress-free heritage day",
    "Combine Lal Quila, Chandni Chowk, and Khan Market/Lodhi Gardens seamlessly via Metro without traffic delays.",
    ["delhi", "metro", "heritage"],
    28
  ),
  starterThread(
    "thread-dl-2",
    "IN-DL",
    "spot_highlight",
    "Weekend earth-market strolls at Sunder Nursery beside Humayun's Tomb",
    "Pair the Mughal monument visit with shaded picnic lawns and artisan food stalls next door at Sunder Nursery.",
    ["delhi", "gardens"],
    24,
    "spot-dl-humayun-tomb",
    "Humayun's Tomb & Sunder Nursery"
  ),

  // IN-JK
  starterThread(
    "thread-jk-1",
    "IN-JK",
    "tip",
    "Confirming Srinagar houseboat ghat pickup and shikara transfer rates",
    "Ask your houseboat host which Ghat number to meet at along Boulevard Road and confirm included shikara crossings upfront.",
    ["srinagar", "houseboat", "checklist"],
    26
  ),
  starterThread(
    "thread-jk-2",
    "IN-JK",
    "spot_highlight",
    "Shaded chinar terraces at Nishat Bagh",
    "Twelve ascending garden terraces face Dal Lake directly—morning visits offer tranquil photo spots.",
    ["srinagar", "gardens"],
    21,
    "spot-jk-nishat-bagh",
    "Nishat Bagh Chinar Terraces"
  ),

  // IN-LA
  starterThread(
    "thread-la-1",
    "IN-LA",
    "tip",
    "Spending your first 48 hours resting in Leh before Nubra or Pangong",
    "Plan light town walks and Leh Palace visits on Days 1–2 so everyone acclimates gradually before crossing Khardung La.",
    ["ladakh", "leh", "acclimatization"],
    33
  ),
  starterThread(
    "thread-la-2",
    "IN-LA",
    "spot_highlight",
    "Morning chants and Indus valley views at Thiksey Monastery",
    "Thiksey is 35 minutes from Leh town; stay for butter tea and explore the Maitreya Buddha hall.",
    ["ladakh", "monastery"],
    25,
    "spot-la-thiksey",
    "Thiksey Cliffside Monastery"
  ),

  // IN-LD
  starterThread(
    "thread-ld-1",
    "IN-LD",
    "tip",
    "Entry permit timeline for Lakshadweep island visits",
    "Apply for your Lakshadweep entry permit and police clearance certificate 3–4 weeks ahead through the official portal or authorized package.",
    ["lakshadweep", "permits", "planning"],
    19
  ),
  starterThread(
    "thread-ld-2",
    "IN-LD",
    "spot_highlight",
    "Glass-bottom boat rides over Agatti Coral Lagoon",
    "Even non-swimmers in the family can spot reef fish and sea turtles clearly from shallow lagoon boats.",
    ["agatti", "lagoon"],
    17,
    "spot-ld-agatti-lagoon",
    "Agatti Coral Lagoon"
  ),

  // IN-PY
  starterThread(
    "thread-py-1",
    "IN-PY",
    "discussion",
    "Walking White Town architecture & booking Auroville Visitor Centre",
    "Morning hours are quietest in White Town's Rue Suffren; register a day prior online if your group wants a Matrimandir viewing pass.",
    ["puducherry", "white-town", "auroville"],
    22
  ),
  starterThread(
    "thread-py-2",
    "IN-PY",
    "spot_highlight",
    "Fresh croissants and courtyard coffee on Rue Suffren",
    "Rue Suffren Bougainvillea Cafe makes an easy breakfast anchor before strolling Goubert Avenue Promenade.",
    ["puducherry", "cafe"],
    20,
    "spot-py-white-town-cafe",
    "Rue Suffren Bougainvillea Cafe"
  ),
];
