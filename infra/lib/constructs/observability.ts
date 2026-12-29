import * as cdk from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as logs from "aws-cdk-lib/aws-logs";
import type { LambdaResources } from "./lambdas";

export function createObservabilityAlarms(
  stack: cdk.Stack,
  fns: LambdaResources,
  bedrockModelId: string,
  bedrockInvocationAlarmThreshold = 500
): void {
  const errorAlarms = [
    {
      id: "TripsLambdaErrorAlarm",
      fn: fns.tripsFn,
      description: "Alerts when Trips Lambda experiences >= 3 errors in 5 minutes.",
    },
    {
      id: "AssistantLambdaErrorAlarm",
      fn: fns.assistantFn,
      description: "Alerts when Assistant (Bedrock/Transcribe) Lambda fails repeatedly.",
    },
    {
      id: "SpotsLambdaErrorAlarm",
      fn: fns.spotsFn,
      description: "Alerts when Spots (GeoPlaces/Bedrock/DynamoDB) Lambda fails repeatedly.",
    },
    {
      id: "CommunityLambdaErrorAlarm",
      fn: fns.communityFn,
      description: "Alerts when Community (Moderation/DynamoDB) Lambda fails repeatedly.",
    },
    {
      id: "SearchEventsLambdaErrorAlarm",
      fn: fns.searchEventsFn,
      description: "Alerts when SearchEvents (GeoPlaces/WebSearch/Bedrock) Lambda fails repeatedly.",
    },
    {
      id: "AdminLambdaErrorAlarm",
      fn: fns.adminFn,
      description: "Alerts when Admin Control Portal Lambda experiences repeated failures.",
    },
  ] as const;

  for (const { id, fn, description } of errorAlarms) {
    new cloudwatch.Alarm(stack, id, {
      metric: fn.metricErrors({ period: cdk.Duration.minutes(5) }),
      threshold: 3,
      evaluationPeriods: 1,
      alarmDescription: description,
    });
  }

  new cloudwatch.Alarm(stack, "AssistantRequestVolumeAlarm", {
    metric: fns.assistantFn.metricInvocations({ period: cdk.Duration.minutes(5), statistic: "Sum" }),
    threshold: 100,
    evaluationPeriods: 1,
    alarmDescription: "Alerts on unusual Assistant request volume over five minutes.",
  });

  new cloudwatch.Alarm(stack, "ModerationRequestVolumeAlarm", {
    metric: fns.communityFn.metricInvocations({ period: cdk.Duration.minutes(5), statistic: "Sum" }),
    threshold: 200,
    evaluationPeriods: 1,
    alarmDescription: "Alerts on unusual community moderation request volume over five minutes.",
  });

  const pendingModerationFilters = [
    { id: "CommunityPendingModeration", fn: fns.communityFn, event: "content_saved_pending_moderation" },
    { id: "SpotPendingModeration", fn: fns.spotsFn, event: "content_saved_pending_moderation" },
    { id: "TripChatPendingModeration", fn: fns.tripsFn, event: "chat_saved_pending_moderation" },
    { id: "AdminPendingModeration", fn: fns.adminFn, event: "curated_spot_saved_pending_moderation" },
  ] as const;

  for (const { id, fn, event } of pendingModerationFilters) {
    const metric = new logs.MetricFilter(stack, `${id}MetricFilter`, {
      logGroup: fn.logGroup,
      metricNamespace: "JaauKya/Moderation",
      metricName: id,
      filterPattern: logs.FilterPattern.stringValue("$.event", "=", event),
      metricValue: "1",
    });
    new cloudwatch.Alarm(stack, `${id}Alarm`, {
      metric: metric.metric({ period: cdk.Duration.minutes(5), statistic: "Sum" }),
      threshold: 1,
      evaluationPeriods: 1,
      alarmDescription: `Alerts when ${id} records content awaiting moderation.`,
    });
  }

  new cloudwatch.Alarm(stack, "BedrockInvocationVolumeAlarm", {
    metric: new cloudwatch.Metric({
      namespace: "AWS/Bedrock",
      metricName: "InvocationCount",
      dimensionsMap: { ModelId: bedrockModelId },
      statistic: "Sum",
      period: cdk.Duration.minutes(5),
      region: stack.region,
    }),
    threshold: bedrockInvocationAlarmThreshold,
    evaluationPeriods: 1,
    alarmDescription: "Alerts on elevated Bedrock model invocation volume; this is not a billing alarm.",
  });
}
