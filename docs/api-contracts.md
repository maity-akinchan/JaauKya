# Jaau Kya? — API Contracts & Authorization Matrix (v1 + v2)

- **Base URL**: `https://<api-id>.execute-api.ap-south-1.amazonaws.com`
- **Authentication**: `Authorization: Bearer <Cognito IdToken>` required on **every** endpoint via API Gateway HTTP API `HttpUserPoolAuthorizer`.

---

## 1. Consumer Error Envelope (`ApiErrorEnvelope`)

Every non-2xx response returns a consistent JSON envelope so mobile and web clients never expose raw HTTP codes, stack traces, or infrastructure terminology:

```json
{
  "error": {
    "code": "MODERATION_REJECTED",
    "message": "Content rejected (PII_DETECTED) via comprehend",
    "consumerMessage": "For privacy, please remove phone numbers, email addresses, home addresses, or personal ID numbers before sharing.",
    "details": { "reasonCode": "PII_DETECTED", "provider": "comprehend" }
  }
}
```

| HTTP Status | Typical `code` | Default `consumerMessage` |
|---|---|---|
| `400` | `INVALID_REGION`, `VALIDATION_ERROR`, `INVALID_MEDIA_TYPE`, `FILE_TOO_LARGE` | `"Selected region was not found."` / `"Please choose a JPG, PNG, or WebP photo under 5 MB."` |
| `401` | `UNAUTHORIZED` | `"Please sign in to continue."` |
| `403` | `ACCESS_DENIED`, `TRAVELER_ROLE_REQUIRED`, `ADMIN_ROLE_REQUIRED`, `ACCOUNT_SUSPENDED`, `MEDIA_OWNERSHIP_MISMATCH` | `"You don't have permission to access this."` / `"Your account has been suspended."` |
| `404` | `TRIP_NOT_FOUND`, `THREAD_NOT_FOUND`, `MEDIA_NOT_FOUND` | `"We couldn't find what you were looking for."` |
| `409` | `REVISION_CONFLICT` | `"This trip was updated elsewhere. Refresh to see the latest changes."` |
| `422` | `MODERATION_REJECTED` | `"This post couldn't be shared because it goes against our community guidelines."` |
| `500` / `503` | `INTERNAL_ERROR`, `MEDIA_UNAVAILABLE` | `"Unable to complete your request right now, try again later."` |

---

## 2. Cognito Sign-Up & Role Group-Sync Semantics

1. **Client Sign-Up**: Android (`AwsClient.kt`) and Web (`auth.ts`) support Cognito `SignUp`, `ConfirmSignUp`, `ResendConfirmationCode`, and `InitiateAuth` (`USER_PASSWORD_AUTH` / `USER_SRP_AUTH`).
2. **Strict Role & Account-Status Enforcement**:
   - After sign-in, users may self-select only `"traveler"` or `"parent"` via `PUT /v1/profile` (`SelfAssignableRoleSchema`). Attempting to pass `"admin"` is rejected (`400 VALIDATION_ERROR`).
   - `admin` access is derived **exclusively** from the verified Cognito JWT `cognito:groups` claim (`groupName: "admin"`, precedence `0`).
   - Every handler runs `requireActiveAuth(event, repo)` and rejects suspended accounts (`accountStatus === "suspended"`) with `403 ACCOUNT_SUSPENDED`.
   - Zero guest mode or offline fallback: if the backend API is unconfigured/unreachable or no valid JWT exists, Web and Android clients fail closed.
3. **Zero Token-Refresh Lockout**: `TripsFn`, `FamilyFn`, `SpotsFn`, and `CommunityFn` call `resolveEffectiveRoles(auth, repo)`, honoring DynamoDB `PROFILE.role` (`traveler`/`parent`) immediately alongside JWT `cognito:groups`.

---

## 3. Complete Endpoint & RBAC Matrix (v1 + v2)

