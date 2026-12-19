# Jaau Kya? — AWS Deployment Guide (`ap-south-1`)

This guide walks through deploying the entire **Jaau Kya?** backend (CDK), connecting the Android app, and hosting the Next.js Parent Web App on AWS Amplify.

---

## Prerequisites
- Node.js `>= 20` and npm `>= 10`
- AWS CLI v2 configured (`aws configure`) with permissions for CDK, Cognito, DynamoDB, Lambda, API Gateway, Bedrock, Transcribe, EventBridge Scheduler, SNS, and CloudWatch
- Amazon Bedrock model access enabled in `ap-south-1` (Mumbai) for `amazon.nova-lite-v1:0` (or override via `BEDROCK_MODEL_ID`)

---

## Step 1: Install Dependencies & Verify Locally

```bash
npm install
npm run build --workspace=shared
npm test
```

## Step 2: Bootstrap & Deploy AWS Infrastructure (CDK v2)

```bash
cd infra
npx cdk bootstrap aws://<ACCOUNT_ID>/ap-south-1
ALLOWED_ORIGINS="http://localhost:3000,https://<your-amplify-domain>" npx cdk deploy
```

Note the stack outputs printed after `cdk deploy`:
- `ApiBaseUrl`
- `UserPoolId`
- `AndroidClientId`
- `WebClientId`
- `SnsTopicArn`
- `Region` (`ap-south-1`)

---

## Step 3: Create Demo `traveler` and `parent` Cognito Users

```bash
# 1. Create traveler user (Aanya)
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

# 2. Create parent user (Mum)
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

Optional: Subscribe Mum's email to SNS updates:
```bash
aws sns subscribe \
  --topic-arn <SnsTopicArn> \
  --protocol email \
  --notification-endpoint mum@example.com \
  --region ap-south-1
```

---

## Step 4: Connect the Android App (`app/`)

Add the CDK outputs to your gitignored `local.properties` (never commit secrets or account-specific config):

```properties
JAAUKYA_API_BASE_URL=https://<api-id>.execute-api.ap-south-1.amazonaws.com
JAAUKYA_AWS_REGION=ap-south-1
JAAUKYA_COGNITO_CLIENT_ID=<AndroidClientId>
```

Build and install the APK:
```bash
./gradlew assembleDebug
```
Open the app, tap the top-right account/sync icon, and sign in with `aanya@example.com`.

---

## Step 5: Deploy the Parent Web App (`web/`) to AWS Amplify

1. In **AWS Amplify Hosting**, connect your GitHub repository (`maity-akinchan/JaauKya`).
2. Amplify automatically detects [web/amplify.yml](../web/amplify.yml) (`appRoot: web`).
3. Configure these environment variables in Amplify Console:
   - `NEXT_PUBLIC_API_BASE_URL=<ApiBaseUrl>`
   - `NEXT_PUBLIC_AWS_REGION=ap-south-1`
   - `NEXT_PUBLIC_COGNITO_CLIENT_ID=<WebClientId>`
4. Re-deploy `JaauKyaStack` with `ALLOWED_ORIGINS="https://<your-amplify-url>"` so CORS allows your live Amplify domain.

---

## Tear Down (Avoid Ongoing Costs)
```bash
cd infra && npx cdk destroy
```
*(Note: DynamoDB table and Cognito User Pool default to `RemovalPolicy.RETAIN` for safety — delete them manually in the AWS Console when finished testing.)*
