# Jaau Kya? — v2 System Design & Architecture

## 1. Problem Statement & Core Product Boundary

**Jaau Kya?** is a consumer Indian travel planning and regional exploration community platform spanning **all 28 Indian States and 8 Union Territories (36 regions)** across native Android (`app/`) and Web (`web/`), powered by a serverless AWS backend in **`ap-south-1` (Mumbai)**.

The platform brings together three workflows under one roof:
1. **Collaborative Trip Planning & Dependency Engine**: Travelers choose from 12+ predefined Indian trip plans or create custom trips, manage quotes, options, and assigned checklist checks with deterministic invalidation, and publish privacy-projected snapshots to parents.
2. **Unified Onboarding, Profile & Family/Friends Circle**: Both `traveler` and `parent` roles onboard into the same consumer experience, manage their profile and preferred language (`en-IN`, `hi-IN`, `bn-IN`, `hinglish`), build their Family & Friends circle, and explore/contribute across all 36 regions.
3. **36-Region Discovery, Curated Community & AI Search**: Each state and UT provides dedicated screens, bundled palette-matched scenic artwork, categorized visiting spots (hotels, monuments, restaurants, cafes, nature, spiritual, markets), ratings/highlights, photo sharing, AI-moderated regional community threads, Amazon Location Places v2 discovery, and AI-synthesized place search and upcoming events.

### Non-Negotiable Product & Engineering Guardrails
- **Zero User-Facing Infrastructure Branding**: Consumer Android and Web UI copy, labels, tooltips, and error banners never expose internal cloud service or architecture terms (`AWS`, `Cognito`, `Bedrock`, `Transcribe`, `Comprehend`, `DynamoDB`, `EventBridge`, `Lambda`, `S3`, `Location Service`, etc.).
- **Consumer-Friendly Error Handling**: All API failures return a structured `ApiErrorEnvelope` containing a calm `consumerMessage` (e.g., `"Unable to fetch, try again later"`, `"Couldn't save your changes, try again later"`, `"Unable to upload photo right now, try again later"`), never raw HTTP status codes or stack traces.
- **Zero Unreliable Weather or Safety Commitments**: Seeded datasets, AI system prompts, moderation guards, and UI copy never output weather forecasts, temperature claims, road-open guarantees, or numerical "safety scores." They use seasonal month ranges (`"Oct–Mar"`) and transparent check progress (`"5 of 7 checks answered"`).
- **Strict Fail-Closed Authentication & RBAC**: Both Web and Android clients require a configured, reachable backend and a verified, non-expired Cognito JWT before exposing any application screen. Zero guest mode, zero offline fake-write fallback. Users may self-select only `"traveler"` or `"parent"`; `"admin"` privileges are derived strictly from Cognito JWT `cognito:groups`, suspended accounts (`accountStatus = "suspended"`) are blocked across every handler (`403 ACCOUNT_SUSPENDED`), and private `profile`/`trip` media downloads enforce strict ownership/membership/parent-grant authorization.
- **Realistic Data Only**: Curated starter spots and starter regional threads initialize honestly at `0` ratings, `0` highlights, and `0` likes (`"New"` badge in UI until real users interact). Trip templates contain zero fabricated friend names or pre-answered phone checks, and new users start with an empty trip list until they save a trip to the backend.
- **Strict Parent Trip Proposal Privacy Boundary**: When parents review a shared `Version` snapshot of a traveler's trip, `FamilyFn` and `AssistantFn` strictly enforce `projectFamilyVersion` — hiding private checklist items (`visible = false`), unconsented traveler identities (`Traveler 1`), internal plan alternatives, and private quote URLs (`price.link`).

---

## 2. High-Level AWS Architecture (`ap-south-1` Mumbai)

