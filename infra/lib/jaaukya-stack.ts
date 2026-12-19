import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as sns from "aws-cdk-lib/aws-sns";
import { Construct } from "constructs";

export interface JaauKyaStackProps extends cdk.StackProps {
  /** Allowed web origins for CORS (e.g., Amplify app URL + local dev). */
  allowedOrigins?: string[];
  /** Amazon Bedrock model ID for grounded parent Q&A. */
  bedrockModelId?: string;
}

export class JaauKyaStack extends cdk.Stack {
  public readonly apiUrlOutput: cdk.CfnOutput;

  constructor(scope: Construct, id: string, props: JaauKyaStackProps = {}) {
    super(scope, id, props);

    const bedrockModelId = props.bedrockModelId ?? "amazon.nova-lite-v1:0";
    const allowedOrigins = props.allowedOrigins ?? ["http://localhost:3000"];
    const backendDir = path.resolve(__dirname, "../../backend/src/handlers");

    // 1. Amazon Cognito User Pool with explicit traveler & parent RBAC groups
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "jaaukya-users",
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: {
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
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    new cognito.CfnUserPoolGroup(this, "TravelerGroup", {
      userPoolId: userPool.userPoolId,
      groupName: "traveler",
      description: "Young adults creating and collaborating on trip plans",
      precedence: 1,
    });

    new cognito.CfnUserPoolGroup(this, "ParentGroup", {
      userPoolId: userPool.userPoolId,
      groupName: "parent",
      description: "Parents reviewing shared family proposals and asking questions",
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

    // 2. Single-Table DynamoDB with PITR and GSI1 for user/parent inbox queries
    const table = new dynamodb.Table(this, "JaauKyaTable", {
      tableName: "JaauKyaTable",
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true,
      },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    table.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 3. Amazon SNS Topic for family notifications
    const familyUpdatesTopic = new sns.Topic(this, "FamilyUpdatesTopic", {
      topicName: "JaauKyaFamilyUpdates",
      displayName: "Jaau Kya? Family Updates",
    });

    // 4. EventBridge Scheduler Group for optional check-in reminders
    const schedulerGroup = new scheduler.CfnScheduleGroup(this, "RemindersScheduleGroup", {
      name: "jaaukya-reminders",
    });

    const commonLambdaProps = (fnId: string, entryFile: string, handlerName = "handler") => ({
      entry: path.join(backendDir, entryFile),
      handler: handlerName,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(15),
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

    // 5. Lambda Functions with Least-Privilege IAM
    const tripsFn = new nodejs.NodejsFunction(this, "TripsFn", {
      ...commonLambdaProps("TripsFn", "trips.ts"),
      environment: { TABLE_NAME: table.tableName },
    });
    table.grantReadWriteData(tripsFn);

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
        BEDROCK_MODEL_ID: bedrockModelId,
      },
    });
    table.grantReadData(assistantFn);
    assistantFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: "BedrockConverseGroundedQA",
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:${this.partition}:bedrock:${this.region}::foundation-model/${bedrockModelId}`,
        ],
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

    // 6. API Gateway HTTP API with Cognito JWT Authorizer on every route
    const jwtAuthorizer = new authorizers.HttpUserPoolAuthorizer("CognitoJwtAuth", userPool, {
      userPoolClients: [androidClient, webClient],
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

    const tripsIntegration = new integrations.HttpLambdaIntegration("TripsInt", tripsFn);
    const familyIntegration = new integrations.HttpLambdaIntegration("FamilyInt", familyFn);
    const assistantIntegration = new integrations.HttpLambdaIntegration("AssistantInt", assistantFn);
    const updatesIntegration = new integrations.HttpLambdaIntegration("UpdatesInt", updatesFn);

    // Trip & Dependency Engine routes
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
      path: "/v1/trips/{tripId}/members",
      methods: [apigwv2.HttpMethod.POST],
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

    // Family Proposal & Parent Feedback routes
    httpApi.addRoutes({
      path: "/v1/family/trips",
      methods: [apigwv2.HttpMethod.GET],
      integration: familyIntegration,
    });
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/versions",
      methods: [apigwv2.HttpMethod.POST],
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

    // Multilingual Voice (Transcribe Streaming) & Bedrock Q&A routes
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

    // Manual Quick Updates & EventBridge Reminders
    httpApi.addRoutes({
      path: "/v1/trips/{tripId}/updates",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration: updatesIntegration,
    });

    // 7. CloudWatch Observability Alarms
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

    // 8. Stack Outputs
    this.apiUrlOutput = new cdk.CfnOutput(this, "ApiBaseUrl", {
      value: httpApi.apiEndpoint,
      description: "HTTPS endpoint for Android BuildConfig and Next.js Amplify env",
    });
    new cdk.CfnOutput(this, "UserPoolId", { value: userPool.userPoolId });
    new cdk.CfnOutput(this, "AndroidClientId", { value: androidClient.userPoolClientId });
    new cdk.CfnOutput(this, "WebClientId", { value: webClient.userPoolClientId });
    new cdk.CfnOutput(this, "TableName", { value: table.tableName });
    new cdk.CfnOutput(this, "SnsTopicArn", { value: familyUpdatesTopic.topicArn });
    new cdk.CfnOutput(this, "Region", { value: this.region });
  }
}
