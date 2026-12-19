# Jaau Kya? — System Design & Architecture

## 1. Problem Statement & Core Product Boundary

Young adults planning group trips with friends typically scatter hotel quotes, bus timings, and unresolved questions across chat threads — then struggle to present a clear plan to concerned parents.

**Jaau Kya?** solves this by pairing:
1. A **collaborative Trip Room** where friends manage quotes, options, and assigned checks.
2. A **deterministic Dependency Invalidation Graph** that remembers which answers and quotes depend on which decisions (stay, return bus, party size, dates).
3. A **privacy-bounded Family Proposal** reviewed by parents in their preferred Indian language (**Hindi**, **Indian English**, or **Bengali**).

### Explicit Non-Goals (Intentional Product & Liability Boundaries)
- **No travel safety score** — replaced by transparent progress (`5 of 7 checks answered`).
- **No external weather API claims** — the app never tells a family that weather or mountain roads are "safe" or "open."
- **No continuous GPS surveillance** — replaced by explicit, voluntary manual quick updates and optional check-in reminders.
- **No AI-invented bookings or fares** — Bedrock proposes/grounds; the deterministic engine verifies; humans decide.

---

## 2. High-Level AWS Architecture (`ap-south-1` Mumbai)

```mermaid
flowchart TD
    A["Android App (Kotlin + Compose)"] --> C["Amazon Cognito (traveler / parent RBAC)"]
    B["Parent Web App (Next.js on AWS Amplify)"] --> C
    A --> D["API Gateway HTTP API (JWT Authorizer)"]
    B --> D

    D --> L1["TripsFn Lambda (Dependency Engine + Optimistic Lock)"]
    D --> L2["FamilyFn Lambda (Privacy Projection)"]
    D --> L3["AssistantFn Lambda (Bedrock Converse + Transcribe SigV4)"]
    D --> L4["UpdatesFn Lambda"]

    L1 --> DB[("DynamoDB Single Table + PITR + GSI1")]
    L2 --> DB
    L3 --> DB
    L4 --> DB

    L3 --> BR["Amazon Bedrock (Converse API)"]
    L3 -. "SigV4 Presigned WS URL (120s)" .-> B
    B --> TS["Amazon Transcribe Streaming (hi-IN / en-IN / bn-IN)"]

    L4 --> EB["EventBridge Scheduler (One-Shot Reminders)"]
    EB --> L5["ReminderDispatcherFn Lambda"]
    L2 --> SNS["Amazon SNS (Family Notifications)"]
    L5 --> SNS
    L1 & L2 & L3 & L4 & L5 --> CW["CloudWatch Logs, X-Ray & Alarms"]
```

---

## 3. Data Modeling — Single-Table DynamoDB (`JaauKyaTable`)

Billing mode: `PAY_PER_REQUEST`, Point-in-Time Recovery (PITR) enabled, AWS-managed KMS encryption.

| Access Pattern | Key / Index | Condition / Design Note |
|---|---|---|
| Fetch trip metadata & active draft | `PK = TRIP#<tripId>`, `SK = META` | Contains monotonic `revision` integer |
| Update trip safely under concurrent edits | `PK = TRIP#<tripId>`, `SK = META` | `ConditionExpression: revision = :expected` → returns `409 Conflict` on race |
| List all trips for a traveler | `GSI1PK = USER#<subId>`, `GSI1SK begins_with TRIP#` | $O(k)$ single query without table scans |
| Verify traveler membership | `PK = TRIP#<tripId>`, `SK = MEMBER#<subId>` | Point lookup (`GetItem`) before any mutation |
| List shared proposals for a parent | `GSI1PK = USER#<parentSub>`, `GSI1SK begins_with PARENT_TRIP#` | Filters out revoked grants immediately |
| Read immutable family version | `PK = TRIP#<tripId>`, `SK = VERSION#<00001>` | Transactional write (`TransactWriteItems`) with `PARENT#` grant |
| List manual check-in updates | `PK = TRIP#<tripId>`, `SK begins_with UPDATE#` | Reverse chronological (`ScanIndexForward = false`) |
| Verify reminder idempotency | `PK = TRIP#<tripId>`, `SK = REMINDER#<id>` + `UPDATE#` query | Suppresses reminder if a newer check-in exists |

---

## 4. Algorithmic Core — Dependency Invalidation Graph

Implemented identically in [shared/src/engine.ts](../shared/src/engine.ts) (TypeScript backend/web) and [Model.kt](../app/src/main/java/com/jaaukya/app/Model.kt) (Kotlin Android):

