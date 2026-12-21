# Jaau Kya? — Repository audit and fixes backlog

**Audit date:** 2026-12-21  
**Scope:** Android app, Next.js web client, shared contracts, Lambda handlers, DynamoDB/S3/CDK wiring, and repository checks.  
**Status:** Findings below are static-code verified unless explicitly marked runtime-dependent. The checklist persistence finding was fixed and regression-tested on 2026-12-21. Other entries remain prioritized work; no AWS deployment was performed.

## Follow-up audit — changes awaiting deployment

- **Gallery** — A successful S3 PUT only confirms storage. Inspect the thread creation response for moderation status. The feed now includes pending posts for the signed-in author only, with a review label on both clients. DynamoDB reads use strong consistency to include recent writes. Existing pending posts still require moderation. In Admin → Moderation, retry a pending thread and verify visibility with a second account after approval.
- **Chat** — Added missing Comprehend permission to TripsFn. Android separates pending messages from delivered messages. Web retains the caption after failed attachment sends. Direct messages still use polling and room ordering remains unchanged.
- **Assistant** — Bedrock is primary by default. Gemini fallback uses the SDK generateContent API with JSON schema validation. Check configured model overrides, region access and provider error logs after deploying. Test a Bedrock outage with a known valid Gemini key and inspect modelSource. The separate Gemini audio session still requires a supported Live model. Parent Talk uses hands-free speech with the trip question API.
- **Family** — Updated the voice panel, preserved structured dates on trip edits and used stay itinerary entries when the stay field is empty. Proposals with costs disabled strip stop and place amounts at publication and on DynamoDB reads. Free-form notes still require review.
- **Still open** — Validate authenticated device-to-browser journeys, especially non-English moderation, live microphone interruption, slow uploads, signed URL renewal, offline retries and small screens. Confirm the deployed API and both clients use matching revisions. No production deployment or model invocation was performed.

## Original audit

The repository has substantial feature code and the JS/TS baseline is healthy: all existing shared/backend/infra/web tests pass, and the complete production build passes. The reported failures are consistent with several real integration defects that tests do not cover. The highest priority is persistence: the trip update API deliberately discards submitted checklist changes. Media also has an object-integrity flaw because the record and GET URL are created before the browser PUT succeeds. The app currently has no single shared UI implementation; the web client is a separate Next.js product surface with a compact desktop-first shell, unlike native Android Compose, so visual parity requires an explicit design-system/feature-scope effort.

## P0 — Fix before relying on core flows

### 1. Checklist changes could not persist through the general trip update API — fixed

**Evidence:** `backend/src/handlers/trips.ts` PUT `/v1/trips/{tripId}` builds `normalized` with `tasks: current.tasks` (around lines 301–335), ignoring `trip.tasks` from the request. Android `Checks` calls `update(t.copy(tasks = ...))`, and `App.kt` sends that through `saveTripOptimistic`. Consequently add/edit/remove changes are lost on reload. Answer submission uses a dedicated endpoint, but the same API also needs to be checked against `TaskSchema` and optimistic revision behavior.

**Fix applied:** The owner trip update now persists submitted tasks while continuing to preserve server-owned check-ins and family versions. Added a backend regression assertion for a new checklist item surviving the update response. Parent-originated checks remain on the accepted-feedback endpoint. Additional edit/delete/reload end-to-end coverage remains recommended.

### 2. Media uploads can be published before the object exists

**Evidence:** `backend/src/services/media.ts:createPresignedUpload` creates the DynamoDB media record and returns a presigned GET URL before the client uploads bytes. Both web `uploadChatAttachment` and Android `presignMedia` → `uploadPhotoBytes` → message creation have no finalize/HEAD-object validation. If PUT fails, times out, hits browser CORS, or the app closes, a dangling record remains; the UI can post a valid ID whose S3 object is absent. The API’s get URL lifetime is 15 minutes, so stored/hydrated URLs can expire if cached by a feed.

**Fix:** Add an authenticated finalize endpoint that checks S3 `HeadObject` (content type/length) and marks the media ready; reject attachment/thread publication until ready. Use a consistent lifecycle for abandoned pending uploads. Re-sign URLs when rendered and expose a retry state. Add integration tests for successful upload, failed PUT, wrong size/type, expired URL refresh, and unauthorized media access.

### 3. Safar Saathi “always same” behavior is masked by deterministic fallback

