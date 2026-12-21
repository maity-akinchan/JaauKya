# Jaau Kya? 🎒

**Plan the trip together. Keep family in the loop.**

Jaau Kya? helps friends turn a rough trip idea into a plan they can discuss, check and share with family. Travelers compare routes, stays, timing and quotes, track the questions that still need an answer, and publish a clear family proposal. Parents can review that version, ask about its details, request a change, or approve it. The app keeps decisions attached to the version being reviewed, so a question like “Can you come back earlier?” can become a concrete request without silently rewriting the traveler’s plan.

The product is for adult travelers who choose to share trip information. It does not certify that weather, roads or destinations are safe, and it does not represent a quote as a booking. Unknowns stay visible for people to verify.

## What you can do

- **Plan with friends:** create a trip, compare options, collect place and cost details, and coordinate in a trip chat.
- **Keep a useful checklist:** assign practical questions, record answers and sources, and revisit checks when the related plan changes.
- **Share a reviewable family proposal:** publish a versioned snapshot with the fields you choose to share. Parents can inspect the plan and its open questions without needing access to the travelers’ private conversation.
- **Turn family concerns into next steps:** Safar Saathi answers from the authorized trip view when an AI provider is configured; supported changes are shown for review, and the traveler remains in control of applying them.
- **Explore India together:** browse illustrated destinations across all 28 states and 8 union territories, share photos and travel notes, and discover community recommendations.
- **Choose when to share updates:** send trip milestones and optional location check-ins to people you have chosen. Location sharing is not presented as continuous protection.

## My Circle and chats

Open **My Circle** from Profile or Chats to manage friends, family, usernames and incoming requests. Saving a contact alone does not create a connection. Blocking stops direct messaging and removes the relationship on both sides. Review existing shared trips and family access separately.

In social DMs and groups, open **Chat settings** to choose a colour theme or turn off typing and read receipts for that conversation on this device. The bell opens updates. Android push is optional and uses DynamoDB Streams, Lambda, SNS and Firebase Cloud Messaging. [Push setup](docs/aws-deployment.md#optional-android-push)

## How it is put together

The app is split across a native Android client and a responsive web client, backed by shared TypeScript schemas and server-side authorization. The architecture keeps family proposals as immutable versions, uses optimistic revisions to reject stale trip edits, and checks access against trip membership and family grants before returning private data. Checklist answers and plan dependencies are evaluated deterministically; AI output does not itself authorize a plan write.

Media uses private S3 objects and short-lived presigned URLs. Trip and social conversations are stored separately from proposal snapshots, with access scoped to their participants. These choices let the product share the right information with the right people while keeping trip plans, private questions and family review history distinct.

### AWS services and open source

- **Amazon Cognito** handles sign-in and identity.
- **Amazon API Gateway and AWS Lambda** provide authenticated application APIs and serverless handlers.
- **Amazon DynamoDB** stores trips, versioned family proposals, checks, memberships and conversations.
- **Amazon S3** stores private photo and chat media with presigned upload and retrieval URLs.
- **Amazon Bedrock** is the configured provider path for grounded assistant and content tasks where model access is available. The assistant has a deterministic fallback; a fallback response should not be confused with a live model response.
- **Amazon Location Service** supports place search and route estimates.
- **Amazon SNS and EventBridge Scheduler** support family notifications and scheduled reminders.
- **AWS CDK** defines the infrastructure; the Android client is Kotlin/Jetpack Compose, and the web client is Next.js with React. Shared contracts and runtime validation use TypeScript and Zod.

Cloud features require a configured deployment, identity pool/client settings and API URL. Provider access, credentials, search keys and regional service availability affect which integrations are active. See the deployment guide before treating any integration as live.

## Repository layout

```text
JaauKya/
├── app/         # Native Android client (Kotlin, Jetpack Compose)
├── shared/      # Shared schemas, trip logic, seed data and validation
├── backend/     # Node.js 22 AWS Lambda handlers and services
├── infra/       # AWS CDK infrastructure definition
├── web/         # Next.js 16 web client
└── docs/        # Product, system design, API, deployment and artwork documentation
```

## Local development

### TypeScript packages

Requires Node.js 20 or newer.

```bash
npm ci
npm run build
npm test
npm run synth --workspace=infra
npm run dev:web
```

The web sign-in and cloud-backed flows require the environment values described in the deployment guide. `cdk synth` creates a local CloudFormation template; it does not deploy AWS resources.

### Android

Requires the JDK and Android SDK versions configured by the project.

```bash
./gradlew :app:testDebugUnitTest :app:assembleDebug
```

## Documentation

- [Product requirements](docs/product-requirements.md)
- [System design and architecture](docs/system-design.md)
- [Architecture PDF](docs/jaaukya-architecture.pdf)
- [API contracts and authorization matrix](docs/api-contracts.md)
- [AWS deployment guide](docs/aws-deployment.md)
- [Family review workflow](docs/family-review.md)
- [36-region artwork prompts](docs/state-artwork-prompts.md)
- [App icons](docs/brand/README.md)