```mermaid
flowchart TD
    A["Android App (Kotlin + Compose)"] --> C["Amazon Cognito User Pool (admin / traveler / parent)"]
    B["Web App (Next.js 15)"] --> C
    A --> D["API Gateway HTTP API (Cognito JWT Authorizer)"]
    B --> D

    D --> L1["TripsFn (Dependency Engine + Optimistic Lock)"]
    D --> L2["FamilyFn (Privacy Projection + SNS)"]
    D --> L3["AssistantFn (Bedrock Q&A + Transcribe SigV4)"]
    D --> L4["UpdatesFn (Quick Check-ins + Scheduler)"]
    D --> L5["ProfileFn (Profile + Circle + Cognito Group Sync)"]
    D --> L6["SpotsFn (Regions, Spots, Ratings, Highlights)"]
    D --> L7["CommunityFn (Regional Threads, Comments & Reports)"]
    D --> L8["MediaFn (S3 Presign PUT & Authorized Re-sign GET)"]
    D --> L9["SearchEventsFn (Hybrid Place Search + Events)"]
    D --> L11["AdminFn (Governance, User Status, Moderation & Audit)"]

    L1 & L2 & L3 & L4 & L5 & L6 & L7 & L8 & L9 & L11 --> DB[("DynamoDB JaauKyaTable + GSI1 + PITR")]

    L6 & L7 & L8 & L9 --> S3[("S3 JaauKyaMediaBucket (Private + Presigned)")]
    A -. "Direct HTTPS PUT (Presigned)" .-> S3
    B -. "Direct HTTPS PUT (Presigned)" .-> S3

    L3 & L6 & L7 & L9 --> BR["Amazon Bedrock (Converse: amazon.nova-lite-v1:0)"]
    L6 & L7 --> CMP["Amazon Comprehend (DetectPiiEntities)"]
    L6 & L9 --> LOC["Amazon Location Places v2 (geo-places:SearchText)"]
    L9 --> WEB["Configurable Web Search (Tavily / Serper / Brave)"]

    L3 -. "SigV4 Presigned WS URL (120s)" .-> B
    B --> TS["Amazon Transcribe Streaming (hi-IN / en-IN / bn-IN)"]

    L4 --> EB["EventBridge Scheduler (One-Shot Reminders)"]
    EB --> L10["ReminderDispatcherFn"]
    L2 & L10 --> SNS["Amazon SNS (Family Notifications)"]
    L1 & L2 & L3 & L4 & L5 & L6 & L7 & L8 & L9 & L10 & L11 --> CW["CloudWatch Logs (14d), X-Ray & 6 Alarms"]
```

---

## 3. Data Modeling — Single-Table DynamoDB (`JaauKyaTable`)

`JaauKyaTable` uses on-demand billing (`PAY_PER_REQUEST`), Point-in-Time Recovery (PITR), AWS-managed encryption, and a single overloaded Global Secondary Index (`GSI1`: `GSI1PK`, `GSI1SK`, `ALL` projection).

### 3.1 v1 Trip & Family Access Patterns (Preserved)
| Access Pattern | Key / Index | Notes |
|---|---|---|
| Fetch trip metadata & active draft | `PK = TRIP#<tripId>`, `SK = META` | Stores monotonic `revision` integer |
| Optimistic concurrent trip save | `PK = TRIP#<tripId>`, `SK = META` | `ConditionExpression: revision = :expected` (`409` on race) |
| List traveler's trips | `GSI1PK = USER#<subId>`, `GSI1SK begins_with TRIP#` | $O(k)$ lookup without table scans |
| Verify traveler membership | `PK = TRIP#<tripId>`, `SK = MEMBER#<subId>` | Point lookup before mutations |
| List parent proposal inbox | `GSI1PK = USER#<parentSub>`, `GSI1SK begins_with PARENT_TRIP#` | Excludes revoked grants |
| Read immutable family snapshot | `PK = TRIP#<tripId>`, `SK = VERSION#<00001>` | Transactional write with `PARENT#` grant |
| List quick check-in updates | `PK = TRIP#<tripId>`, `SK begins_with UPDATE#` | Reverse chronological |
| Reminder idempotency check | `PK = TRIP#<tripId>`, `SK = REMINDER#<id>` | Skips dispatch if a newer `UPDATE#` exists |

