import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as eventsources from "aws-cdk-lib/aws-lambda-event-sources";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import type { AuthResources } from "./auth";
import type { StorageResources } from "./storage";

export interface LambdaResources {
  tripsFn: nodejs.NodejsFunction;
  tripDeletionFn: nodejs.NodejsFunction;
  familyFn: nodejs.NodejsFunction;
  assistantFn: nodejs.NodejsFunction;
  reminderDispatcherFn: nodejs.NodejsFunction;
  updatesFn: nodejs.NodejsFunction;
  profileFn: nodejs.NodejsFunction;
  spotsFn: nodejs.NodejsFunction;
  communityFn: nodejs.NodejsFunction;
  mediaFn: nodejs.NodejsFunction;
  searchEventsFn: nodejs.NodejsFunction;
  adminFn: nodejs.NodejsFunction;
}

export interface LambdaConfig {
  backendDir: string;
  bedrockModelId: string;
  aiSharedEnv: Record<string, string>;
  quotaEnvironment: Record<string, string>;
  searchApiKey: string;
  searchApiProvider: string;
  enableMobileOtp: boolean;
  enableReservedConcurrency: boolean;
  moderationFallbackMode: string;
  pushArn?: string;
}

export function createLambdaResources(
  stack: cdk.Stack,
  auth: AuthResources,
  storage: StorageResources,
  cfg: LambdaConfig
): LambdaResources {
  const { table, mediaBucket, familyUpdatesTopic, schedulerGroup, tripDeletionQueue } = storage;
  const { userPool, adminUserPool } = auth;
  const bedrockArn = `arn:${stack.partition}:bedrock:${stack.region}::foundation-model/${cfg.bedrockModelId}`;

  const grantBedrockInvoke = (fn: nodejs.NodejsFunction, sid?: string) => {
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        ...(sid ? { sid } : {}),
        actions: ["bedrock:InvokeModel"],
        resources: [bedrockArn],
      })
    );
  };

  const grantComprehendPii = (fn: nodejs.NodejsFunction, sid?: string) => {
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        ...(sid ? { sid } : {}),
        actions: ["comprehend:DetectPiiEntities"],
        resources: ["*"],
      })
    );
  };

  const commonLambdaProps = (fnId: string, entryFile: string, handlerName = "handler") => ({
    entry: path.join(cfg.backendDir, entryFile),
    handler: handlerName,
    runtime: lambda.Runtime.NODEJS_22_X,
    architecture: lambda.Architecture.ARM_64,
    memorySize: 256,
    timeout: cdk.Duration.seconds(15),
    ...(cfg.enableReservedConcurrency ? { reservedConcurrentExecutions: 10 } : {}),
    tracing: lambda.Tracing.ACTIVE,
    logGroup: new logs.LogGroup(stack, `${fnId}Logs`, {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    }),
    bundling: { minify: true, sourceMap: true, target: "node22" },
  });

  const tripsFn = new nodejs.NodejsFunction(stack, "TripsFn", {
    ...commonLambdaProps("TripsFn", "trips.ts"),
    timeout: cdk.Duration.seconds(25),
    environment: {
      TABLE_NAME: table.tableName,
      MEDIA_BUCKET: mediaBucket.bucketName,
      TRIP_DELETION_QUEUE_URL: tripDeletionQueue.queueUrl,
      MODERATION_FALLBACK_MODE: cfg.moderationFallbackMode,
      ...cfg.quotaEnvironment,
      ...cfg.aiSharedEnv,
    },
  });
  grantBedrockInvoke(tripsFn);
  grantComprehendPii(tripsFn);
  table.grantReadWriteData(tripsFn);
  mediaBucket.grantRead(tripsFn);
  tripDeletionQueue.grantSendMessages(tripsFn);

  const tripDeletionFn = new nodejs.NodejsFunction(stack, "TripDeletionFn", {
    ...commonLambdaProps("TripDeletionFn", "trip-deletion.ts"),
    timeout: cdk.Duration.seconds(60),
    ...(cfg.enableReservedConcurrency ? { reservedConcurrentExecutions: 2 } : {}),
    environment: { TABLE_NAME: table.tableName },
  });
  table.grantReadWriteData(tripDeletionFn);
  tripDeletionFn.addEventSource(
    new eventsources.SqsEventSource(tripDeletionQueue, {
      batchSize: 1,
      reportBatchItemFailures: true,
    })
  );

  const familyFn = new nodejs.NodejsFunction(stack, "FamilyFn", {
    ...commonLambdaProps("FamilyFn", "family.ts"),
    environment: {
      TABLE_NAME: table.tableName,
      SNS_TOPIC_ARN: familyUpdatesTopic.topicArn,
    },
  });
  table.grantReadWriteData(familyFn);
  familyUpdatesTopic.grantPublish(familyFn);

  const assistantFn = new nodejs.NodejsFunction(stack, "AssistantFn", {
    ...commonLambdaProps("AssistantFn", "assistant.ts"),
    timeout: cdk.Duration.seconds(25),
    environment: {
      TABLE_NAME: table.tableName,
      SEARCH_API_KEY: cfg.searchApiKey,
      SEARCH_API_PROVIDER: cfg.searchApiProvider,
      ...cfg.quotaEnvironment,
      ...cfg.aiSharedEnv,
    },
  });
  table.grantReadWriteData(assistantFn);
  grantBedrockInvoke(assistantFn, "BedrockConverseGroundedQA");
  assistantFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "TranscribeStreamingPresignedWebSocket",
      actions: ["transcribe:StartStreamTranscriptionWebSocket"],
      resources: ["*"],
    })
  );

  const reminderDispatcherFn = new nodejs.NodejsFunction(stack, "ReminderDispatcherFn", {
    ...commonLambdaProps("ReminderDispatcherFn", "updates.ts", "reminderDispatcher"),
    environment: {
      TABLE_NAME: table.tableName,
      SNS_TOPIC_ARN: familyUpdatesTopic.topicArn,
    },
  });
  table.grantReadData(reminderDispatcherFn);
  familyUpdatesTopic.grantPublish(reminderDispatcherFn);

  const schedulerInvokeRole = new iam.Role(stack, "SchedulerInvokeRole", {
    assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
  });
  reminderDispatcherFn.grantInvoke(schedulerInvokeRole);

  const updatesFn = new nodejs.NodejsFunction(stack, "UpdatesFn", {
    ...commonLambdaProps("UpdatesFn", "updates.ts"),
    environment: {
      TABLE_NAME: table.tableName,
      SNS_TOPIC_ARN: familyUpdatesTopic.topicArn,
      SCHEDULER_GROUP_NAME: schedulerGroup.name!,
      REMINDER_LAMBDA_ARN: reminderDispatcherFn.functionArn,
      SCHEDULER_ROLE_ARN: schedulerInvokeRole.roleArn,
    },
  });
  table.grantReadWriteData(updatesFn);
  familyUpdatesTopic.grantPublish(updatesFn);
  updatesFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "ManageOneShotCheckInReminders",
      actions: ["scheduler:CreateSchedule", "scheduler:DeleteSchedule"],
      resources: [
        `arn:${stack.partition}:scheduler:${stack.region}:${stack.account}:schedule/${schedulerGroup.name}/*`,
      ],
    })
  );
  updatesFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "PassSchedulerInvokeRole",
      actions: ["iam:PassRole"],
      resources: [schedulerInvokeRole.roleArn],
    })
  );

  const profileFn = new nodejs.NodejsFunction(stack, "ProfileFn", {
    ...commonLambdaProps("ProfileFn", "profile.ts"),
    environment: {
      TABLE_NAME: table.tableName,
      USER_POOL_ID: userPool.userPoolId,
      MEDIA_BUCKET: mediaBucket.bucketName,
      ENABLE_MOBILE_OTP: cfg.enableMobileOtp ? "true" : "false",
    },
  });
  table.grantReadWriteData(profileFn);
  mediaBucket.grantRead(profileFn);
  if (cfg.pushArn) {
    if (!/^arn:aws:sns:[a-z0-9-]+:\d{12}:app\/GCM\/[a-zA-Z0-9_-]+$/.test(cfg.pushArn)) {
      throw new Error("Invalid SNS Android application ARN");
    }
    const endpoints = cfg.pushArn.replace(":app/", ":endpoint/") + "/*";
    profileFn.addEnvironment("PUSH_APPLICATION_ARN", cfg.pushArn);
    profileFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["sns:CreatePlatformEndpoint", "sns:SetEndpointAttributes"],
        resources: [cfg.pushArn, endpoints],
      })
    );
    const pushFn = new nodejs.NodejsFunction(stack, "PushFn", {
      ...commonLambdaProps("PushFn", "push.ts"),
      environment: { TABLE_NAME: table.tableName },
      timeout: cdk.Duration.seconds(30),
    });
    table.grantReadData(pushFn);
    pushFn.addToRolePolicy(
      new iam.PolicyStatement({ actions: ["sns:Publish"], resources: [endpoints] })
    );
    pushFn.addEventSource(
      new eventsources.DynamoEventSource(table, {
        startingPosition: lambda.StartingPosition.LATEST,
        batchSize: 10,
        retryAttempts: 2,
        bisectBatchOnError: true,
        filters: [
          lambda.FilterCriteria.filter({
            dynamodb: { NewImage: { SK: { S: [{ prefix: "NOTICE#" }, { prefix: "REQUEST#" }] } } },
          }),
        ],
      })
    );
  }
  profileFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "SyncUserProfileRoleGroup",
      actions: ["cognito-idp:AdminAddUserToGroup", "cognito-idp:AdminRemoveUserFromGroup"],
      resources: [userPool.userPoolArn],
    })
  );

  const spotsFn = new nodejs.NodejsFunction(stack, "SpotsFn", {
    ...commonLambdaProps("SpotsFn", "spots.ts"),
    timeout: cdk.Duration.seconds(25),
    environment: {
      TABLE_NAME: table.tableName,
      MEDIA_BUCKET: mediaBucket.bucketName,
      MEDIA_BUCKET_NAME: mediaBucket.bucketName,
      MODERATION_FALLBACK_MODE: cfg.moderationFallbackMode,
      ...cfg.quotaEnvironment,
      ...cfg.aiSharedEnv,
    },
  });
  table.grantReadWriteData(spotsFn);
  mediaBucket.grantRead(spotsFn);
  grantBedrockInvoke(spotsFn, "BedrockSpotModeration");
  grantComprehendPii(spotsFn, "ComprehendPiiModeration");
  spotsFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "AmazonLocationPlacesV2Search",
      actions: ["geo-places:SearchText"],
      resources: ["*"],
    })
  );

  const communityFn = new nodejs.NodejsFunction(stack, "CommunityFn", {
    ...commonLambdaProps("CommunityFn", "community.ts"),
    timeout: cdk.Duration.seconds(25),
    environment: {
      TABLE_NAME: table.tableName,
      MEDIA_BUCKET: mediaBucket.bucketName,
      MEDIA_BUCKET_NAME: mediaBucket.bucketName,
      MODERATION_FALLBACK_MODE: cfg.moderationFallbackMode,
      ...cfg.quotaEnvironment,
      ...cfg.aiSharedEnv,
    },
  });
  table.grantReadWriteData(communityFn);
  mediaBucket.grantRead(communityFn);
  mediaBucket.grantDelete(communityFn);
  grantBedrockInvoke(communityFn, "BedrockCommunityModeration");
  grantComprehendPii(communityFn, "ComprehendCommunityPiiModeration");

  const mediaFn = new nodejs.NodejsFunction(stack, "MediaFn", {
    ...commonLambdaProps("MediaFn", "media.ts"),
    environment: {
      TABLE_NAME: table.tableName,
      MEDIA_BUCKET: mediaBucket.bucketName,
      MEDIA_BUCKET_NAME: mediaBucket.bucketName,
    },
  });
  table.grantReadWriteData(mediaFn);
  mediaBucket.grantPut(mediaFn);
  mediaBucket.grantRead(mediaFn);

  const searchEventsFn = new nodejs.NodejsFunction(stack, "SearchEventsFn", {
    ...commonLambdaProps("SearchEventsFn", "search.ts"),
    timeout: cdk.Duration.seconds(25),
    environment: {
      TABLE_NAME: table.tableName,
      MEDIA_BUCKET: mediaBucket.bucketName,
      MEDIA_BUCKET_NAME: mediaBucket.bucketName,
      SEARCH_API_KEY: cfg.searchApiKey,
      SEARCH_API_PROVIDER: cfg.searchApiProvider,
      ...cfg.quotaEnvironment,
      ...cfg.aiSharedEnv,
    },
  });
  table.grantReadWriteData(searchEventsFn);
  mediaBucket.grantRead(searchEventsFn);
  grantBedrockInvoke(searchEventsFn, "BedrockPlacesEventsSynthesis");
  searchEventsFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "NearbyLandmarks",
      actions: ["geo-places:SearchNearby"],
      resources: ["*"],
    })
  );
  searchEventsFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "SearchEventsGeoPlacesV2",
      actions: ["geo-places:SearchText"],
      resources: ["*"],
    })
  );
  searchEventsFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "SearchEventsGeoRoutesV2",
      actions: ["geo-routes:CalculateRoutes"],
      resources: ["*"],
    })
  );

  const adminFn = new nodejs.NodejsFunction(stack, "AdminFn", {
    ...commonLambdaProps("AdminFn", "admin.ts"),
    timeout: cdk.Duration.seconds(20),
    environment: {
      TABLE_NAME: table.tableName,
      USER_POOL_ID: userPool.userPoolId,
      ADMIN_USER_POOL_ID: adminUserPool.userPoolId,
      ...cfg.quotaEnvironment,
      ...cfg.aiSharedEnv,
    },
  });
  table.grantReadWriteData(adminFn);
  adminFn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: "AdminCognitoUserAndRoleManagement",
      actions: [
        "cognito-idp:AdminAddUserToGroup",
        "cognito-idp:AdminRemoveUserFromGroup",
        "cognito-idp:AdminDisableUser",
        "cognito-idp:AdminEnableUser",
      ],
      resources: [userPool.userPoolArn],
    })
  );
  grantBedrockInvoke(adminFn, "AdminCuratedSpotModeration");

  return {
    tripsFn,
    tripDeletionFn,
    familyFn,
    assistantFn,
    reminderDispatcherFn,
    updatesFn,
    profileFn,
    spotsFn,
    communityFn,
    mediaFn,
    searchEventsFn,
    adminFn,
  };
}
