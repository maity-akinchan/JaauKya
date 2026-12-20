# Backend risk remediation plan

## Problem and approach

Reduce abuse and LLM spend, close moderation and authorization gaps, protect user-submitted URLs, and make collaborative trip data safe to update, delete, list, and scale. Preserve current API behavior where possible; introduce migrations and compatibility handling where authorization or persisted data shapes change.

## Verified state in this checkout

- `infra/lib/jaaukya-stack.ts` configures one Cognito pool without MFA and an API Gateway HTTP API without visible route throttles.
- `backend/src/services/moderation.ts` calls Comprehend with `LanguageCode: "en"`, places user text in the Bedrock user message without a clear data boundary, and returns the local moderation result after provider failures. `backend/src/handlers/trips.ts` persists chat messages without moderation; SafarSaathi messages can invoke Bedrock.
- Trip ask is already routed in `backend/src/handlers/assistant.ts`; its provider failure path also returns a local answer.
- `backend/src/handlers/trips.ts` lets any trip member submit a full `Trip` replacement. `backend/src/lib/dynamo.ts` uses a conditional revision write, but delete only replaces META with a tombstone; chat reads are limited to the newest 60 and there is no cursor.
- The DynamoDB admin scan stops after 10 pages of 200 evaluated items. Trip listing reads each membership grant and trip separately.
- `backend/src/lib/auth.ts` derives traveler and parent workspace roles from the single `profile.role`.
- This checkout does not contain `/places/enrich`, poll routes, or `mapUrl`/`reviewUrl` fields. Treat those as pre-launch requirements for planned features, not existing defects. Repository inspection cannot verify live AWS account/model activation or deployed configuration.

## Prioritized work

### Protect expensive and user-generated operations

1. Add per-user, per-action quotas for every Bedrock/Comprehend-backed request, enforced atomically in DynamoDB before provider invocation. Add API Gateway route/stage throttles as a coarse outer guard, sensible Lambda concurrency limits, and alarms for request volume and model spend. Return an explicit `429` with retry guidance; make quota windows and limits configurable and test boundary/concurrency behavior.
2. Change moderation outage behavior to save submissions as `PENDING` and retry moderation rather than publish based on regex-only output. Prevent pending content from appearing publicly or reaching downstream prompts. Alert on provider failures and provide a bounded retry/manual-review path.
3. Use language-aware PII processing: call Comprehend only for supported languages; for Hindi, Bengali, and Hinglish, use a supported alternative or explicitly mark coverage gaps and route to review. Keep deterministic local checks as an additional layer, not a provider-outage approval fallback.
4. Delimit user content in moderation prompts and explicitly treat it as untrusted data; validate structured verdicts and reject malformed/provider-empty results. Moderate trip chat before persistence and before any SafarSaathi invocation, including the question text. Preserve an appropriate, explicit policy for ordinary chat versus assistant queries.
5. Before adding planned enrichment/poll endpoints, apply the same quota and moderation controls at the handler boundary, before any LLM call. Add end-to-end coverage proving rejected or over-quota inputs never invoke a provider.

### Authentication, authorization, and link safety

6. Require MFA for privileged admin access. Recommended design: isolate admin authentication with an admin-only pool/client configured for required MFA and ensure admin routes accept only the corresponding verified issuer/audience; do not rely on optional MFA enrollment in the shared user pool as an admin guarantee. Confirm recovery and break-glass procedures as part of rollout.
7. Replace the single account-wide traveler/parent role as the authorization source with capabilities plus context-specific grants. Derive trip access from traveler membership and parent access from the existing trip-scoped family grant; allow the same account to hold both kinds of access on different trips. Migrate existing profile roles and add cross-role authorization tests.
8. For future `mapUrl`/`reviewUrl` fields, require parsed HTTPS URLs and an explicit, centrally maintained hostname allow-list for supported map/review providers. Reject credentials, unsafe schemes, malformed hosts, and unapproved domains; apply link-count/spam rules to these fields too. Render links as untrusted external links and validate at both API and client boundaries.

### Trip integrity, deletion, and scale

9. Replace general full-trip PUT writes with typed domain operations or allow-listed partial updates. Keep optimistic revision checks and atomic conditions, but constrain each operation to fields the caller may change. Make plan-application and poll mutations idempotent and transaction-safe so simultaneous edits do not silently overwrite unrelated fields.
10. Keep a tombstone to prevent ID reuse, but add an asynchronous deletion workflow that queries and removes all trip-partition records (member grants, chat, family versions, feedback, and related rows) in bounded batches. Define retention exceptions explicitly; expose progress/errors for retries and cover account-level deletion requests as well as trip deletion.
11. Replace the fixed-page admin scans with cursor-based pagination and an appropriate index/query design. Return continuation tokens and ensure each response indicates whether more records exist; avoid silent truncation.
12. Remove trip-list N+1 reads by querying membership once and batch-reading trip META items, retrying unprocessed batch keys and preserving authorization checks.
13. Add cursor-based chat pagination using the DynamoDB sort key, retaining a bounded initial page. Define and configure message retention/TTL only after confirming product and deletion requirements. For polls or live chat updates, add a real-time delivery channel before shipping those features; do not treat polling a 60-message HTTP response as real-time synchronization.

## Validation and rollout

- Add focused unit/handler tests for quota enforcement, moderation provider failures and language handling, prompt-injection-resistant boundaries, chat moderation, URL allow-lists, role combinations, restricted trip mutations, and pagination.
- Add DynamoDB integration tests for concurrent updates, idempotency, batched reads, complete deletion, continuation tokens, and chat cursors/retention.
- Add CDK synthesis assertions for MFA enforcement, route throttles, Lambda limits, and any new indexes/TTL attributes. Verify the deployed Cognito configuration and Bedrock model access separately; source inspection alone cannot establish account state.
- Roll out schema/role changes with backward-compatible reads, migration metrics, and a rollback path. Enable quotas and moderation-pending behavior before launching additional LLM-backed endpoints.

## Notes

- Initial quota values, supported URL hostnames, message retention duration, and any moderation retry/manual-review service need product/operations values before implementation.
- API Gateway throttling is a coarse shared control; per-user quotas remain necessary because authenticated users can otherwise consume the shared allowance.
- The plan has been moved into the repository for implementation handoff.
