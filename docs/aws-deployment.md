# Jaau Kya? — AWS Deployment Guide (`ap-south-1` Mumbai)

This guide covers deploying **Jaau Kya? v2** (`JaauKyaStack`) to `ap-south-1`, configuring optional external web search, setting up Cognito users, wiring Android (`app/`) and Web (`web/`), and running live smoke tests.

---

## Prerequisites

- **Node.js `>= 20`** (Node 22 recommended) and **npm `>= 10`**
- **JDK 21** (required for Android Gradle / Robolectric builds)
- **AWS CLI v2** configured (`aws configure` or `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_REGION=ap-south-1`) with permissions for CDK, Cognito, DynamoDB, S3, Lambda, API Gateway v2, Bedrock, Comprehend, Amazon Location Places v2 (`geo-places`), Transcribe, EventBridge Scheduler, SNS, and CloudWatch
- **Amazon Bedrock** model access enabled in `ap-south-1` for `qwen.qwen3-32b-v1:0` (or override via `BEDROCK_MODEL_ID`)
- *(Optional)* External web-search API key (`SEARCH_API_KEY`) for **Tavily**, **Serper**, or **Brave Search** (`SEARCH_API_PROVIDER=tavily|serper|brave`). If omitted, `/v1/search/places` and `/v1/events` degrade gracefully using curated seeds, DynamoDB community data, Amazon Location Places v2, and Bedrock synthesis.

---

## Step 1: Install Dependencies, Export Seeds & Verify Locally

```bash
npm install
npm run build --workspace=shared   # Compiles @jaaukya/shared & exports jaaukya_seeds.json
npm test                           # Runs shared, backend, infra (CDK), and web tests
npm run synth --workspace=infra    # Verifies CloudFormation synthesis
```

To sync the Android raw seed bundle (`app/src/main/res/raw/jaaukya_seeds.json`) from `shared/` after editing seeds:
```bash
node shared/scripts/export-seeds.mjs app/src/main/res/raw/jaaukya_seeds.json
```

---

## Step 2: Bootstrap & Deploy `JaauKyaStack` (`ap-south-1`)

```bash
cd infra
npx cdk bootstrap aws://<ACCOUNT_ID>/ap-south-1

ALLOWED_ORIGINS="http://localhost:3000,https://<your-amplify-domain>" \
BEDROCK_MODEL_ID="qwen.qwen3-32b-v1:0" \
SEARCH_API_PROVIDER="tavily" \
SEARCH_API_KEY="<optional-search-api-key>" \
npx cdk deploy --require-approval never
```

Record all 8 stack outputs printed by `cdk deploy`:
- `ApiBaseUrl` (`https://<api-id>.execute-api.ap-south-1.amazonaws.com`)
- `MediaBucketName` (private S3 bucket for spot/thread/trip/profile photos)
- `UserPoolId` (`ap-south-1_xxxxxxxxx`)
- `AndroidClientId`
- `WebClientId`
- `TableName` (`JaauKyaTable`)
- `SnsTopicArn`
- `Region` (`ap-south-1`)

> **Note on Amazon Location Places v2**: `SpotsFn` and `SearchEventsFn` use `@aws-sdk/client-geo-places` (`geo-places:SearchText`) natively in `ap-south-1` — no legacy `AWS::Location::PlaceIndex` resource is needed.

---

## Step 3: Cognito Sign-Up & Optional Demo Accounts

Self-registered users can sign up directly inside the Android and Web onboarding flows (`SignUp` → `ConfirmSignUp`). On first `PUT /v1/profile`, `ProfileFn` automatically syncs the user's Cognito group (`traveler` or `parent`).

To also pre-provision demo accounts via CLI:
```bash
# Traveler user (Aanya)
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username aanya@example.com \
  --user-attributes Name=email,Value=aanya@example.com Name=email_verified,Value=true Name=name,Value="Aanya" \
  --region ap-south-1

aws cognito-idp admin-set-user-password \
  --user-pool-id <UserPoolId> \
  --username aanya@example.com \
  --password "ChangeMe123" \
  --permanent --region ap-south-1

aws cognito-idp admin-add-user-to-group \
  --user-pool-id <UserPoolId> \
  --username aanya@example.com \
  --group-name traveler --region ap-south-1

# Parent user (Mum)
aws cognito-idp admin-create-user \
  --user-pool-id <UserPoolId> \
  --username mum@example.com \
  --user-attributes Name=email,Value=mum@example.com Name=email_verified,Value=true Name=name,Value="Mum" \
  --region ap-south-1

aws cognito-idp admin-set-user-password \
  --user-pool-id <UserPoolId> \
  --username mum@example.com \
  --password "ChangeMe123" \
  --permanent --region ap-south-1

aws cognito-idp admin-add-user-to-group \
  --user-pool-id <UserPoolId> \
  --username mum@example.com \
  --group-name parent --region ap-south-1
```

---