### 3.2 v2 Profile, Circle, Spots, Community & Media Access Patterns
| Entity | `PK` | `SK` | `GSI1PK` | `GSI1SK` | Design Notes |
|---|---|---|---|---|---|
| User Profile | `USER#<subId>` | `PROFILE` | `EMAIL#<lowercaseEmail>` | `PROFILE` | Role (`traveler` \| `parent`), displayName, homeCity, language, onboardingCompleted; `GSI1` resolves email → `sub` |
| Family & Friends Circle | `USER#<subId>` | `CIRCLE#<connId>` | — | — | Resolves `contactSub` via `EMAIL#` GSI1 if email matches a registered user |
| Spot (Community / Materialized) | `REGION#<code >` | `SPOT#<spotId>` | `SPOT#<spotId>` | `META` | `GSI1` enables $O(1)$ lookup by `spotId`; stores `mediaIds[]`, `ratingSum`, `ratingCount`, `highlightCount` |
| Spot Rating | `SPOT#<spotId>` | `RATING#<subId>` | — | — | Stores `rating` (1–5); re-rating updates `ratingSum = ratingSum - oldRating + newRating` idempotently without inflating `ratingCount` |
| Spot Highlight | `SPOT#<spotId>` | `HIGHLIGHT#<subId>` | — | — | Toggleable bookmark/highlight per user; updates `highlightCount` |
| Community Thread | `REGION#<code >` | `THREAD#<createdAt>#<threadId>` | `THREAD#<threadId>` | `META` | Chronological region feed; stores `mediaIds[]`, `commentCount`, `authorType` |
| Thread Comment | `THREAD#<threadId>` | `COMMENT#<createdAt>#<commentId>` | — | — | Chronological replies on both user and materialized starter threads |
| Media Metadata | `MEDIA#<mediaId>` | `META` | `USER#<subId>` | `MEDIA#<createdAt>` | Tracks S3 `objectKey`, `scope`, `targetId`, `contentType`, `ownerSub` |
| Content Report | `REPORT#<reportId>` | `META` | `REPORTS` | `REPORT#<createdAt>#<reportId>` | User-submitted spot/thread/comment reports feeding the Admin Moderation Queue |
| Admin Audit Entry | `ADMIN#AUDIT` | `AUDIT#<createdAt>#<auditId>` | — | — | Append-only governance log recording actor, action, target, reason, and timestamp |

### 3.3 Materialization of Curated Starters & Location Places
Curated seed spots (`SEEDED_SPOTS`), curated starter threads (`SEEDED_COMMUNITY_THREADS`), and Amazon Location Places results (`source: "amazon-location"`) are not bulk-copied into DynamoDB upfront. Instead, on a user's first rating, highlight, or comment against a seeded or Location item, `DynamoTripRepository` atomically materializes the item into `REGION#<code> / SPOT#<id>` (or `THREAD#<id>`) via `ConditionExpression: attribute_not_exists(PK)` before applying the rating/highlight/comment mutation. Reads merge DynamoDB records over the in-memory seed array so materialized counters and ratings always win.

---

## 4. Cold-Start Curation & Seed Parity Architecture

To eliminate empty states across all 36 Indian states and union territories:
- **Single Source of Truth (`shared/src/seeds/`)**:
  - `regions.ts`: **36 regions** (**28 States** + **8 Union Territories**) with ISO-style codes (`IN-HP`, `IN-GA`, `IN-DL`, etc.), slugs, macro-zones, capitals, seasonal month ranges, centroids, highlights, and palette-matched `visualTheme` tokens.
  - `trip-templates.ts`: **12 predefined famous Indian trip templates** plus `createTripFromRegionTemplate(regionCode)` covering any of the 36 regions.
  - `spots.ts`: **77 curated spots** (minimum 2 per state/UT spanning `hotel`, `monument`, `restaurant`, `cafe`, `nature`, `spiritual`, `market`).
  - `community.ts`: **72 curated starter threads** (`isCuratedStarter: true`, `authorType: "curated_starter"`) spanning `discussion`, `tip`, and `spot_highlight`.
  - `events.ts`: **36 curated seasonal/cultural events** across regions.
