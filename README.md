# Jaau Kya? 🎒🏔️

**Friends ke saath planning.**  
**Ghar walon ke saath understanding.**  
**Aur apne liye thodi travelling.**

### SafarSaathi

Open Chat on Android or Trip chat and planning in the web trip preview. Ask privately to keep the question and reply out of group history. Ask together to share both with current and future members. Only the organiser can add a linked friend, remove access or share a family copy. New invitations require a verified email. Existing users can save their profile again to register it.

Regional totals count distinct creators of new trips since rollout. Totals are hidden below 100 and rounded down to the nearest hundred. They do not measure attendance, bookings or individual attractions.

**Jaau Kya?** is a full-stack, serverless consumer travel planning and regional exploration community platform across **all 28 Indian States and 8 Union Territories**, built with Kotlin + Jetpack Compose (`app/`), Next.js 16 (`web/`), shared TypeScript contracts (`shared/`), and AWS Lambda + CDK in **`ap-south-1` (Mumbai)** (`backend/`, `infra/`).

Trip details come from travelers and their sources. Quotes can change. Review outstanding checks before making decisions about weather, access or bookings.

[Family review workflow](docs/family-review.md) · [App icons](docs/brand/README.md) · [36 landmark illustrations](docs/region-art-gallery.jpg)

---

## Key Capabilities (v2)

1. **Unified Onboarding, Profile & Family/Friends Circle**
   - Both **Travelers** and **Parents** onboard cleanly, choose their role and preferred language (`en-IN`, `hi-IN`, `bn-IN`, `hinglish`), manage their Family & Friends circle, and participate across regional discovery and community threads.
2. **All 28 States & 8 Union Territories with Landmark Illustrations**
   - Dedicated screens, seasonal windows, highlights, predefined trip templates (`12+` famous Indian circuits + per-region starter generator), and original landmark covers with lightweight thumbnail variants (`docs/state-artwork-prompts.md`).
3. **Categorized Visiting Spots, Ratings, Highlights & Cloud Photo Sharing**
   - Hotels, monuments, restaurants, cafes, nature spots, spiritual sites, and markets — seeded across all 36 regions (`77` curated spots), enriched via Amazon Location Places API v2 (`@aws-sdk/client-geo-places`), rated/highlighted by users, and paired with device photo picking + private S3 presigned uploads.
4. **AI-Moderated Regional Community & Cold-Start Starters**
   - `72` clearly badged `"Curated Starter"` discussions, local tips, and spot highlights alongside real traveler/parent posts. User submissions are moderated server-side via deterministic guards + Amazon Comprehend PII detection + Amazon Bedrock (`qwen.qwen3-32b-v1:0`).
5. **AI Place Search & Upcoming Events**
   - Combines in-app community threads, curated/DynamoDB spots, Amazon Location Places v2, optional external web search (`Tavily` / `Serper` / `Brave` via `SEARCH_API_KEY`), and Bedrock Converse synthesis — degrading gracefully to curated calendars when no external search key is configured.
6. **Deterministic Dependency Invalidation & Privacy-Bounded Family Proposals**
   - Swapping stays or party sizes invalidates dependent checklist checks cleanly while preserving unaffected answers, uses integer-paise math, and lets parents review immutable, privacy-projected `Version` snapshots with multilingual Bedrock Q&A and streaming voice.

---

## Monorepo Layout

```text
JaauKya/
├── app/         # Native Android app (Kotlin, Jetpack Compose, Material 3, OkHttp, Robolectric)
├── shared/      # Shared Zod schemas, 36-region seeds, deterministic dependency & moderation helpers
├── backend/     # AWS Lambda handlers (Node.js 22 ARM64): Trips, Family, Assistant, Updates, Profile, Spots, Community, Media, Search
├── infra/       # AWS CDK v2 (ap-south-1): Cognito, HTTP API, DynamoDB + GSI1, S3 Media Bucket, SNS, Scheduler, Alarms
├── web/         # Next.js 15 Consumer & Parent Web App (Vitest + Amplify Hosting)
└── docs/        # System Design, API Contracts, AWS Deployment Guide, and 36-Region Artwork Prompts
```

---

## Quick Start (Local Development & Verification)

### 1. TypeScript Packages (`shared`, `backend`, `infra`, `web`)
```bash
npm ci
npm run build --workspace=shared
npm test                          # Runs shared + backend + infra (+ web vitest)
npm run synth --workspace=infra   # Synthesizes CloudFormation template for ap-south-1
npm run build --workspace=web     # Builds Next.js Web App
npm run dev:web                   # Starts the web sign-in screen on port 3000
```

Cloud features on both clients require deployed API and Cognito configuration. See the configuration section of the deployment guide.

### 2. Android App (`app/`) — Requires JDK 21 and Android SDK 35
```bash
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew testDebugUnitTest assembleDebug
```
- Debug APK: `app/build/outputs/apk/debug/app-debug.apk`
- Rendered UI screenshots: `app/build/reports/screenshots/*.png`

### 3. Deploy to AWS (`ap-south-1`)
See [docs/aws-deployment.md](docs/aws-deployment.md) for `cdk deploy`, `SEARCH_API_KEY` configuration, Cognito setup, Amplify Hosting, and live `curl` smoke tests.

---

## Documentation
- [Product Requirements](docs/product-requirements.md)
- [Architecture PDF](docs/jaaukya-architecture.pdf)
- [System Design & Architecture](docs/system-design.md)
- [API Contracts & Authorization Matrix](docs/api-contracts.md)
- [AWS Deployment Guide (`ap-south-1`)](docs/aws-deployment.md)
- [36 States & UTs Artwork Prompts](docs/state-artwork-prompts.md)
