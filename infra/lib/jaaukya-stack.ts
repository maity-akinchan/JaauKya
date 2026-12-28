import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as eventsources from "aws-cdk-lib/aws-lambda-event-sources";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as sns from "aws-cdk-lib/aws-sns";
import * as sqs from "aws-cdk-lib/aws-sqs";
import { Construct } from "constructs";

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
    const geminiApiKey = props.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "";
    const geminiModelId = props.geminiModelId ?? process.env.GEMINI_MODEL_ID ?? "gemini-2.5-flash";
    const aiPrimaryProvider = props.aiPrimaryProvider ?? process.env.AI_PRIMARY_PROVIDER ?? "bedrock";
    const allowedOrigins = props.allowedOrigins ?? ["http://localhost:3000"];
    const searchApiKey = props.searchApiKey ?? process.env.SEARCH_API_KEY ?? "";
    const searchApiProvider = props.searchApiProvider ?? process.env.SEARCH_API_PROVIDER ?? "tavily";
    const enableMobileOtp = process.env.ENABLE_MOBILE_OTP === "true";
    const backendDir = path.resolve(__dirname, "../../backend/src/handlers");
    const quotaEnvironment = {
      QUOTA_ASSISTANT_PER_MINUTE: String(props.quotaLimits?.assistant ?? 5),
      QUOTA_SEARCH_PER_MINUTE: String(props.quotaLimits?.search ?? 10),
      QUOTA_MODERATION_PER_MINUTE: String(props.quotaLimits?.moderation ?? 12),
      QUOTA_TRIP_ASSISTANT_PER_MINUTE: String(props.quotaLimits?.tripAssistant ?? 5),
    };
    const aiSharedEnv = {
      BEDROCK_MODEL_ID: bedrockModelId,
      GEMINI_API_KEY: geminiApiKey,
      GEMINI_MODEL_ID: geminiModelId,
      GEMINI_LIVE_MODEL_ID: process.env.GEMINI_LIVE_MODEL_ID ?? "gemini-2.5-flash-native-audio-preview-12-2025",
      AI_PRIMARY_PROVIDER: aiPrimaryProvider,
      AI_ENABLED: "true",
    };

    // 1. Amazon Cognito User Pool with explicit admin, traveler & parent RBAC groups
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "jaaukya-users",
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true, phone: enableMobileOtp },
      standardAttributes: {
        phoneNumber: { required: false, mutable: true },
        email: { required: true, mutable: true },
        fullname: { required: true, mutable: true },
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      userVerification: {
        emailSubject: "Your Jaau Kya? verification code",
        emailStyle: cognito.VerificationEmailStyle.CODE,
        emailBody: [
          '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;background:#FAF7F2;padding:28px 16px;color:#141923;">',
          '<div style="max-width:520px;margin:0 auto;background:#FFFFFF;border-radius:24px;padding:28px;border:1px solid #EFE7DC;">',
          '<p style="margin:0 0 6px;font-size:12px;font-weight:800;letter-spacing:1px;color:#EE7A44;text-transform:uppercase;">Jaau Kya?</p>',
          '<h1 style="margin:0 0 10px;font-size:22px;color:#141923;">Verify your Jaau Kya? account</h1>',
          '<p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#4B5563;">Plan trips with friends, compare stays and routes together, and share calm, transparent plans with family across India.</p>',
          '<div style="background:#EAF4F4;border-radius:16px;padding:18px;text-align:center;margin:0 0 18px;">',
          '<p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#4B5563;">Your Jaau Kya? verification code</p>',
          '<p style="margin:0;font-size:32px;font-weight:800;letter-spacing:6px;color:#141923;">{####}</p>',
          '</div>',
          '<p style="margin:0;font-size:12px;color:#6B7280;">Enter this code in the Jaau Kya? app to finish creating your account. If you did not request this email, you can safely ignore it.</p>',
          '</div></div>',
        ].join(""),
      },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Privileged authentication is isolated from consumer accounts. Admin
    // routes receive tokens only from this required-TOTP-MFA issuer.
    const adminUserPool = new cognito.UserPool(this, "AdminUserPool", {
      userPoolName: "jaaukya-admins",
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      mfa: cognito.Mfa.REQUIRED,
      mfaSecondFactor: { sms: false, otp: true },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    new cognito.CfnUserPoolGroup(this, "PrivilegedAdminGroup", {
      userPoolId: adminUserPool.userPoolId,
      groupName: "admin",
      description: "Privileged administrators; enrollment and MFA are operator managed",
      precedence: 0,
    });
    const adminClient = adminUserPool.addClient("AdminAppClient", {
      userPoolClientName: "jaaukya-admin-web",
      generateSecret: false,
      authFlows: { userPassword: true, userSrp: true },
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(1),
    });

    new cognito.CfnUserPoolGroup(this, "AdminGroup", {
      userPoolId: userPool.userPoolId,
      groupName: "admin",
      description: "Platform administrators managing moderation, roles, curated spots, and audits",
      precedence: 0,
    });

    new cognito.CfnUserPoolGroup(this, "TravelerGroup", {
      userPoolId: userPool.userPoolId,
      groupName: "traveler",
      description: "Travelers creating plans, discovering regions, and sharing spots",
      precedence: 1,
    });

    new cognito.CfnUserPoolGroup(this, "ParentGroup", {
      userPoolId: userPool.userPoolId,
      groupName: "parent",
      description: "Parents reviewing shared family proposals and participating in community",
      precedence: 2,
    });

    const androidClient = userPool.addClient("AndroidAppClient", {
      userPoolClientName: "jaaukya-android",
      generateSecret: false,
      authFlows: {
        userPassword: true,
        userSrp: true,
      },
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
    });

    const webClient = userPool.addClient("ParentWebClient", {
      userPoolClientName: "jaaukya-parent-web",
      generateSecret: false,
      authFlows: {
        userPassword: true,
        userSrp: true,
      },
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(7),
    });

    // 2. Single-Table DynamoDB with PITR and GSI1 for user/parent inbox, email & item lookups
    const pushArn = process.env.JAAUKYA_PUSH_APPLICATION_ARN?.trim();
    const table = new dynamodb.Table(this, "JaauKyaTable", {
      ...(pushArn ? {stream:dynamodb.StreamViewType.NEW_IMAGE} : {}),
      tableName: "JaauKyaTable",
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true,
      },
      timeToLiveAttribute: "expiresAt",
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    table.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 3. Private S3 media bucket for community photos and social chat attachments.
    const corsOrigins = [...new Set(allowedOrigins)];
    const mediaBucket = new s3.Bucket(this, "JaauKyaMediaBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      cors: [
        {
          allowedMethods: [
            s3.HttpMethods.PUT,
            s3.HttpMethods.GET,
            s3.HttpMethods.HEAD,
          ],
          allowedOrigins: corsOrigins,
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

    // 4. Amazon SNS Topic for family notifications
    const familyUpdatesTopic = new sns.Topic(this, "FamilyUpdatesTopic", {
      topicName: "JaauKyaFamilyUpdates",
      displayName: "Jaau Kya? Family Updates",
    });

    // 5. EventBridge Scheduler Group for optional check-in reminders
    const schedulerGroup = new scheduler.CfnScheduleGroup(this, "RemindersScheduleGroup", {
      name: "jaaukya-reminders",
    });
    const tripDeletionDlq = new sqs.Queue(this, "TripDeletionDlq", {
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
      retentionPeriod: cdk.Duration.days(14),
    });
    const tripDeletionQueue = new sqs.Queue(this, "TripDeletionQueue", {
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
      visibilityTimeout: cdk.Duration.minutes(5),
      retentionPeriod: cdk.Duration.days(14),
      deadLetterQueue: { queue: tripDeletionDlq, maxReceiveCount: 5 },
    });

    const enableReservedConcurrency = process.env.ENABLE_RESERVED_CONCURRENCY === "true";
    const commonLambdaProps = (fnId: string, entryFile: string, handlerName = "handler") => ({
      entry: path.join(backendDir, entryFile),
      handler: handlerName,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(15),
      ...(enableReservedConcurrency ? { reservedConcurrentExecutions: 10 } : {}),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: new logs.LogGroup(this, `${fnId}Logs`, {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
      bundling: {
        minify: true,
        sourceMap: true,
        target: "node22",
      },
    });

    const bedrockFoundationModelArn = `arn:${this.partition}:bedrock:${this.region}::foundation-model/${bedrockModelId}`;

    // 6. v1 Lambda Functions with Least-Privilege IAM
    const tripsFn = new nodejs.NodejsFunction(this, "TripsFn", {
      ...commonLambdaProps("TripsFn", "trips.ts"),
      timeout: cdk.Duration.seconds(25),
      environment: {
        TABLE_NAME: table.tableName,
        MEDIA_BUCKET: mediaBucket.bucketName,
        TRIP_DELETION_QUEUE_URL: tripDeletionQueue.queueUrl,
        MODERATION_FALLBACK_MODE: process.env.MODERATION_FALLBACK_MODE ?? "allow_deterministic",
        ...quotaEnvironment,
        ...aiSharedEnv,
      },
    });
    tripsFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["bedrock:InvokeModel"], resources: [bedrockFoundationModelArn],
    }));
    tripsFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["comprehend:DetectPiiEntities"], resources: ["*"],
    }));
    table.grantReadWriteData(tripsFn);
    mediaBucket.grantRead(tripsFn);
    tripDeletionQueue.grantSendMessages(tripsFn);

    const tripDeletionFn = new nodejs.NodejsFunction(this, "TripDeletionFn", {
      ...commonLambdaProps("TripDeletionFn", "trip-deletion.ts"),
      timeout: cdk.Duration.seconds(60),
      ...(enableReservedConcurrency ? { reservedConcurrentExecutions: 2 } : {}),
      environment: { TABLE_NAME: table.tableName },
    });
    table.grantReadWriteData(tripDeletionFn);
    tripDeletionFn.addEventSource(new eventsources.SqsEventSource(tripDeletionQueue, {
      batchSize: 1,
      reportBatchItemFailures: true,
    }));

    const familyFn = new nodejs.NodejsFunction(this, "FamilyFn", {
      ...commonLambdaProps("FamilyFn", "family.ts"),
      environment: {
        TABLE_NAME: table.tableName,
        SNS_TOPIC_ARN: familyUpdatesTopic.topicArn,
      },
    });
    table.grantReadWriteData(familyFn);
    familyUpdatesTopic.grantPublish(familyFn);

    const assistantFn = new nodejs.NodejsFunction(this, "AssistantFn", {
      ...commonLambdaProps("AssistantFn", "assistant.ts"),
      timeout: cdk.Duration.seconds(25),
      environment: {
        TABLE_NAME: table.tableName,
        SEARCH_API_KEY: searchApiKey,
        SEARCH_API_PROVIDER: searchApiProvider,
        ...quotaEnvironment,
        ...aiSharedEnv,
      },
    });
    table.grantReadWriteData(assistantFn);
    assistantFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BedrockConverseGroundedQA",
        actions: ["bedrock:InvokeModel"],
        resources: [bedrockFoundationModelArn],
      })
    );
    assistantFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "TranscribeStreamingPresignedWebSocket",
        actions: ["transcribe:StartStreamTranscriptionWebSocket"],
        resources: ["*"],
      })
    );

    const reminderDispatcherFn = new nodejs.NodejsFunction(this, "ReminderDispatcherFn", {
      ...commonLambdaProps("ReminderDispatcherFn", "updates.ts", "reminderDispatcher"),
      environment: {
        TABLE_NAME: table.tableName,
        SNS_TOPIC_ARN: familyUpdatesTopic.topicArn,
      },
    });
    table.grantReadData(reminderDispatcherFn);
    familyUpdatesTopic.grantPublish(reminderDispatcherFn);

    const schedulerInvokeRole = new iam.Role(this, "SchedulerInvokeRole", {
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
    });
    reminderDispatcherFn.grantInvoke(schedulerInvokeRole);

    const updatesFn = new nodejs.NodejsFunction(this, "UpdatesFn", {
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
          `arn:${this.partition}:scheduler:${this.region}:${this.account}:schedule/${schedulerGroup.name}/*`,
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

    // 7. v2 Lambda Functions (Profile/Circle, Regions/Spots, Community, Media, Search/Events)
    const profileFn = new nodejs.NodejsFunction(this, "ProfileFn", {
      ...commonLambdaProps("ProfileFn", "profile.ts"),
      environment: {
        TABLE_NAME: table.tableName,
        USER_POOL_ID: userPool.userPoolId,
        MEDIA_BUCKET: mediaBucket.bucketName,
        ENABLE_MOBILE_OTP: enableMobileOtp ? "true" : "false",
      },
    });
    table.grantReadWriteData(profileFn);
    mediaBucket.grantRead(profileFn);
    if(pushArn){
      if(!/^arn:aws:sns:[a-z0-9-]+:\d{12}:app\/GCM\/[a-zA-Z0-9_-]+$/.test(pushArn)) throw new Error("Invalid SNS Android application ARN");
      const endpoints=pushArn.replace(":app/",":endpoint/")+"/*";
      profileFn.addEnvironment("PUSH_APPLICATION_ARN",pushArn);
      profileFn.addToRolePolicy(new iam.PolicyStatement({actions:["sns:CreatePlatformEndpoint","sns:SetEndpointAttributes"],resources:[pushArn,endpoints]}));
      const pushFn=new nodejs.NodejsFunction(this,"PushFn",{
        ...commonLambdaProps("PushFn","push.ts"),environment:{TABLE_NAME:table.tableName},timeout:cdk.Duration.seconds(30)
      });
      table.grantReadData(pushFn);
      pushFn.addToRolePolicy(new iam.PolicyStatement({actions:["sns:Publish"],resources:[endpoints]}));
      pushFn.addEventSource(new eventsources.DynamoEventSource(table,{
        startingPosition:lambda.StartingPosition.LATEST,batchSize:10,retryAttempts:2,bisectBatchOnError:true,
        filters:[lambda.FilterCriteria.filter({dynamodb:{NewImage:{SK:{S:[{prefix:"NOTICE#"},{prefix:"REQUEST#"}]}}}})]
      }));
    }
    profileFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "SyncUserProfileRoleGroup",
        actions: [
          "cognito-idp:AdminAddUserToGroup",
          "cognito-idp:AdminRemoveUserFromGroup",
        ],
        resources: [userPool.userPoolArn],
      })
    );

    const spotsFn = new nodejs.NodejsFunction(this, "SpotsFn", {
      ...commonLambdaProps("SpotsFn", "spots.ts"),
      timeout: cdk.Duration.seconds(25),
      environment: {
        TABLE_NAME: table.tableName,
        MEDIA_BUCKET: mediaBucket.bucketName,
        MEDIA_BUCKET_NAME: mediaBucket.bucketName,
        MODERATION_FALLBACK_MODE: process.env.MODERATION_FALLBACK_MODE ?? "allow_deterministic",
        ...quotaEnvironment,
        ...aiSharedEnv,
      },
    });
    table.grantReadWriteData(spotsFn);
    mediaBucket.grantRead(spotsFn);
    spotsFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BedrockSpotModeration",
        actions: ["bedrock:InvokeModel"],
        resources: [bedrockFoundationModelArn],
      })
    );
    spotsFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "ComprehendPiiModeration",
        actions: ["comprehend:DetectPiiEntities"],
        resources: ["*"],
      })
    );
    spotsFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "AmazonLocationPlacesV2Search",
        actions: ["geo-places:SearchText"],
        resources: ["*"],
      })
    );

    const communityFn = new nodejs.NodejsFunction(this, "CommunityFn", {
      ...commonLambdaProps("CommunityFn", "community.ts"),
      timeout: cdk.Duration.seconds(25),
      environment: {
        TABLE_NAME: table.tableName,
        MEDIA_BUCKET: mediaBucket.bucketName,
        MEDIA_BUCKET_NAME: mediaBucket.bucketName,
        MODERATION_FALLBACK_MODE: process.env.MODERATION_FALLBACK_MODE ?? "allow_deterministic",
        ...quotaEnvironment,
        ...aiSharedEnv,
      },
    });
    table.grantReadWriteData(communityFn);
    mediaBucket.grantRead(communityFn);
    mediaBucket.grantDelete(communityFn);
    communityFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BedrockCommunityModeration",
        actions: ["bedrock:InvokeModel"],
        resources: [bedrockFoundationModelArn],
      })
    );
    communityFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "ComprehendCommunityPiiModeration",
        actions: ["comprehend:DetectPiiEntities"],
        resources: ["*"],
      })
    );

    const mediaFn = new nodejs.NodejsFunction(this, "MediaFn", {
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

    const searchEventsFn = new nodejs.NodejsFunction(this, "SearchEventsFn", {
      ...commonLambdaProps("SearchEventsFn", "search.ts"),
      timeout: cdk.Duration.seconds(25),
      environment: {
        TABLE_NAME: table.tableName,
        MEDIA_BUCKET: mediaBucket.bucketName,
        MEDIA_BUCKET_NAME: mediaBucket.bucketName,
        SEARCH_API_KEY: searchApiKey,
        SEARCH_API_PROVIDER: searchApiProvider,
        ...quotaEnvironment,
        ...aiSharedEnv,
      },
    });
    table.grantReadWriteData(searchEventsFn);
    mediaBucket.grantRead(searchEventsFn);
    searchEventsFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BedrockPlacesEventsSynthesis",
        actions: ["bedrock:InvokeModel"],
        resources: [bedrockFoundationModelArn],
      })
    );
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

    const adminFn = new nodejs.NodejsFunction(this, "AdminFn", {
      ...commonLambdaProps("AdminFn", "admin.ts"),
      timeout: cdk.Duration.seconds(20),
      environment: {
        TABLE_NAME: table.tableName,
        USER_POOL_ID: userPool.userPoolId,
        ADMIN_USER_POOL_ID: adminUserPool.userPoolId,
        ...quotaEnvironment,
        ...aiSharedEnv,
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
    adminFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "AdminCuratedSpotModeration",
        actions: ["bedrock:InvokeModel"],
        resources: [bedrockFoundationModelArn],
      })
    );

    // 8. API Gateway HTTP API with Cognito JWT Authorizer on every route
    const jwtAuthorizer = new authorizers.HttpUserPoolAuthorizer("CognitoJwtAuth", userPool, {
      userPoolClients: [androidClient, webClient],
    });
    const adminJwtAuthorizer = new authorizers.HttpUserPoolAuthorizer("AdminCognitoJwtAuth", adminUserPool, {
      userPoolClients: [adminClient],
    });

    const httpApi = new apigwv2.HttpApi(this, "JaauKyaHttpApi", {
      apiName: "jaaukya-api",
      corsPreflight: {
        allowOrigins: allowedOrigins,
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ["authorization", "content-type"],
        maxAge: cdk.Duration.hours(1),
      },
      defaultAuthorizer: jwtAuthorizer,
    });
    const defaultStage = httpApi.defaultStage?.node.defaultChild as apigwv2.CfnStage | undefined;
    if (defaultStage) {
      defaultStage.defaultRouteSettings = {
        throttlingBurstLimit: 40,
        throttlingRateLimit: 20,
      };
    }

    const tripsIntegration = new integrations.HttpLambdaIntegration("TripsInt", tripsFn);
    const familyIntegration = new integrations.HttpLambdaIntegration("FamilyInt", familyFn);
    const assistantIntegration = new integrations.HttpLambdaIntegration("AssistantInt", assistantFn);
    const updatesIntegration = new integrations.HttpLambdaIntegration("UpdatesInt", updatesFn);
    const profileIntegration = new integrations.HttpLambdaIntegration("ProfileInt", profileFn);
    const spotsIntegration = new integrations.HttpLambdaIntegration("SpotsInt", spotsFn);
    const communityIntegration = new integrations.HttpLambdaIntegration("CommunityInt", communityFn);
    const mediaIntegration = new integrations.HttpLambdaIntegration("MediaInt", mediaFn);
    const searchEventsIntegration = new integrations.HttpLambdaIntegration(
      "SearchEventsInt",
      searchEventsFn
    );
    const adminIntegration = new integrations.HttpLambdaIntegration("AdminInt", adminFn);

    // No destination names, dates or party-level filters are accepted for counts.
    httpApi.addRoutes({
      path: "/v1/planner-counts",
      methods: [apigwv2.HttpMethod.GET],
      integration: tripsIntegration,
    });

    for (const path of ["/v1/social", "/v1/social/{roomId}"]) {
      httpApi.addRoutes({ path, methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST], integration: tripsIntegration });
    }
    // Trip & Dependency Engine routes (v1)
    httpApi.addRoutes({
      path: "/v1/trips",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/messages",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/messages/{messageId}/vote",
      methods: [apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/messages/{messageId}/react",
      methods: [apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/messages/{messageId}/view",
      methods: [apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/members",
      methods: [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/options/compare",
      methods: [apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/tasks/{taskId}/answers",
      methods: [apigwv2.HttpMethod.POST],
      integration: tripsIntegration,
    });

    // Family Proposal & Parent Feedback routes (v1)
    httpApi.addRoutes({
      path: "/v1/family/trips",
      methods: [apigwv2.HttpMethod.GET],
      integration: familyIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/versions",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: familyIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/versions/{versionNumber}",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.DELETE],
      integration: familyIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/versions/{versionNumber}/feedback",
      methods: [apigwv2.HttpMethod.POST],
      integration: familyIntegration,
    });

    httpApi.addRoutes({ path: "/v1/voice/live", methods: [apigwv2.HttpMethod.POST], integration: assistantIntegration });

    // Multilingual Voice (Transcribe Streaming) & Bedrock Q&A routes (v1)
    httpApi.addRoutes({
      path: "/v1/voice/presign",
      methods: [apigwv2.HttpMethod.POST],
      integration: assistantIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/ask",
      methods: [apigwv2.HttpMethod.POST],
      integration: assistantIntegration,
    });

    // Manual Quick Updates & EventBridge Reminders (v1)
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/updates",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: updatesIntegration,
    });

    for (const path of ["/v1/profile/push", "/v1/circle/activity", "/v1/circle/invites", "/v1/circle/invites/redeem", "/v1/circle/contacts/match", "/v1/profile/mobile"]) {
      httpApi.addRoutes({ path, methods: [apigwv2.HttpMethod.POST], integration: profileIntegration });
    }

    // Profile & Family/Friends Circle routes (v2)
    httpApi.addRoutes({
      path: "/v1/profile",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT],
      integration: profileIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/circle",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: profileIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/circle/{connectionId}",
      methods: [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE],
      integration: profileIntegration,
    });

    // Regions, Categorized Spots, Ratings & Highlights routes (v2)
    httpApi.addRoutes({
      path: "/v1/regions",
      methods: [apigwv2.HttpMethod.GET],
      integration: spotsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/regions/{regionCode}/spots",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: spotsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/spots/{spotId}/rate",
      methods: [apigwv2.HttpMethod.POST],
      integration: spotsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/spots/{spotId}/highlight",
      methods: [apigwv2.HttpMethod.POST],
      integration: spotsIntegration,
    });

    httpApi.addRoutes({
      path: "/v1/feed",
      methods: [apigwv2.HttpMethod.GET],
      integration: communityIntegration,
    });

    // Regional Community Threads & Comments routes (v2)
    httpApi.addRoutes({
      path: "/v1/regions/{regionCode}/threads",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: communityIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/threads/{threadId}",
      methods: [apigwv2.HttpMethod.PATCH, apigwv2.HttpMethod.DELETE],
      integration: communityIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/threads/{threadId}/comments",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: communityIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/threads/{threadId}/helpful",
      methods: [apigwv2.HttpMethod.POST],
      integration: communityIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/reports",
      methods: [apigwv2.HttpMethod.POST],
      integration: communityIntegration,
    });

    // Cloud Photo Upload & Re-sign Media routes (v2)
    httpApi.addRoutes({
      path: "/v1/media/presign",
      methods: [apigwv2.HttpMethod.POST],
      integration: mediaIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/media/{mediaId}",
      methods: [apigwv2.HttpMethod.GET],
      integration: mediaIntegration,
    });

    // AI Place Search & Upcoming Events routes (v2)
    httpApi.addRoutes({
      path: "/v1/search/places",
      methods: [apigwv2.HttpMethod.POST],
      integration: searchEventsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/places/enrich",
      methods: [apigwv2.HttpMethod.POST],
      integration: searchEventsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/location/search",
      methods: [apigwv2.HttpMethod.GET],
      integration: searchEventsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/location/nearby",
      methods: [apigwv2.HttpMethod.POST],
      integration: searchEventsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/location/route",
      methods: [apigwv2.HttpMethod.POST],
      integration: searchEventsIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/events",
      methods: [apigwv2.HttpMethod.GET],
      integration: searchEventsIntegration,
    });

    // Admin Control Portal routes (strictly guarded by Cognito admin group + AdminFn)
    httpApi.addRoutes({
      path: "/v1/admin/overview",
      methods: [apigwv2.HttpMethod.GET],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/users",
      methods: [apigwv2.HttpMethod.GET],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/users/{userSub}",
      methods: [apigwv2.HttpMethod.PUT],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/moderation",
      methods: [apigwv2.HttpMethod.GET],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/moderation/reports/{reportId}/resolve",
      methods: [apigwv2.HttpMethod.POST],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/content/{targetType}/{targetId}/moderate",
      methods: [apigwv2.HttpMethod.POST],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/spots",
      methods: [apigwv2.HttpMethod.POST],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/spots/{spotId}",
      methods: [apigwv2.HttpMethod.PUT],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/regions/{regionCode}/poster",
      methods: [apigwv2.HttpMethod.PUT],
      integration: adminIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/admin/audit",
      methods: [apigwv2.HttpMethod.GET],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });
    httpApi.addRoutes({
      path: "/v1/admin/trip-deletions",
      methods: [apigwv2.HttpMethod.GET],
      integration: adminIntegration,
      authorizer: adminJwtAuthorizer,
    });

    // 9. CloudWatch Observability Alarms
    new cloudwatch.Alarm(this, "TripsLambdaErrorAlarm", {
      metric: tripsFn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: "Alerts when Trips Lambda experiences >= 3 errors in 5 minutes.",
    });

    new cloudwatch.Alarm(this, "AssistantLambdaErrorAlarm", {
      metric: assistantFn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: "Alerts when Assistant (Bedrock/Transcribe) Lambda fails repeatedly.",
    });

    new cloudwatch.Alarm(this, "SpotsLambdaErrorAlarm", {
      metric: spotsFn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: "Alerts when Spots (GeoPlaces/Bedrock/DynamoDB) Lambda fails repeatedly.",
    });

    new cloudwatch.Alarm(this, "CommunityLambdaErrorAlarm", {
      metric: communityFn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: "Alerts when Community (Moderation/DynamoDB) Lambda fails repeatedly.",
    });

    new cloudwatch.Alarm(this, "SearchEventsLambdaErrorAlarm", {
      metric: searchEventsFn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: "Alerts when SearchEvents (GeoPlaces/WebSearch/Bedrock) Lambda fails repeatedly.",
    });

    new cloudwatch.Alarm(this, "AdminLambdaErrorAlarm", {
      metric: adminFn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: "Alerts when Admin Control Portal Lambda experiences repeated failures.",
    });
    new cloudwatch.Alarm(this, "AssistantRequestVolumeAlarm", {
      metric: assistantFn.metricInvocations({ period: cdk.Duration.minutes(5), statistic: "Sum" }),
      threshold: 100,
      evaluationPeriods: 1,
      alarmDescription: "Alerts on unusual Assistant request volume over five minutes.",
    });
    new cloudwatch.Alarm(this, "ModerationRequestVolumeAlarm", {
      metric: communityFn.metricInvocations({ period: cdk.Duration.minutes(5), statistic: "Sum" }),
      threshold: 200,
      evaluationPeriods: 1,
      alarmDescription: "Alerts on unusual community moderation request volume over five minutes.",
    });
    const pendingModerationFilters = [
      { id: "CommunityPendingModeration", fn: communityFn, event: "content_saved_pending_moderation" },
      { id: "SpotPendingModeration", fn: spotsFn, event: "content_saved_pending_moderation" },
      { id: "TripChatPendingModeration", fn: tripsFn, event: "chat_saved_pending_moderation" },
      { id: "AdminPendingModeration", fn: adminFn, event: "curated_spot_saved_pending_moderation" },
    ] as const;
    for (const { id, fn, event } of pendingModerationFilters) {
      const metric = new logs.MetricFilter(this, `${id}MetricFilter`, {
        logGroup: fn.logGroup,
        metricNamespace: "JaauKya/Moderation",
        metricName: id,
        filterPattern: logs.FilterPattern.stringValue("$.event", "=", event),
        metricValue: "1",
      });
      new cloudwatch.Alarm(this, `${id}Alarm`, {
        metric: metric.metric({ period: cdk.Duration.minutes(5), statistic: "Sum" }),
        threshold: 1,
        evaluationPeriods: 1,
        alarmDescription: `Alerts when ${id} records content awaiting moderation.`,
      });
    }
    new cloudwatch.Alarm(this, "BedrockInvocationVolumeAlarm", {
      metric: new cloudwatch.Metric({
        namespace: "AWS/Bedrock",
        metricName: "InvocationCount",
        dimensionsMap: { ModelId: bedrockModelId },
        statistic: "Sum",
        period: cdk.Duration.minutes(5),
        region: this.region,
      }),
      threshold: props.bedrockInvocationAlarmThreshold ?? 500,
      evaluationPeriods: 1,
      alarmDescription: "Alerts on elevated Bedrock model invocation volume; this is not a billing alarm.",
    });

    // 10. Stack Outputs
    this.apiUrlOutput = new cdk.CfnOutput(this, "ApiBaseUrl", {
      value: httpApi.apiEndpoint,
      description: "HTTPS endpoint for Android BuildConfig and Next.js Amplify env",
    });
    this.mediaBucketOutput = new cdk.CfnOutput(this, "MediaBucketName", {
      value: mediaBucket.bucketName,
      description: "Private S3 bucket for community photos, profile media, and social chat attachments",
    });
    new cdk.CfnOutput(this, "UserPoolId", { value: userPool.userPoolId });
    new cdk.CfnOutput(this, "AndroidClientId", { value: androidClient.userPoolClientId });
    new cdk.CfnOutput(this, "WebClientId", { value: webClient.userPoolClientId });
    new cdk.CfnOutput(this, "AdminUserPoolId", { value: adminUserPool.userPoolId });
    new cdk.CfnOutput(this, "AdminClientId", { value: adminClient.userPoolClientId });
    new cdk.CfnOutput(this, "TableName", { value: table.tableName });
    new cdk.CfnOutput(this, "SnsTopicArn", { value: familyUpdatesTopic.topicArn });
    new cdk.CfnOutput(this, "Region", { value: this.region });
  }
}