```mermaid
flowchart LR
    Stay["Stay / Rooms / Nights"] --> StayTasks["Stay & Occupancy Checks"]
    Stay --> RoomQuote["Stay Quotes (party-scoped)"]
    Group["Going Travelers (N)"] --> RoomQuote
    Group --> OccTasks["Occupancy Checks"]
    Group --> Shares["Integer-Paise Split"]
    Return["Return Bus / Departure"] --> FareQuote["Return Quotes"]
    Return --> ReturnTasks["Return & Pickup Checks"]
    RoomQuote & FareQuote --> Shares
```

1. **Scope Fingerprinting:** Whenever a friend records an answer to a `Task` (or enters a `Price` quote), the engine snapshots `computeFacts(trip, item)` into `scope`.
2. **Automatic Recheck Detection:** On read/comparison, if `computeTaskScope(currentTrip, task) != latestAnswer.scope` or `expiry < today`, the status transitions deterministically to **`Check again`**.
3. **Non-Destructive Switching:** Because previous answers stay in immutable `task.answers[]` with their original scopes, switching `Stay A → Stay B` marks Stay checks as `Check again`, and switching back `Stay B → Stay A` restores the valid Stay A answer automatically.
4. **Integer-Paise Remainder Balancing:** All money math uses integer paise (`₹7,600 = 760000L`). Splitting `₹1.01` across 4 travelers yields `[26, 25, 25, 25]` paise so `sum(shares) == total` with zero floating-point drift.

---

## 5. Security, Privacy & AI Guardrails

### Cognito RBAC + Fine-Grained Authorization
- Every HTTP API route requires a valid Cognito JWT verified by `HttpUserPoolAuthorizer`.
- Two Cognito User Pool Groups: `traveler` and `parent`.
- `TripsFn` rejects any caller without `traveler` group + `MEMBER#` record (`403`).
- `FamilyFn` enforces `PARENT#` grant verification and returns only the **projected `Version` snapshot**:
  - Private checklist items (`visible = false`) are stripped.
  - Unconsented friend names are replaced with `Traveler 1`, `Traveler 2`.
  - Alternative plan drafts and private quote URLs (`price.link`) are never included.
  - Revoking a version immediately sets `revoked = true` on both `VERSION#` and `PARENT#`.

### Bedrock Grounding & Post-Verification
- `AssistantFn` queries **only** the caller's authorized view (for parents, the frozen `Version` snapshot — preventing prompt injection from leaking private group data!).
- Uses Bedrock `ConverseCommand` with `toolChoice` forcing structured JSON output.
- `verifyGroundedAnalysis()` cross-checks every returned `citation.taskId` against actual `Answered` tasks in the authorized view. Any fabricated citation is stripped; if a `RECORDED` claim has zero verified citations, it is automatically downgraded to `UNCONFIRMED`.
- On throttling or offline demo execution, `matchConcernLocally()` provides deterministic multilingual fallback without breaking the UX.

### Amazon Transcribe Streaming Security
- Clients never receive long-lived AWS credentials.
- `POST /v1/voice/presign` signs a `GET wss://transcribestreaming.ap-south-1.amazonaws.com:8443/stream-transcription-websocket` URL using `@smithy/signature-v4` with the Lambda's STS temporary credentials (`X-Amz-Security-Token`) and a strict `120s` TTL (`<= 300s` AWS limit).
- IAM grants `transcribe:StartStreamTranscriptionWebSocket` strictly to `AssistantFn`.

---

## 6. Reliability, Failure Modes & Cost Controls

| Failure Scenario | Architectural Mitigation |
|---|---|
| Two friends edit a trip simultaneously | DynamoDB `ConditionExpression: revision = :expected` returns `409 Conflict` |
| Traveler posts a check-in before EventBridge reminder fires | `ReminderDispatcherFn` checks DynamoDB for newer `UPDATE#` items and exits as an idempotent no-op |
| Bedrock throttling or region hiccup | `AssistantFn` logs structured warning and returns deterministic grounded fallback (`modelSource: "deterministic-fallback"`) |
| Poor mountain connectivity on Android | Local `TripStore` persists edits immediately; syncs to AWS when connectivity returns |
| Runaway cloud costs | DynamoDB on-demand, ARM64 256MB Lambdas, bounded `maxTokens: 500` on Bedrock, 14-day CloudWatch log retention, one-shot EventBridge `ActionAfterCompletion: DELETE` |
