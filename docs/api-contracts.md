# Jaau Kya? — API Contracts & RBAC Matrix

Base URL: `https://<api-id>.execute-api.ap-south-1.amazonaws.com`
Authentication: `Authorization: Bearer <Cognito IdToken>` required on **every** endpoint via API Gateway HTTP API JWT Authorizer.

---

## Role-Based Access Control (RBAC) Matrix

| Endpoint | Method | `traveler` | `parent` | Authorization Rule |
|---|---|:---:|:---:|---|
| `/v1/trips` | `GET`, `POST` | ✅ | ❌ | Cognito `traveler` group required |
| `/v1/trips/{tripId}` | `GET`, `PUT`, `DELETE` | ✅ | ❌ | `MEMBER#<subId>` grant (`DELETE` requires `OWNER`) |
| `/v1/trips/{tripId}/members` | `POST` | ✅ | ❌ | Existing `MEMBER#<subId>` grant |
| `/v1/trips/{tripId}/options/compare` | `POST` | ✅ | ❌ | Existing `MEMBER#<subId>` grant |
| `/v1/trips/{tripId}/tasks/{taskId}/answers` | `POST` | ✅ | ❌ | Existing `MEMBER#<subId>` + optimistic `expectedRevision` |
| `/v1/trips/{tripId}/versions` | `POST` | ✅ | ❌ | Existing `MEMBER#<subId>`; writes immutable privacy projection |
| `/v1/trips/{tripId}/versions/{v}` | `DELETE` | ✅ | ❌ | Revokes version & parent read grant immediately |
| `/v1/family/trips` | `GET` | ✅ | ✅ | Returns only non-revoked proposals granted to caller's `sub` |
| `/v1/trips/{tripId}/versions/{v}` | `GET` | ✅ | ✅ | `MEMBER#` or active `PARENT#` grant |
| `/v1/trips/{tripId}/versions/{v}/feedback` | `POST` | ✅ | ✅ | Active non-revoked version only |
| `/v1/trips/{tripId}/ask` | `POST` | ✅ | ✅ | Parents strictly scoped to frozen `Version` snapshot |
| `/v1/voice/presign` | `POST` | ✅ | ✅ | Returns 120s SigV4 WebSocket URL for `hi-IN`/`en-IN`/`bn-IN` |
| `/v1/trips/{tripId}/updates` | `GET` | ✅ | ✅ | `MEMBER#` or active `PARENT#` grant |
| `/v1/trips/{tripId}/updates` | `POST` | ✅ | ❌ | `MEMBER#`; publishes SNS + optional EventBridge reminder |

---

## Key Endpoint Payloads

### 1. Optimistic Trip Update (`PUT /v1/trips/{tripId}`)
**Request:**
```json
{
  "expectedRevision": 2,
  "trip": { "id": "trip-manali-demo", "title": "Manali", "selected": 1, "...": "..." }
}
```
**Responses:**
- `200 OK`: `{ "trip": { "revision": 3, "...": "..." }, "cost": { "total": 2880000, "shares": [720000,720000,720000,720000], "missing": ["Heater rental"] }, "timing": { "shortBy": 15, "latestEnd": "15:45" } }`
- `409 Conflict`: `{ "error": { "code": "REVISION_CONFLICT", "message": "Trip was updated by another group member. Refresh and retry.", "details": { "currentRevision": 3 } } }`

### 2. Compare Plan Option (`POST /v1/trips/{tripId}/options/compare`)
**Request:** `{ "optionIndex": 1 }`
**Response (`200 OK`):**
```json
{
  "currentCost": { "total": 3040000, "shares": [760000,760000,760000,760000], "missing": ["Heater rental"] },
  "candidateCost": { "total": 2880000, "shares": [720000,720000,720000,720000], "missing": ["Heater rental"] },
  "diff": {
    "changed": ["Stay · Stay A → Stay B", "Known share · ₹7,200 (-₹400)"],
    "again": ["Does this room have heating?", "Will these rooms fit everyone at the quoted rate?"],
    "still": ["What is the return fare?", "When will I message home?"]
  }
}
```

### 3. Grounded Multilingual Q&A (`POST /v1/trips/{tripId}/ask`)
**Request:**
```json
{
  "question": "Hotel mein heater hai kya?",
  "language": "hi-IN",
  "versionNumber": 2
}
```
**Response (`200 OK`):**
```json
{
  "analysis": {
    "language": "hi-IN",
    "groundingStatus": "RECORDED",
    "answerSummary": "Riya ne 18 Dec ko check kiya: Reception says heating is available for an extra fee.",
    "citations": [
      {
        "taskId": "t-heat",
        "question": "Does this room have heating?",
        "answerText": "Reception says heating is available for an extra fee.",
        "owner": "Riya",
        "source": "Phone",
        "date": "18 Dec"
      }
    ],
    "suggestedChecklistTask": null,
    "suggestedChangePreview": null,
    "modelSource": "bedrock"
  }
}
```

### 4. Amazon Transcribe Streaming Presigned URL (`POST /v1/voice/presign`)
**Request:** `{ "languageCode": "bn-IN", "sampleRate": 16000 }`
**Response (`200 OK`):**
```json
{
  "url": "wss://transcribestreaming.ap-south-1.amazonaws.com:8443/stream-transcription-websocket?...",
  "expiresAt": "2026-12-19T14:52:00.000Z",
  "languageCode": "bn-IN",
  "sampleRate": 16000
}
```
