import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import { createAuthResources } from "./constructs/auth";
import { createHttpApi } from "./constructs/http-api";
import { createLambdaResources } from "./constructs/lambdas";
import { createObservabilityAlarms } from "./constructs/observability";
import { createStorageResources } from "./constructs/storage";

export interface JaauKyaStackProps extends cdk.StackProps {
  /** Allowed web origins for CORS (e.g., Amplify app URL + local dev). */
  allowedOrigins?: string[];
  /** Amazon Bedrock model ID for grounded Q&A, AI moderation, and discovery synthesis. */
  bedrockModelId?: string;
  /** Optional Google Gemini API key for automatic fallback when Bedrock is unavailable. */
  geminiApiKey?: string;
  /** Google Gemini model ID (default: gemini-2.5-flash). */
  geminiModelId?: string;
  /** Primary AI provider ("bedrock" | "gemini"). Defaults to "bedrock". */
  aiPrimaryProvider?: string;
  /** Optional external web-search API key for place search and upcoming events. */
  searchApiKey?: string;
  /** External web-search provider ("tavily" | "serper" | "brave"). */
  searchApiProvider?: string;
  /** Per-user minute quotas for provider-backed actions. */
  quotaLimits?: Partial<{ assistant: number; search: number; moderation: number; tripAssistant: number }>;
  /** Alert threshold for Bedrock InvokeModel count per 5-minute period. */
  bedrockInvocationAlarmThreshold?: number;
}

export class JaauKyaStack extends cdk.Stack {
  public readonly apiUrlOutput: cdk.CfnOutput;
  public readonly mediaBucketOutput: cdk.CfnOutput;

  constructor(scope: Construct, id: string, props: JaauKyaStackProps = {}) {
    super(scope, id, props);

    const bedrockModelId = props.bedrockModelId ?? "qwen.qwen3-32b-v1:0";
    const allowedOrigins = props.allowedOrigins ?? ["http://localhost:3000"];
    const enableMobileOtp = process.env.ENABLE_MOBILE_OTP === "true";
    const pushArn = process.env.JAAUKYA_PUSH_APPLICATION_ARN?.trim();

    const auth = createAuthResources(this, enableMobileOtp);
    const storage = createStorageResources(this, allowedOrigins, pushArn);
    const fns = createLambdaResources(this, auth, storage, {
      backendDir: path.resolve(__dirname, "../../backend/src/handlers"),
      bedrockModelId,
      aiSharedEnv: {
        BEDROCK_MODEL_ID: bedrockModelId,
        GEMINI_API_KEY: props.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "",
        GEMINI_MODEL_ID: props.geminiModelId ?? process.env.GEMINI_MODEL_ID ?? "gemini-2.5-flash",
        GEMINI_LIVE_MODEL_ID:
          process.env.GEMINI_LIVE_MODEL_ID ?? "gemini-2.5-flash-native-audio-preview-12-2025",
        AI_PRIMARY_PROVIDER: props.aiPrimaryProvider ?? process.env.AI_PRIMARY_PROVIDER ?? "bedrock",
        AI_ENABLED: "true",
      },
      quotaEnvironment: {
        QUOTA_ASSISTANT_PER_MINUTE: String(props.quotaLimits?.assistant ?? 5),
        QUOTA_SEARCH_PER_MINUTE: String(props.quotaLimits?.search ?? 10),
        QUOTA_MODERATION_PER_MINUTE: String(props.quotaLimits?.moderation ?? 12),
        QUOTA_TRIP_ASSISTANT_PER_MINUTE: String(props.quotaLimits?.tripAssistant ?? 5),
      },
      searchApiKey: props.searchApiKey ?? process.env.SEARCH_API_KEY ?? "",
      searchApiProvider: props.searchApiProvider ?? process.env.SEARCH_API_PROVIDER ?? "tavily",
      enableMobileOtp,
      enableReservedConcurrency: process.env.ENABLE_RESERVED_CONCURRENCY === "true",
      moderationFallbackMode: process.env.MODERATION_FALLBACK_MODE ?? "allow_deterministic",
      pushArn,
    });

    const httpApi = createHttpApi(this, auth, fns, allowedOrigins);
    createObservabilityAlarms(this, fns, bedrockModelId, props.bedrockInvocationAlarmThreshold);

    this.apiUrlOutput = new cdk.CfnOutput(this, "ApiBaseUrl", {
      value: httpApi.apiEndpoint,
      description: "HTTPS endpoint for Android BuildConfig and Next.js Amplify env",
    });
    this.mediaBucketOutput = new cdk.CfnOutput(this, "MediaBucketName", {
      value: storage.mediaBucket.bucketName,
      description: "Private S3 bucket for community photos, profile media, and social chat attachments",
    });
    new cdk.CfnOutput(this, "UserPoolId", { value: auth.userPool.userPoolId });
    new cdk.CfnOutput(this, "AndroidClientId", { value: auth.androidClient.userPoolClientId });
    new cdk.CfnOutput(this, "WebClientId", { value: auth.webClient.userPoolClientId });
    new cdk.CfnOutput(this, "AdminUserPoolId", { value: auth.adminUserPool.userPoolId });
    new cdk.CfnOutput(this, "AdminClientId", { value: auth.adminClient.userPoolClientId });
    new cdk.CfnOutput(this, "TableName", { value: storage.table.tableName });
    new cdk.CfnOutput(this, "SnsTopicArn", { value: storage.familyUpdatesTopic.topicArn });
    new cdk.CfnOutput(this, "Region", { value: this.region });
  }
}