### 3.1 v1 Collaborative Trip & Family Proposal Routes
| Endpoint | Method | Handler | `traveler` | `parent` | Authorization Rule |
|---|---|---|:---:|:---:|---|
| `/v1/trips` | `GET`, `POST` | `TripsFn` | ✅ | ❌ | Effective `traveler` role (`cognito:groups` or `PROFILE.role`) |
| `/v1/trips/{tripId}` | `GET`, `PUT`, `DELETE` | `TripsFn` | ✅ | ❌ | `MEMBER#<subId>` grant (`DELETE` requires `OWNER`) |
| `/v1/trips/{tripId}/members` | `POST` | `TripsFn` | ✅ | ❌ | `OWNER` grant only (collaborators cannot invite members) |
| `/v1/trips/{tripId}/options/compare` | `POST` | `TripsFn` | ✅ | ❌ | Existing `MEMBER#<subId>` grant |
| `/v1/trips/{tripId}/tasks/{taskId}/answers` | `POST` | `TripsFn` | ✅ | ❌ | `MEMBER#<subId>` + optimistic `expectedRevision` |
| `/v1/family/trips` | `GET` | `FamilyFn` | ✅ | ✅ | Non-revoked `PARENT#` proposals granted to caller's `sub` |
| `/v1/trips/{tripId}/versions` | `POST` | `FamilyFn` | ✅ | ❌ | `MEMBER#`; writes immutable privacy-projected `Version` |
| `/v1/trips/{tripId}/versions/{versionNumber}` | `GET`, `DELETE` | `FamilyFn` | ✅ | ✅ (`GET`) | `GET`: `MEMBER#` or active `PARENT#`; `DELETE`: `MEMBER#` revokes immediately |
| `/v1/trips/{tripId}/versions/{versionNumber}/feedback` | `POST` | `FamilyFn` | ✅ | ✅ | `MEMBER#` or active non-revoked `PARENT#` |
| `/v1/voice/presign` | `POST` | `AssistantFn` | ✅ | ✅ | Any valid JWT; 120s SigV4 WebSocket URL (`hi-IN` / `en-IN` / `bn-IN`) |
| `/v1/trips/{tripId}/ask` | `POST` | `AssistantFn` | ✅ | ✅ | Parents strictly scoped to frozen `Version` snapshot |
| `/v1/trips/{tripId}/updates` | `GET`, `POST` | `UpdatesFn` | ✅ | ✅ (`GET`) | `GET`: `MEMBER#` or active `PARENT#`; `POST`: `MEMBER#` + SNS + optional reminder |

### 3.2 v2 Onboarding, Circle, Regions, Spots, Community, Media & Search Routes
| Endpoint | Method | Handler | Allowed Roles | Purpose |
|---|---|---|---|---|
| `/v1/profile` | `GET`, `PUT` | `ProfileFn` | Any valid JWT | Read/save profile (`role`, `displayName`, `homeCity`, `preferredLanguage`, `onboardingCompleted`); `PUT` syncs Cognito group |
| `/v1/circle` | `GET`, `POST` | `ProfileFn` | Any valid JWT | List/add Family & Friends contacts (resolves `contactSub` via `EMAIL#` GSI1) |
| `/v1/circle/{connectionId}` | `DELETE` | `ProfileFn` | Any valid JWT | Remove a circle contact |
| `/v1/regions` | `GET` | `SpotsFn` | Any valid JWT | List all 36 states/UTs (`?type=state\|ut`) + predefined trip templates |
| `/v1/regions/{regionCode}/spots` | `GET`, `POST` | `SpotsFn` | Any valid JWT | List curated + DynamoDB + optional `?discover=true` GeoPlaces spots; `POST` creates moderated spot |
| `/v1/spots/{spotId}/rate` | `POST` | `SpotsFn` | Any valid JWT | Rate spot (1–5), materializing seeded/Location spots on first interaction |
| `/v1/spots/{spotId}/highlight` | `POST` | `SpotsFn` | Any valid JWT | Toggle user highlight on spot |
| `/v1/regions/{regionCode}/threads` | `GET`, `POST` | `CommunityFn` | Any valid JWT | List starter + user threads with hydrated `photoUrls`; `POST` creates AI-moderated thread |
| `/v1/threads/{threadId}/comments` | `GET`, `POST` | `CommunityFn` | Any valid JWT | List/post AI-moderated comments on starter or user thread |
| `/v1/reports` | `POST` | `CommunityFn` | Active JWT | Submit a user report against a spot, thread, or comment into the Admin Moderation Queue |
| `/v1/media/presign` | `POST` | `MediaFn` | Active JWT | Issue S3 presigned `PUT` URL (max 5 MiB) + 15m `previewUrl`; persists `MEDIA#<mediaId>` |
| `/v1/media/{mediaId}` | `GET` | `MediaFn` | Scoped JWT | Enforces IDOR isolation (`profile`: owner/admin only; `trip`: owner/member/active parent grant/admin) |
| `/v1/search/places` | `POST` | `SearchEventsFn` | Active JWT | Hybrid place search (seeds + DynamoDB + GeoPlaces v2 + web search + Bedrock overview) |
| `/v1/events` | `GET` | `SearchEventsFn` | Active JWT | Upcoming events (`?regionCode=IN-HP&query=...`) combining web search + Bedrock + seeded calendar |

