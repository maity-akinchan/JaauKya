import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, it } from "vitest";
import { JaauKyaStack } from "../lib/jaaukya-stack";

describe("JaauKyaStack AWS Infrastructure Assertions", () => {
  const app = new cdk.App();
  const stack = new JaauKyaStack(app, "TestJaauKyaStack", {
    env: { account: "123456789012", region: "ap-south-1" },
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

  it("configures Cognito RBAC groups for traveler and parent", () => {
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "traveler",
    });
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", {
      GroupName: "parent",
    });
  });

  it("secures HTTP API with Cognito JWT Authorizer", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
    });
  });

  it("grants least-privilege Bedrock Converse and Transcribe WebSocket permissions", () => {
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
  });

  it("provisions EventBridge Scheduler group, SNS topic, and CloudWatch alarms", () => {
    template.hasResourceProperties("AWS::Scheduler::ScheduleGroup", {
      Name: "jaaukya-reminders",
    });
    template.hasResourceProperties("AWS::SNS::Topic", {
      TopicName: "JaauKyaFamilyUpdates",
    });
    template.resourceCountIs("AWS::CloudWatch::Alarm", 2);
  });
});