- **Deterministic Seed Export**: `npm run build --workspace=shared` runs `shared/scripts/export-seeds.mjs`, emitting `shared/dist/jaaukya_seeds.json` so Android (`app/src/main/res/raw/jaaukya_seeds.json`) stays parity-locked with backend and web seeds.
- **Explicit Labeling**: Starter posts and highlights render with `"Curated Starter"` / `"Local Tip"` / `"Curated Highlight"` badges, visually distinguished from real user posts (`authorType: "traveler" | "parent"`).

---

## 5. Media Upload & Re-Sign Pipeline

```mermaid
sequenceDiagram
    participant Client as Android / Web
    participant MediaFn as MediaFn Lambda
    participant DB as DynamoDB
    participant S3 as S3 JaauKyaMediaBucket
    participant ReadFn as SpotsFn / CommunityFn / SearchEventsFn

    Client->>MediaFn: POST /v1/media/presign { scope, targetId, contentType, fileSizeBytes }
    MediaFn->>DB: Put MEDIA#<mediaId> / META (ownerSub, objectKey, contentType)
    MediaFn-->>Client: { mediaId, objectKey, uploadUrl (PUT 15m), previewUrl (GET 15m) }
    Client->>S3: HTTP PUT uploadUrl (Content-Type signed, <= 5 MiB)
    Client->>ReadFn: POST /v1/regions/{code}/spots or /threads { ..., mediaIds: [mediaId] }
    ReadFn->>DB: Validate mediaId exists & ownerSub == auth.sub
    Note over ReadFn,S3: Store immutable mediaIds[] in DynamoDB (never expiring URLs)
    ReadFn->>S3: Hydrate fresh 15-minute presigned GET URLs into photoUrls[] on read
```

- **Bucket Security**: `JaauKyaMediaBucket` enforces `BlockPublicAccess.BLOCK_ALL`, `S3_MANAGED` encryption, `enforceSSL: true`, CORS (`PUT`, `GET`, `HEAD` with `allowedHeaders: ["*"]` for native Android & Web uploads), and a 7-day lifecycle expiration rule on `tmp/`.
- **Ownership & Size Controls**: `MediaFn` validates MIME types (`image/jpeg`, `image/png`, `image/webp`) and max size (`5 MiB`), scopes object keys to `media/{scope}/{sub}/{targetId}/{mediaId}.{ext}`, and enforces `rec.ownerSub === auth.sub` before attaching any `mediaId` to a spot or thread.
- **Re-Signing**: `GET /v1/media/{mediaId}` issues a fresh 15-minute presigned `GET` URL (or `302` redirect when `?redirect=true`).

---

## 6. AI Moderation, Location Places v2 & Search Synthesis

### 6.1 Three-Layer Content Moderation (`AwsModerationService`)
Applied to all user-created spots, rating notes, community threads, and comments:
1. **Deterministic Local Guard (`moderateTextLocally`)**: Fast regex check in `@jaaukya/shared` catching empty input, Indian/global phone numbers, emails, Aadhaar/PAN patterns, slurs/profanity (English/Hindi/Hinglish), spam links, and weather/safety promises.
2. **Amazon Comprehend PII Detection (`comprehend:DetectPiiEntities`)**: Scans up to 5,000 characters in `ap-south-1` for sensitive PII (`PHONE`, `EMAIL`, `ADDRESS`, `IN_AADHAAR`, `IN_PERMANENT_ACCOUNT_NUMBER`, `PASSPORT_NUMBER`, bank/card numbers) with a 4.5s timeout. *(Note: `comprehend:DetectToxicContent` is intentionally NOT used because it is unsupported in `ap-south-1` and English-only.)*
3. **Amazon Bedrock Semantic Moderation (`ConverseCommand`, `amazon.nova-lite-v1:0`)**: Invokes structured tool `submit_moderation_verdict` to detect multilingual (English/Hindi/Bengali/Hinglish) harassment, hate speech, spam, doxxing, and weather/safety guarantees. Rejected content fails with HTTP `422 MODERATION_REJECTED` and a calm `consumerMessage`.