### 3.3 Admin Control Portal Routes (`AdminFn` — Verified Cognito `admin` Group Only)
| Endpoint | Method | Role | Purpose |
|---|---|---|---|
| `/v1/admin/overview` | `GET` | `admin` | Live platform metrics (active/suspended users, trips, spots, threads, open reports) + recent immutable audit log |
| `/v1/admin/users` | `GET` | `admin` | List all user profiles (`?search=&status=&role=`) |
| `/v1/admin/users/{userSub}` | `PUT` | `admin` | Update user `role` (`traveler`\|`parent`\|`admin`) or `accountStatus` (`active`\|`suspended`); blocks self-lockout, syncs Cognito groups + `AdminEnableUser`/`AdminDisableUser`, writes audit entry |
| `/v1/admin/moderation` | `GET` | `admin` | Fetch open/resolved content reports (`?status=`) plus persisted spots and threads with moderation status |
| `/v1/admin/moderation/reports/{reportId}/resolve` | `POST` | `admin` | Resolve report (`approve`, `hide`, `remove`, `dismiss`), apply target visibility update, write audit entry |
| `/v1/admin/content/{targetType}/{targetId}/moderate` | `POST` | `admin` | Directly set spot or thread `moderationStatus` (`active`, `flagged`, `hidden`, `removed`) + write audit entry |
| `/v1/admin/spots` | `POST` | `admin` | Publish an official curated spot (initializes honestly at `0` ratings & `0` highlights) + write audit entry |
| `/v1/admin/audit` | `GET` | `admin` | Read immutable chronological admin audit trail (`ADMIN#AUDIT`) |

---

## 4. Detailed Endpoint Payloads

### 4.1 Profile & Family/Friends Circle

#### `GET /v1/profile` → `200 OK`
```json
{
  "exists": true,
  "profile": {
    "userSub": "11111111-2222-3333-4444-555555555555",
    "displayName": "Aanya Sharma",
    "email": "aanya@example.com",
    "role": "traveler",
    "homeCity": "Bengaluru",
    "homeRegionCode": "IN-KA",
    "preferredLanguage": "en-IN",
    "onboardingCompleted": true,
    "updatedAt": "2026-12-19T16:10:00.000Z"
  }
}
```

#### `PUT /v1/profile`
**Request:**
```json
{
  "displayName": "Aanya Sharma",
  "role": "traveler",
  "homeCity": "Bengaluru",
  "homeRegionCode": "IN-KA",
  "preferredLanguage": "hinglish",
  "onboardingCompleted": true
}
```
**Response (`200 OK`):** `{ "profile": { ... } }`

#### `POST /v1/circle`
**Request:**
```json
{
  "displayName": "Mum",
  "email": "mum@example.com",
  "relation": "parent",
  "role": "parent"
}
```
**Response (`201 Created`):**
```json
{
  "connection": {
    "connectionId": "conn-9a8b7c6d",
    "ownerSub": "11111111-...",
    "displayName": "Mum",
    "email": "mum@example.com",
    "contactSub": "66666666-...",
    "relation": "parent",
    "role": "parent",
    "status": "active",
    "createdAt": "2026-12-19T16:12:00.000Z"
  }
}
```

---

### 4.2 Regions & Categorized Spots

#### `GET /v1/regions?type=state|ut` → `200 OK`
Returns `{ "regions": IndiaRegion[], "templates": PredefinedTripPlan[], "totalRegions": 36 }`.

#### `GET /v1/regions/{regionCode}/spots?category=cafe&discover=true&q=Manali` → `200 OK`
Returns `{ "region": IndiaRegion, "spots": Spot[] }` with freshly hydrated 15-minute `photoUrls` for any attached `mediaIds`, and `highlightedByUser` computed for the caller. Invalid `regionCode` returns `400 INVALID_REGION`.

#### `POST /v1/regions/{regionCode}/spots`
**Request:**
```json
{
  "name": "Dylan's Toasted & Roasted",
  "category": "cafe",
  "city": "Old Manali",
  "address": "Club House Road, Old Manali",
  "summary": "Warm wood-panelled cafe known for apple crumble and freshly roasted coffee.",
  "tags": ["coffee", "quiet-work"],
  "mediaIds": ["med-1234"]
}
```
**Responses:**
- `201 Created`: `{ "spot": { ... } }`
- `422 Unprocessable Entity`: `{ "error": { "code": "MODERATION_REJECTED", "consumerMessage": "..." } }`

#### `POST /v1/spots/{spotId}/rate`
**Request:** `{ "rating": 5, "note": "Great filter coffee and calm courtyard." }` (optional `spot` object when rating an unmaterialized Location place)
**Response (`200 OK`):** `{ "spot": { "id": "...", "averageRating": 5, "ratingCount": 1, "ratingSum": 5, "..." } }`

#### `POST /v1/spots/{spotId}/highlight`
**Request:** `{}` (optional `{ "spot": ... }` for unmaterialized Location place)
**Response (`200 OK`):** `{ "spot": { "..." }, "highlighted": true }`

