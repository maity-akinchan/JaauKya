import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { JaauKyaStack } from "../lib/jaaukya-stack";

describe("JaauKyaStack AWS Infrastructure Assertions (v1 + v2)", () => {
  const app = new cdk.App();
  const stack = new JaauKyaStack(app, "TestJaauKyaStack", {
    env: { account: "123456789012", region: "ap-south-1" },
    allowedOrigins: ["http://localhost:3000", "https://main.example.amplifyapp.com"],
    searchApiKey: "test-search-key",
    searchApiProvider: "tavily",
  });
  const template = Template.fromStack(stack);

  it("provisions single-table DynamoDB with PITR and GSI1", () => {
    template.hasResourceProperties("AWS::DynamoDB::Table", {
      TableName: "JaauKyaTable",
      BillingMode: "PAY_PER_REQUEST",
      PointInTimeRecoverySpecification: {
        PointInTimeRecoveryEnabled: true,
      },
      GlobalSecondaryIndexes: Match.arrayWith([
        Match.objectLike({ IndexName: "GSI1" }),
      ]),
    });
  });

  it("provisions private S3 media bucket with BlockPublicAccess, SSE-S3, CORS, and tmp lifecycle", () => {
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketEncryption: {
        ServerSideEncryptionConfiguration: Match.arrayWith([
          Match.objectLike({
            ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" },
          }),
        ]),
      },
      CorsConfiguration: {
        CorsRules: Match.arrayWith([
          Match.objectLike({
            AllowedHeaders: ["*"],
            AllowedMethods: Match.arrayWith(["PUT", "GET", "HEAD"]),
            AllowedOrigins: Match.arrayWith([
              "http://localhost:3000",
              "https://main.example.amplifyapp.com",
              "*",
            ]),
          }),
        ]),
      },
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Id: "ExpireTmpUploads",
            Prefix: "tmp/",
            ExpirationInDays: 7,
            Status: "Enabled",
          }),
        ]),
      },
    });
  });

  it("configures Cognito RBAC groups for traveler and parent", () => {
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "traveler",
    });
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "parent",
    });
  });

  it("secures HTTP API with Cognito JWT Authorizer and registers all v1 + v2 routes", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
    });

    const expectedRoutes = [
      "GET /v1/trips",
      "POST /v1/trips",
      "GET /v1/trips/{tripId}",
      "PUT /v1/trips/{tripId}",
      "DELETE /v1/trips/{tripId}",
      "GET /v1/family/trips",
      "POST /v1/voice/presign",
      "GET /v1/profile",
      "PUT /v1/profile",
      "GET /v1/circle",
      "POST /v1/circle",
      "DELETE /v1/circle/{connectionId}",
      "GET /v1/regions",
      "GET /v1/regions/{regionCode}/spots",
      "POST /v1/regions/{regionCode}/spots",
      "POST /v1/spots/{spotId}/rate",
      "POST /v1/spots/{spotId}/highlight",
      "GET /v1/regions/{regionCode}/threads",
      "POST /v1/regions/{regionCode}/threads",
      "GET /v1/threads/{threadId}/comments",
      "POST /v1/threads/{threadId}/comments",
      "POST /v1/media/presign",
      "GET /v1/media/{mediaId}",
      "POST /v1/search/places",
      "GET /v1/events",
    ];

    for (const routeKey of expectedRoutes) {
      template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
        RouteKey: routeKey,
      });
    }
  });

  it("provisions all 10 ARM64 Node 22 Lambda functions with matching env vars", () => {
    template.resourceCountIs("AWS::Lambda::Function", 10);

    template.hasResourceProperties("AWS::Lambda::Function", {
      Runtime: "nodejs22.x",
      Architectures: ["arm64"],
      MemorySize: 256,
      Environment: {
        Variables: Match.objectLike({
          TABLE_NAME: Match.anyValue(),
          USER_POOL_ID: Match.anyValue(),
        }),
      },
    });

    template.hasResourceProperties("AWS::Lambda::Function", {
      Environment: {
        Variables: Match.objectLike({
          TABLE_NAME: Match.anyValue(),
          MEDIA_BUCKET: Match.anyValue(),
          MEDIA_BUCKET_NAME: Match.anyValue(),
          BEDROCK_MODEL_ID: "amazon.nova-lite-v1:0",
          SEARCH_API_KEY: "test-search-key",
          SEARCH_API_PROVIDER: "tavily",
        }),
      },
    });
  });

  it("grants least-privilege Bedrock, Comprehend PII, GeoPlaces v2, Transcribe, and Cognito group sync IAM", () => {
    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: "BedrockConverseGroundedQA",
            Action: "bedrock:InvokeModel",
          }),
          Match.objectLike({
            Sid: "TranscribeStreamingPresignedWebSocket",
            Action: "transcribe:StartStreamTranscriptionWebSocket",
          }),
        ]),
      },
    });

    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: "SyncUserProfileRoleGroup",
            Action: [
              "cognito-idp:AdminAddUserToGroup",
              "cognito-idp:AdminRemoveUserFromGroup",
            ],
          }),
        ]),
      },
    });

    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: "BedrockSpotModeration",
            Action: "bedrock:InvokeModel",
          }),
          Match.objectLike({
            Sid: "ComprehendPiiModeration",
            Action: "comprehend:DetectPiiEntities",
          }),
          Match.objectLike({
            Sid: "AmazonLocationPlacesV2Search",
            Action: "geo-places:SearchText",
          }),
        ]),
      },
    });
  });

  it("avoids legacy PlaceIndex and ap-south-1-unsupported DetectToxicContent", () => {
    template.resourceCountIs("AWS::Location::PlaceIndex", 0);

    const policies = template.findResources("AWS::IAM::Policy");
    const serialized = JSON.stringify(policies);
    expect(serialized).not.toContain("comprehend:DetectToxicContent");
  });

  it("provisions EventBridge Scheduler group, SNS topic, 5 CloudWatch alarms, and stack outputs", () => {
    template.hasResourceProperties("AWS::Scheduler::ScheduleGroup", {
      Name: "jaaukya-reminders",
    });
    template.hasResourceProperties("AWS::SNS::Topic", {
      TopicName: "JaauKyaFamilyUpdates",
    });
    template.resourceCountIs("AWS::CloudWatch::Alarm", 5);

    template.hasOutput("ApiBaseUrl", {});
    template.hasOutput("UserPoolId", {});
    template.hasOutput("AndroidClientId", {});
    template.hasOutput("WebClientId", {});
    template.hasOutput("TableName", {});
    template.hasOutput("SnsTopicArn", {});
    template.hasOutput("Region", {});
    template.hasOutput("MediaBucketName", {});
  });
});