## Step 4: Wire Android (`app/`) & Web (`web/`)

### Android (`local.properties`, gitignored)
```properties
JAAUKYA_API_BASE_URL=https://<api-id>.execute-api.ap-south-1.amazonaws.com
JAAUKYA_AWS_REGION=ap-south-1
JAAUKYA_COGNITO_CLIENT_ID=<AndroidClientId>
```
Build & run Android verification:
```bash
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew testDebugUnitTest assembleDebug
```

### Web (`web/.env.local` or AWS Amplify Console)
```bash
NEXT_PUBLIC_API_BASE_URL=https://<api-id>.execute-api.ap-south-1.amazonaws.com
NEXT_PUBLIC_AWS_REGION=ap-south-1
NEXT_PUBLIC_COGNITO_CLIENT_ID=<WebClientId>
```
After connecting your repository in AWS Amplify Hosting (`web/amplify.yml`), re-run `cdk deploy` with your live Amplify domain included in `ALLOWED_ORIGINS`.

---

## Step 5: Live `ap-south-1` Smoke Test (`curl`)

```bash
# 1. Obtain Cognito IdToken
ID_TOKEN=$(aws cognito-idp initiate-auth \
  --auth-flow USER_PASSWORD_AUTH \
  --client-id <WebClientId> \
  --auth-parameters USERNAME=aanya@example.com,PASSWORD="ChangeMe123" \
  --region ap-south-1 \
  --query 'AuthenticationResult.IdToken' --output text)

API="<ApiBaseUrl>"

# 2. Save profile & verify Cognito group sync
curl -sS -X PUT "$API/v1/profile" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"displayName":"Aanya","role":"traveler","homeCity":"Bengaluru","homeRegionCode":"IN-KA","preferredLanguage":"en-IN","onboardingCompleted":true}'

# 3. Fetch all 36 regions & discover Himachal Pradesh spots via Amazon Location Places v2
curl -sS "$API/v1/regions" -H "Authorization: Bearer $ID_TOKEN" | jq '.totalRegions'
curl -sS "$API/v1/regions/IN-HP/spots?discover=true&q=Manali%20cafe" -H "Authorization: Bearer $ID_TOKEN" | jq '.spots | length'

# 4. Verify AI moderation blocks PII/toxic input (422) and accepts clean thread (201)
curl -i -sS -X POST "$API/v1/regions/IN-HP/threads" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Call me","body":"Call me at +91 9876543210 for tickets","postType":"tip"}'

curl -sS -X POST "$API/v1/regions/IN-HP/threads" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Old Manali morning walks","body":"Early walks along Manu Temple road are peaceful before shops open.","postType":"tip"}'

# 5. Verify S3 presigned media upload & re-sign endpoint
PRESIGN=$(curl -sS -X POST "$API/v1/media/presign" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"scope":"spot","targetId":"IN-HP","contentType":"image/jpeg","fileSizeBytes":1024}')
MEDIA_ID=$(echo "$PRESIGN" | jq -r '.mediaId')
curl -sS "$API/v1/media/$MEDIA_ID" -H "Authorization: Bearer $ID_TOKEN" | jq '.url'

# 6. Verify AI Place Search & Upcoming Events
curl -sS -X POST "$API/v1/search/places" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query":"quiet cafe","regionCode":"IN-HP"}' | jq '{aiOverview, sourcesUsed}'

curl -sS "$API/v1/events?regionCode=IN-RJ" -H "Authorization: Bearer $ID_TOKEN" | jq '{regionName, externalSearchConfigured, count: (.events | length)}'
```

---

## Tear Down

```bash
cd infra && npx cdk destroy
```
*(Note: `UserPool`, `JaauKyaTable`, and `JaauKyaMediaBucket` use `RemovalPolicy.RETAIN` to protect user data — empty and remove them manually in the AWS Console when retiring an environment.)*

## SafarSaathi rollout checks

Deploy the API, database permissions and functions together before updating clients. Confirm the configured Bedrock model supports Converse and tool use in Mumbai. Test a real answer and a forced provider failure separately because the local fallback can mask configuration problems. Check the [regional model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-qwen-qwen3-32b.html) before overriding the model. No booking credentials are needed for the regional Places lookup.

1. Sign in with separate organiser, friend and family accounts. Save each verified profile. Link the friend and family email addresses in the organiser's circle.
2. Create a trip and add the friend. Ask privately, reopen the room on another device and check that neither private message appears. Ask together and check the question and reply appear once.
3. Share a family copy with names and costs disabled. Verify the recipient can read that copy and send feedback but cannot access chat, trip media or raw updates. Confirm the friend cannot see the family discussion.
4. Remove the friend, revoke the family copy and repeat reads from both devices. Previously viewed data and already issued temporary media links may remain accessible until cleared or expired.
5. Check the planner counter with test data in a separate environment. The response should be null for 99 unique creators, 100 for 100 through 199, and unchanged for repeat trips by the same account. Markers persist after deletion to preserve historical totals.


