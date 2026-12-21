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
            AllowedOrigins: [
              "http://localhost:3000",
              "https://main.example.amplifyapp.com",
            ],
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

  it("configures Cognito RBAC groups for admin, traveler and parent", () => {
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "admin",
      Precedence: 0,
    });

    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "traveler",
    });
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "parent",
    });
  });

  it("isolates admin authentication behind a required software-token MFA pool", () => {
    template.hasResourceProperties("AWS::Cognito::UserPool", {
      MfaConfiguration: "ON",
      EnabledMfas: ["SOFTWARE_TOKEN_MFA"],
    });
    template.hasResourceProperties("AWS::ApiGatewayV2::Stage", {
      DefaultRouteSettings: {
        ThrottlingBurstLimit: 40,
        ThrottlingRateLimit: 20,
      },
    });
    template.hasResourceProperties("AWS::DynamoDB::Table", {
      TimeToLiveSpecification: { AttributeName: "expiresAt", Enabled: true },
    });
  });

  it("enables SMS verification for the traveler and family user pool", () => {
    template.hasResourceProperties("AWS::Cognito::UserPool", {
      UserPoolName: "jaaukya-users",
      AutoVerifiedAttributes: Match.arrayWith(["phone_number"]),
      SmsConfiguration: Match.objectLike({ SnsCallerArn: Match.anyValue() }),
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
      "GET /v1/trips/{tripId}/versions",
      "POST /v1/trips/{tripId}/versions",
      "DELETE /v1/trips/{tripId}/versions/{versionNumber}",
      "POST /v1/voice/presign",
      "GET /v1/profile",
      "PUT /v1/profile",
      "POST /v1/profile/mobile",
      "GET /v1/circle",
      "POST /v1/circle",
      "DELETE /v1/circle/{connectionId}",
      "GET /v1/regions",
      "GET /v1/regions/{regionCode}/spots",
      "POST /v1/regions/{regionCode}/spots",
      "POST /v1/spots/{spotId}/rate",
      "POST /v1/spots/{spotId}/highlight",
      "GET /v1/feed",
      "POST /v1/threads/{threadId}/helpful",
      "GET /v1/regions/{regionCode}/threads",
      "POST /v1/regions/{regionCode}/threads",
      "GET /v1/threads/{threadId}/comments",
      "POST /v1/threads/{threadId}/comments",
      "POST /v1/reports",
      "POST /v1/media/presign",
      "GET /v1/media/{mediaId}",
      "POST /v1/search/places",
      "GET /v1/events",
      "GET /v1/admin/overview",
      "GET /v1/admin/users",
      "PUT /v1/admin/users/{userSub}",
      "GET /v1/admin/moderation",
      "POST /v1/admin/moderation/reports/{reportId}/resolve",
      "POST /v1/admin/content/{targetType}/{targetId}/moderate",
      "POST /v1/admin/spots",
      "GET /v1/admin/audit",
      "GET /v1/admin/trip-deletions",
    ];

    for (const routeKey of expectedRoutes) {
      template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
        RouteKey: routeKey,
      });
    }
  });

  it("provisions the core functions and the optional push worker", () => {
    const push = !!process.env.JAAUKYA_PUSH_APPLICATION_ARN?.trim();
    template.resourceCountIs("AWS::Lambda::Function", push ? 13 : 12);
    if(push) {
      template.hasResourceProperties("AWS::DynamoDB::Table",{StreamSpecification:{StreamViewType:"NEW_IMAGE"}});
      template.hasResourceProperties("AWS::Lambda::EventSourceMapping",{StartingPosition:"LATEST",MaximumRetryAttempts:2});
    }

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
          BEDROCK_MODEL_ID: "qwen.qwen3-32b-v1:0",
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
    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: "AdminCognitoUserAndRoleManagement",
            Action: [
              "cognito-idp:AdminAddUserToGroup",
              "cognito-idp:AdminRemoveUserFromGroup",
              "cognito-idp:AdminDisableUser",
              "cognito-idp:AdminEnableUser",
            ],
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

  it("provisions EventBridge Scheduler group, SNS topic, 6 CloudWatch alarms, and stack outputs", () => {
    template.hasResourceProperties("AWS::Scheduler::ScheduleGroup", {
      Name: "jaaukya-reminders",
    });
    template.hasResourceProperties("AWS::SNS::Topic", {
      TopicName: "JaauKyaFamilyUpdates",
    });
    template.resourceCountIs("AWS::CloudWatch::Alarm", 13);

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