**Evidence:** Trip assistant `backend/src/handlers/assistant.ts` catches any model/provider exception and returns `matchConcernLocally`, then labels that result with standard follow-up prompts. DM/group assistant in `backend/src/handlers/trips.ts` uses an empty generic trip for social-room mentions and catches model failure with the same local matcher. The local matcher is intentionally deterministic and has no conversation history/provider synthesis. Infra defaults to Bedrock `qwen.qwen3-32b-v1:0`; Gemini is optional and only configured when `GEMINI_API_KEY` exists. Therefore model access denial, invalid model ID/region, missing key, quota, timeout, or IAM failure looks like an AI response instead of clearly reporting degraded mode.

**Fix:** Verify deployed `AI_PRIMARY_PROVIDER`, model ID/region/access, Lambda role policy and provider secrets from the actual AWS environment. Add a health/diagnostics endpoint and structured provider status/latency/fallback metrics. Make degraded answers visibly labeled and avoid generic follow-up loops. Pass authorized trip/room context and bounded conversation history into all Safar Saathi entry points; do not answer with an empty trip for group mentions. Add tests that assert the configured provider was called and fallback is observable.

### 4. New messages do not move their conversation up the inbox

**Evidence:** `backend/src/handlers/social.ts` message action writes only the message row under `ROOM#...`; inbox room list reads `USER#.../INBOX#...` indexes with a fixed timestamp created when the room was created. There is no persisted last-message timestamp/preview or updated inbox ordering when a new message arrives, and the room list is sorted by immutable SK. New DMs can stay at the bottom or be hard to find; there is also no realtime service, so clients must refresh/poll. A group SafarSaathi response is written as a second row but omitted from the POST response (only the user message is returned), so it appears only on a later refresh.

**Fix:** Update room activity atomically with message write and maintain inbox ordering/unread counts. Return both user/agent messages consistently. Implement bounded polling or API Gateway WebSocket/AppSync with reconnect and delivery states, plus message pagination and race handling. Add two-client integration tests.

## P1 — High impact product defects

### 5. Family proposal can honestly contain TBD when the organizer plan is incomplete

**Evidence:** Android `Family.kt` renders `Stay TBD` and `TBD` for blank plan fields. Proposal publishing freezes the current trip unchanged (`backend/src/handlers/family.ts` `projectFamilyVersion`). Web preview similarly shows `Stay TBD` and “Quotes pending.” No completeness gate forces the traveler to resolve or explicitly mark fields as unconfirmed before sharing. The data model supports empty strings and `null` prices, so an empty-looking proposal is valid by design.

**Fix:** Create a concise pre-share review with sections for route, dates, stay, return, budget/quotes, checks, and unknowns. Replace “TBD” with a clear “Not chosen yet” chip and provide “Add to checklist” or “Share as undecided.” Include a structured proposal completeness summary. Avoid implying prices/conditions are verified; preserve quote/source/date provenance.

### 6. Family review is a frozen snapshot; accepting feedback does not automatically publish updates

**Evidence:** A parent request is appended to a version. Owner acceptance either adds a checklist task or applies one supported edit to the live trip; it does not create a new family version. Parent still sees the prior immutable snapshot until owner publishes another proposal. This is defensible versioning but confusing without a visible “organizer updated plan / new version available” state. Feedback form says sent; proposal screen state is not automatically refreshed.

**Fix:** Keep immutable versions, but surface pending request status, organizer decision, and a prominent “Publish updated version” action after accepted changes. Refresh parent inbox/version notifications and show what changed with an exact version diff. Test both roles across publish → feedback → accept → re-share.

### 7. Android and web UI are separate implementations, not responsive variants

**Evidence:** Android uses Compose navigation and native screen structures in `app/src/main/java/...`; web uses Next.js pages and `AppShell` with a max-width 5xl header and bottom nav. The web home is a desktop/web dashboard with different navigation and information hierarchy. No shared component/design token contract or screenshot comparison gate is present. This is an architectural/product parity gap, not a single broken CSS rule.

**Fix:** Agree on one cross-platform navigation and trip-detail information architecture, shared semantic design tokens, and a parity matrix for Home/Trip/Checks/Family/Chat/Explore/Profile. Keep platform-native interactions but align content order, labels, states, and empty/error behavior. Add Android and web screenshots to a baseline review before restyling.