### 6.2 Amazon Location Places API v2 (`AwsLocationPlacesService`)
- Uses `@aws-sdk/client-geo-places` (`SearchTextCommand`) natively in `ap-south-1` with IAM permission `geo-places:SearchText`.
- Requires **zero** legacy `AWS::Location::PlaceIndex` provisioning.
- Biases results using the selected region's `centroid` (`[lng, lat]`) and filters to `IncludeCountries: ["IND"]`. Maps results deterministically to `Spot` (`source: "amazon-location"`, `id: "loc-<sha256>"`), returning `[]` gracefully on timeout or transient failure.

### 6.3 Configurable Web Search & Bedrock Synthesis (`SearchEventsFn`)
- `ConfigurableWebSearchService` reads `SEARCH_API_KEY` and `SEARCH_API_PROVIDER` (`"tavily" | "serper" | "brave"`). When `SEARCH_API_KEY` is empty/unset, it immediately returns `{ configured: false, results: [] }` with a helpful consumer `notice` and falls back seamlessly to curated spots, community mentions, GeoPlaces v2, and seeded cultural events.
- `AwsAiSynthesisService` uses Bedrock `ConverseCommand` (`temperature: 0.2`, `maxTokens: 450`) to summarize combined results in 2–3 calm sentences, passes the generated summary through `moderateTextLocally()` as a post-generation safety guard, and falls back to `buildDeterministicOverview()` on throttling or error.

---

## 7. Unified Onboarding, Role Sync & SOLID/DRY/KISS Architecture

### 7.1 Role Sync Without Token Lockout
Self-registered Cognito users initially have an empty `cognito:groups` claim until added to a group. To prevent `403` lockouts immediately after onboarding or switching between `traveler` and `parent`:
- `PUT /v1/profile` writes `role` to `USER#<subId> / PROFILE` in DynamoDB **and** invokes `cognito-idp:AdminAddUserToGroup` / `AdminRemoveUserFromGroup` via `ProfileFn`.
- `resolveEffectiveRoles(auth, repo)` in `backend/src/lib/auth.ts` checks DynamoDB `PROFILE.role` alongside JWT `cognito:groups`, so role updates take effect immediately on the very next API call.
- Both `traveler` and `parent` roles enjoy full access to onboarding, circle management, all 36 regions, spot sharing, community threads, media uploads, and AI search/events.

### 7.2 Engineering Principles (SOLID / DRY / KISS)
- **Single Responsibility & Interface Segregation**: Repository access is split into focused ports (`TripRepositoryPort`, `ProfileRepositoryPort`, `CommunityRepositoryPort`, `MediaRepositoryPort`), and cloud capabilities sit behind clean ports (`ModerationPort`, `LocationPlacesPort`, `WebSearchPort`, `AiSynthesisPort`, `MediaStoragePort`, `CognitoGroupSyncPort`, `NotificationPort`, `SchedulerPort`).
- **DRY**: All Zod contracts, seed datasets, cost/diff/dependency engine logic, and deterministic moderation/search helpers live once in `@jaaukya/shared` and are consumed by `backend/`, `web/`, and exported to `app/`.
- **KISS**: One DynamoDB table + one GSI, one HTTP API with Cognito JWT default authorizer, ARM64 Node 22 Lambdas with 14-day logs and CloudWatch error alarms, and lightweight deterministic fallbacks on every external AI/search dependency.
