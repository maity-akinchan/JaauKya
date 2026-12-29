import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as sns from "aws-cdk-lib/aws-sns";
import * as sqs from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";

export interface StorageResources {
  table: dynamodb.Table;
  mediaBucket: s3.Bucket;
  familyUpdatesTopic: sns.Topic;
  schedulerGroup: scheduler.CfnScheduleGroup;
  tripDeletionQueue: sqs.Queue;
  tripDeletionDlq: sqs.Queue;
}

export function createStorageResources(
  scope: Construct,
  allowedOrigins: string[],
  pushArn?: string
): StorageResources {
  const table = new dynamodb.Table(scope, "JaauKyaTable", {
    ...(pushArn ? { stream: dynamodb.StreamViewType.NEW_IMAGE } : {}),
    tableName: "JaauKyaTable",
    partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
    sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
    billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    encryption: dynamodb.TableEncryption.AWS_MANAGED,
    pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    timeToLiveAttribute: "expiresAt",
    removalPolicy: cdk.RemovalPolicy.RETAIN,
  });

  table.addGlobalSecondaryIndex({
    indexName: "GSI1",
    partitionKey: { name: "GSI1PK", type: dynamodb.AttributeType.STRING },
    sortKey: { name: "GSI1SK", type: dynamodb.AttributeType.STRING },
    projectionType: dynamodb.ProjectionType.ALL,
  });

  const mediaBucket = new s3.Bucket(scope, "JaauKyaMediaBucket", {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    removalPolicy: cdk.RemovalPolicy.RETAIN,
    cors: [
      {
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET, s3.HttpMethods.HEAD],
        allowedOrigins: [...new Set(allowedOrigins)],
        allowedHeaders: ["*"],
        maxAge: 3600,
      },
    ],
    lifecycleRules: [
      {
        id: "ExpireTmpUploads",
        prefix: "tmp/",
        expiration: cdk.Duration.days(7),
        enabled: true,
      },
    ],
  });

  const familyUpdatesTopic = new sns.Topic(scope, "FamilyUpdatesTopic", {
    topicName: "JaauKyaFamilyUpdates",
    displayName: "Jaau Kya? Family Updates",
  });

  const schedulerGroup = new scheduler.CfnScheduleGroup(scope, "RemindersScheduleGroup", {
    name: "jaaukya-reminders",
  });

  const tripDeletionDlq = new sqs.Queue(scope, "TripDeletionDlq", {
    encryption: sqs.QueueEncryption.SQS_MANAGED,
    enforceSSL: true,
    retentionPeriod: cdk.Duration.days(14),
  });

  const tripDeletionQueue = new sqs.Queue(scope, "TripDeletionQueue", {
    encryption: sqs.QueueEncryption.SQS_MANAGED,
    enforceSSL: true,
    visibilityTimeout: cdk.Duration.minutes(5),
    retentionPeriod: cdk.Duration.days(14),
    deadLetterQueue: { queue: tripDeletionDlq, maxReceiveCount: 5 },
  });

  return {
    table,
    mediaBucket,
    familyUpdatesTopic,
    schedulerGroup,
    tripDeletionQueue,
    tripDeletionDlq,
  };
}