### 8. Chat and trip chat are separate systems with unclear reliability

**Evidence:** Direct/group chat uses `ROOM#` and `MSG#` DynamoDB rows via `social.ts`; trip chat uses `TRIP#` `CHAT#` via repository methods in `trips.ts`. Both are polled/loaded, not realtime. Error handling is generic, and no user-visible pending/failed/retry queue is provided for offline sending. The web client silently catches many refresh errors and only toggles a small offline flag. Tests are mostly handler/mocked repository tests, not end-to-end Android/Web/AWS tests.

**Fix:** Document and converge common message/media contracts where possible; add idempotency keys and send states (queued/sending/sent/failed/retry), consistent pagination and refresh. Include backend integration tests for each chat type, Android repository/UI tests, browser tests, and AWS staging smoke tests.

### 9. Photo feed displays can break after presigned URL expiry

**Evidence:** media GET creates short-lived signed URLs (900s). Thread hydration generates signed URLs during feed fetch. `CommunityHubScreen` / `PhotoPost` may hold them until refresh; expiration yields broken images without a re-sign action. Chat preview re-fetches when mounted, but not all gallery paths do.

**Fix:** Treat media IDs as durable source of truth, request fresh URLs on view/failure, and add retry UI. Don’t persist presigned URLs as media records. Add a test that advances beyond TTL and confirms refresh.

### 10. Product promises and implementation scope exceed proven AWS runtime

**Evidence:** CDK declares Bedrock, Location, SNS, S3, Cognito, DynamoDB, Scheduler and Transcribe. These are infrastructure definitions, not proof the stack is deployed/configured. AI uses Bedrock by default and optional Gemini; external web search needs a key. No AWS environment details, deployed API smoke test, or CloudWatch query were available during this audit.

**Fix:** Before making runtime claims, run a staging deployment checklist: synth/diff, model access in selected region, IAM invoke check, Cognito test users/verified phone, S3 CORS and HEAD/finalize behavior, DynamoDB key/query checks, SNS/Scheduler delivery, and mobile/web smoke tests. Capture service health and alarms. Mark unavailable integrations honestly in UI.

## P2 — Reliability, safety, and polish

- Add a browser/mobile parity matrix and automated flows for trip creation, task edits, image upload, DM, parent publish/review, and Safar Saathi provider success/failure.
- Ensure user-facing failures include retry and preserve drafts; inspect catches that swallow errors, particularly `TripRoom` polling/send and fallback AI handlers.
- Add guardrails for AI-generated changes: show a diff, require traveler confirmation, validate supported fields, and invalidate affected checklist answers after a plan edit.
- Review family snapshot completeness and privacy projection across every new field (media, quotes, member names, locations). Keep precise location opt-in and time-bounded.
- Add pagination, rate-limit and abuse tests for social messages and media; verify S3 object cleanup for abandoned and deleted posts.
- Add observability dashboards/alarms for 4xx/5xx, latency, model fallback ratio, media upload/finalize failures, message delivery, and DynamoDB conditional conflicts.
- Use accessible status messaging and explicit “not checked” states; do not let empty values render as verified or safe.

## Verification performed

- `npm test --workspaces --if-present`: passed — shared 38 tests, backend 65 passed / 3 skipped, infra 10, web 52.
- `npm run build`: passed — shared, backend, infra TypeScript, and Next.js production build.
- Android `./gradlew :app:testDebugUnitTest`: blocked because Gradle/Android tooling attempted to write `/home/agent/.android`, a read-only sandbox path. No Android test result is claimed.
- No AWS credentials/runtime verification or deployment was available; all runtime configuration observations are marked as needing AWS-stage confirmation.
- Working tree had pre-existing changes in `web/next-env.d.ts` and untracked `web/AGENTS.md`; audit did not modify those files.

## Trip integrity and discovery follow-up

- Schema checks passed for all 36 templates, including 24 generated starters. Verify those starters against local travel knowledge before describing them as curated.
- All 77 curated places have coordinates. Of 174 itinerary entries, 48 have exact pins. The other 126 open searches and still need verified coordinates.
- Recheck on two signed-in devices after deployment. Create a trip with a Circle friend, verify access from their account, add and answer a family check, reopen both clients and confirm persistence.
- Test location denial, stale and inaccurate fixes, and an authentic nearby landmark outdoors. Confirm that no manual landmark can be sent and that estimates remain distinguishable from live route results.
- Verify the Amplify /share route after configuring the Android HTTPS origin. Test expired invites, a valid invite used twice and unauthorized access to a trip.
- Stories matches authors of visible posts. A standalone people directory and public profile bios remain outside this change.