## Live voice and Android invitation links

- Set `GEMINI_API_KEY` when deploying the API. Optional `GEMINI_LIVE_MODEL_ID` defaults to `gemini-2.5-flash-native-audio-preview-12-2025`; use a Live API audio model enabled for your project. This is independent of the text model/provider. Voice is a short-lived, read-only conversation; if unavailable the original hands-free/text controls remain available.
- Test on HTTPS and a real Android device with microphone permission. Speak while the assistant is responding, switch language, leave the screen, background the app and deny permission. Check that audio ends. Test a redacted family snapshot and revoked proposal.
- Build a configured APK with `JAAUKYA_WEB_APP_URL=https://your-amplify-domain` in local.properties or the build environment, alongside the API and Cognito configuration. Sign the release APK with your own signing key; do not distribute the unconfigured debug build.
- Upload that signed APK to a dedicated public download object or static hosting asset, then set `NEXT_PUBLIC_ANDROID_APK_URL` to its HTTPS URL in Amplify and rebuild the web app. The download button appears before login. Do not make the private media bucket public.
- Share an invitation from Profile on either platform. Recipients can open the link, sign up/sign in, and explicitly accept it; or paste the code in the Android Profile screen. Each code expires in seven days and can be redeemed once. Acceptance connects accounts, but never grants access to a trip.

### Mobile verification and lookup

The traveler and family user pool uses Amazon Cognito phone verification. Signup still confirms the email first. Once profile setup is complete, the app asks new users and returning users without a verified mobile to complete the SMS step. The admin pool stays on its separate sign-in flow.

Before rolling out the clients, deploy the updated user pool and profile Lambda. Check the Cognito SMS role and verify delivery to an Indian mobile in the target AWS account. Cognito uses Amazon SNS SMS configuration. Sandbox accounts can send only to verified test destinations. Confirm production SMS access, spending limits and applicable India sender and template registration with AWS before enforcing the gate for real users.

The profile service links a number only after Cognito confirms verification for the same signed-in user. Circle lookup uses an exact Indian mobile number and returns a profile match. The existing single-use invitation allows the recipient to accept the connection.

### Share links on Amplify

Use the HTTPS origin of the deployed Next.js app for Android's `JAAUKYA_WEB_APP_URL`. The web app defaults to the browser's current origin. Set `NEXT_PUBLIC_WEB_APP_URL` at web build time to point preview builds to a canonical host. Serve the Next.js `/share` page directly and keep it out of custom rewrites to the home page.

The share handler reads the fragment in the browser. It can open Home, a region, an authorized family proposal or the Circle invitation form. Circle codes expire after seven days and require explicit acceptance. Sharing a Circle link does not grant trip membership. Each link includes an anonymous referral ID stored only in the recipient's browser session. No referral rewards or identity tracking are enabled. Check-ins keep location data in the message body and do not depend on a network request for the link.

### My Circle and Updates

Deploy the updated CDK stack before the clients. The authenticated POST route `/v1/circle/activity` uses the profile Lambda and existing DynamoDB table. Existing TTL on `expiresAt` handles request and notice cleanup. No backfill is required. Changing a username atomically releases the old handle.

The in-app inbox uses DynamoDB. The shared SNS topic is for generic notifications only. Device push is configured separately.

### Optional Android push

1. Register Android package `com.jaaukya.app` in Firebase. Create an Amazon SNS platform application for FCM HTTP v1 in the same AWS account and region as the stack. Configure its service account through SNS. Keep that private credential out of Android builds and Git.
2. Set `JAAUKYA_PUSH_APPLICATION_ARN` in the CDK environment to the SNS application ARN, for example `arn:aws:sns:ap-south-1:123456789012:app/GCM/JaauKya`. Keep it set for subsequent deployments. Without the setting the optional stream and delivery Lambda are omitted. Inspect the CDK diff before deployment.
3. Supply the Firebase Android client values via local.properties or build environment. Use `FIREBASE_APP_ID` for the mobile SDK app ID, `FIREBASE_API_KEY` for the restricted client key, `FIREBASE_SENDER_ID` for the project number and `FIREBASE_PROJECT_ID` for the project ID. Rebuild Android. The push toggle appears only with Firebase configured.
4. Sign in on a device with Google Play services. Enable push in the notifications panel and grant Android notification permission. From a second account send a request, accept it and send a DM. Check delivery, logout suppression, opt-out and the in-app inbox independently.

The authenticated POST endpoint `/v1/profile/push` registers a token or clears the binding with a null token. The latest registered Android device receives notifications for the account. A new authenticated app launch refreshes the 30-day binding. Stream filters match notices and requests. The worker skips outgoing requests, looks up the recipient endpoint and sends a data-only event with an account hash and event ID. Sensitive chat content and location details stay out of the payload. Delivery can be delayed, duplicated or dropped. The in-app inbox remains available without Firebase.