---

### 4.3 Regional Community Threads & Comments

#### `GET /v1/regions/{regionCode}/threads` → `200 OK`
Returns `{ "region": IndiaRegion, "threads": CommunityThread[] }` sorted newest-first, combining `isCuratedStarter: true` starter posts (`authorType: "curated_starter"`) and user posts (`authorType: "traveler" | "parent"`).

#### `POST /v1/regions/{regionCode}/threads`
**Request:**
```json
{
  "title": "Morning bus options from Chandigarh to Shimla",
  "body": "Early HRTC departures around 06:30 leave plenty of daytime buffer for reaching Ridge cafes.",
  "postType": "tip",
  "spotId": "spot-in-hp-1",
  "spotName": "Cafe Simla Times",
  "mediaIds": [],
  "tags": ["shimla", "bus-timing"]
}
```
**Responses:** `201 Created` `{ "thread": { ... } }` or `422 MODERATION_REJECTED`.

#### `GET /v1/threads/{threadId}/comments` → `200 OK`
Returns `{ "thread": CommunityThread, "comments": CommunityComment[] }`.

#### `POST /v1/threads/{threadId}/comments`
**Request:** `{ "body": "Confirmed — the 06:30 coach counter opens 20 minutes early." }`
**Response (`201 Created`):** `{ "comment": CommunityComment, "thread": CommunityThread }`

---

### 4.4 Media Upload & Re-Signing

#### `POST /v1/media/presign`
**Request:**
```json
{
  "scope": "spot",
  "targetId": "IN-HP",
  "contentType": "image/jpeg",
  "fileSizeBytes": 420180,
  "fileName": "old-manali-cafe.jpg"
}
```
**Response (`200 OK`):**
```json
{
  "mediaId": "med-0a1b2c3d",
  "objectKey": "media/spot/user123/IN-HP/med-0a1b2c3d.jpg",
  "uploadUrl": "https://<bucket>.s3.ap-south-1.amazonaws.com/...?X-Amz-Signature=...",
  "previewUrl": "https://<bucket>.s3.ap-south-1.amazonaws.com/...?X-Amz-Signature=...",
  "expiresAt": "2026-12-19T16:35:00.000Z"
}
```

#### `GET /v1/media/{mediaId}` (optional `?redirect=true`)
Returns `200 OK` `{ "mediaId": "...", "contentType": "image/jpeg", "url": "...", "expiresAt": "..." }` or `302 Found` with `Location: <presignedGetUrl>`.

---

### 4.5 AI Place Search & Upcoming Events

#### `POST /v1/search/places`
**Request:** `{ "query": "quiet cafes and tea", "regionCode": "IN-HP", "category": "cafe" }`
**Response (`200 OK`):**
```json
{
  "query": "quiet cafes and tea",
  "regionCode": "IN-HP",
  "aiOverview": "Top matches in Himachal Pradesh (Mar–Jun, Oct–Dec) include Old Manali riverside cafes and Shimla Ridge heritage tea spots...",
  "spots": [],
  "communityMentions": [],
  "externalResults": [],
  "sourcesUsed": {
    "community": true,
    "locationPlaces": true,
    "webSearch": false,
    "aiSynthesis": true
  },
  "searchNotice": "Showing curated spots, community discussions, and regional place matches."
}
```

#### `GET /v1/events?regionCode=IN-RJ&query=music` → `200 OK`
```json
{
  "regionCode": "IN-RJ",
  "regionName": "Rajasthan",
  "aiOverview": "Cultural & seasonal highlights for Rajasthan matching \"music\"...",
  "events": [],
  "externalSearchConfigured": false,
  "notice": "Showing curated seasonal and cultural events. Live web updates are currently unavailable."
}
```

---

### 4.6 v1 Key Payloads (Preserved)

- **`PUT /v1/trips/{tripId}`**: `{ "expectedRevision": 2, "trip": { ... } }` → `200 OK` `{ "trip", "cost", "timing" }` or `409 Conflict` (`REVISION_CONFLICT` with `consumerMessage`).
- **`POST /v1/trips/{tripId}/options/compare`**: `{ "optionIndex": 1 }` → `200 OK` `{ "currentCost", "candidateCost", "diff", "timing" }`.
- **`POST /v1/trips/{tripId}/ask`**: `{ "question": "Hotel mein heater hai kya?", "language": "hi-IN", "versionNumber": 2 }` → `200 OK` `{ "analysis": { "groundingStatus", "answerSummary", "citations", "modelSource" } }`.
- **`POST /v1/voice/presign`**: `{ "languageCode": "bn-IN", "sampleRate": 16000 }` → `200 OK` `{ "url", "expiresAt", "languageCode", "sampleRate" }`.