## Circle and sharing audit

| Action | Who gets access |
| --- | --- |
| Profile → My Circle → Share invitation | The first eligible account to redeem the link within seven days. Send privately. A mobile lookup finds a profile but does not bind the link to that person. Both accounts get a Circle entry. |
| Change a relationship in Profile | Updates only your labels. Parent, guardian, sibling and other are outside the Friends story audience. Account mode remains separate. |
| Stories → Friends | Linked friends selected at publication, including close friends. A verified active friend connection is checked again on read. |
| Stories → Close friends | Saved close friends are preselected. Review and adjust the recipients on each post. Changing this default leaves historical recipient lists intact. |
| Stories → Only me or Public | Author only or the general Stories audience, respectively. Tags do not grant access. |
| Trip → Family review | The organiser chooses a linked recipient and shares a version. Revoke each previously shared version separately. |
| Trip membership and chats | Managed separately. Removing someone from your own Circle does not remove them from existing trips or chat rooms. |

### Updates and open risks

- The Circle refreshes when returning to Profile. Updates now stores acceptance notices. Background device delivery remains pending.
- Social messages and the room unread marker are written together. Only joined members and owners receive markers. Fetching the matching history clears the current account's marker across devices. This measures retrieval, not whether the person read it. Separate trip planner chat has no such marker.
- Android and web refresh open chat inboxes. Android push is opt-in and needs an SNS platform application and Firebase configuration. The SNS family topic and local Android check-in notifications do not guarantee a specific recipient saw the event.
- Saving an email contact leaves it unlinked. Linked contacts are removed from both Circles. Removing a contact does not revoke existing trips, reviews or chat rooms.
- Deploy the API and infrastructure before releasing clients. Existing contacts without a closeFriend field default to unselected. Verify invitation acceptance, separate labels, story access and family revocation using two real accounts.

## My Circle follow-up

- Profile and Chats open My Circle. Filters include All, Friends, Close friends and Family. Parent, guardian and sibling labels count as Family.
- Verified users can claim or change a unique username (4–24 lowercase letters, digits or underscores, beginning with a letter). Direct requests use an exact username or verified mobile match. A different user cannot accept the request. Generic invitation links remain transferable.
- Requests expire after seven days. Both copies are updated transactionally. A request ID prevents an older action from approving a newer request. Acceptance creates both contacts without replacing existing labels.
- Updates shows up to 30 notices with a 30-day lifetime. New social messages replace the previous message notice for that room. Dismissing a notice does not mark the chat read. Refresh on focus or manually. The stored notices are separate from push delivery.
- Shared SNS notifications omit names, message bodies and checkpoint names. Trip chat notices go only to members. Check-ins include eligible reviewers with active grants. Live coordinates do not generate an inbox item per sample.
- Test two deployed accounts after releasing the activity route. Verify mobile and username lookup, cancel and retry, accept, dismiss, filter and family access revocation.

## Chat controls and privacy

- Social DMs, groups and joined invitation rooms support Mint, Apricot, Lavender and Sky. Theme and outgoing typing/receipt preferences are per account and room on this installation. The separate planner chat and Safar Saathi conversation do not use these controls.
- Typing transmits a boolean. Signals expire after 6.5 seconds on the server. Open chats poll every three seconds. The latest message can show who had it on screen. Receipt acknowledgements are separate from history retrieval and unread badges. Turning sharing off prevents new signals on this installation.
- Blocking removes Circle links and requests, denies direct chat and attachment access, filters Stories and prevents reconnection. Existing shared groups, trip memberships, family proposals and previously downloaded files remain. Revoke family versions and trip access separately. Existing media URLs can remain valid until expiry.
- Unblocking restores access to the old DM room without restoring Circle membership. Removing a contact alone does not block DMs.
- Legacy random-UUID email matches are returned as unlinked without rewriting the database. Reconnect using a direct request or invitation. Username changes release the old name.
- Before rollout, test two phones, switching accounts, stalled networks, revoked access, reduced screen widths and push on a locked phone. Automated tests cover authorization and the data-only payload, not live delivery.
