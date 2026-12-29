import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import type { Construct } from "constructs";
import type { AuthResources } from "./auth";
import type { LambdaResources } from "./lambdas";

const { GET, POST, PUT, PATCH, DELETE } = apigwv2.HttpMethod;

export function createHttpApi(
  scope: Construct,
  auth: AuthResources,
  fns: LambdaResources,
  allowedOrigins: string[]
): apigwv2.HttpApi {
  const jwtAuthorizer = new authorizers.HttpUserPoolAuthorizer("CognitoJwtAuth", auth.userPool, {
    userPoolClients: [auth.androidClient, auth.webClient],
  });
  const adminJwtAuthorizer = new authorizers.HttpUserPoolAuthorizer(
    "AdminCognitoJwtAuth",
    auth.adminUserPool,
    { userPoolClients: [auth.adminClient] }
  );

  const httpApi = new apigwv2.HttpApi(scope, "JaauKyaHttpApi", {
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

  const tripsInt = new integrations.HttpLambdaIntegration("TripsInt", fns.tripsFn);
  const familyInt = new integrations.HttpLambdaIntegration("FamilyInt", fns.familyFn);
  const assistantInt = new integrations.HttpLambdaIntegration("AssistantInt", fns.assistantFn);
  const updatesInt = new integrations.HttpLambdaIntegration("UpdatesInt", fns.updatesFn);
  const profileInt = new integrations.HttpLambdaIntegration("ProfileInt", fns.profileFn);
  const spotsInt = new integrations.HttpLambdaIntegration("SpotsInt", fns.spotsFn);
  const communityInt = new integrations.HttpLambdaIntegration("CommunityInt", fns.communityFn);
  const mediaInt = new integrations.HttpLambdaIntegration("MediaInt", fns.mediaFn);
  const searchInt = new integrations.HttpLambdaIntegration("SearchEventsInt", fns.searchEventsFn);
  const adminInt = new integrations.HttpLambdaIntegration("AdminInt", fns.adminFn);

  const consumerRoutes: Array<[string, apigwv2.HttpMethod[], integrations.HttpLambdaIntegration]> = [
    ["/v1/planner-counts", [GET], tripsInt],
    ["/v1/social", [GET, POST], tripsInt],
    ["/v1/social/{roomId}", [GET, POST], tripsInt],
    ["/v1/trips", [GET, POST], tripsInt],
    ["/v1/trips/{tripId}", [GET, PUT, DELETE], tripsInt],
    ["/v1/trips/{tripId}/messages", [GET, POST], tripsInt],
    ["/v1/trips/{tripId}/messages/{messageId}/vote", [POST], tripsInt],
    ["/v1/trips/{tripId}/messages/{messageId}/react", [POST], tripsInt],
    ["/v1/trips/{tripId}/messages/{messageId}/view", [POST], tripsInt],
    ["/v1/trips/{tripId}/members", [POST, DELETE], tripsInt],
    ["/v1/trips/{tripId}/options/compare", [POST], tripsInt],
    ["/v1/trips/{tripId}/tasks/{taskId}/answers", [POST], tripsInt],
    ["/v1/family/trips", [GET], familyInt],
    ["/v1/trips/{tripId}/versions", [GET, POST], familyInt],
    ["/v1/trips/{tripId}/versions/{versionNumber}", [GET, DELETE], familyInt],
    ["/v1/trips/{tripId}/versions/{versionNumber}/feedback", [POST], familyInt],
    ["/v1/voice/live", [POST], assistantInt],
    ["/v1/voice/presign", [POST], assistantInt],
    ["/v1/trips/{tripId}/ask", [POST], assistantInt],
    ["/v1/trips/{tripId}/updates", [GET, POST], updatesInt],
    ["/v1/profile/push", [POST], profileInt],
    ["/v1/circle/activity", [POST], profileInt],
    ["/v1/circle/invites", [POST], profileInt],
    ["/v1/circle/invites/redeem", [POST], profileInt],
    ["/v1/circle/contacts/match", [POST], profileInt],
    ["/v1/profile/mobile", [POST], profileInt],
    ["/v1/profile", [GET, PUT], profileInt],
    ["/v1/circle", [GET, POST], profileInt],
    ["/v1/circle/{connectionId}", [POST, DELETE], profileInt],
    ["/v1/regions", [GET], spotsInt],
    ["/v1/regions/{regionCode}/spots", [GET, POST], spotsInt],
    ["/v1/spots/{spotId}/rate", [POST], spotsInt],
    ["/v1/spots/{spotId}/highlight", [POST], spotsInt],
    ["/v1/feed", [GET], communityInt],
    ["/v1/regions/{regionCode}/threads", [GET, POST], communityInt],
    ["/v1/threads/{threadId}", [PATCH, DELETE], communityInt],
    ["/v1/threads/{threadId}/comments", [GET, POST], communityInt],
    ["/v1/threads/{threadId}/helpful", [POST], communityInt],
    ["/v1/reports", [POST], communityInt],
    ["/v1/media/presign", [POST], mediaInt],
    ["/v1/media/{mediaId}", [GET], mediaInt],
    ["/v1/search/places", [POST], searchInt],
    ["/v1/places/enrich", [POST], searchInt],
    ["/v1/location/search", [GET], searchInt],
    ["/v1/location/nearby", [POST], searchInt],
    ["/v1/location/route", [POST], searchInt],
    ["/v1/events", [GET], searchInt],
  ];

  for (const [routePath, methods, integration] of consumerRoutes) {
    httpApi.addRoutes({ path: routePath, methods, integration });
  }

  // Every admin route requires the dedicated MFA-enforced admin JWT authorizer.
  const adminRoutes: Array<[string, apigwv2.HttpMethod[]]> = [
    ["/v1/admin/overview", [GET]],
    ["/v1/admin/users", [GET]],
    ["/v1/admin/users/{userSub}", [PUT]],
    ["/v1/admin/moderation", [GET]],
    ["/v1/admin/moderation/reports/{reportId}/resolve", [POST]],
    ["/v1/admin/content/{targetType}/{targetId}/moderate", [POST]],
    ["/v1/admin/spots", [POST]],
    ["/v1/admin/spots/{spotId}", [PUT]],
    ["/v1/admin/regions/{regionCode}/poster", [PUT]],
    ["/v1/admin/audit", [GET]],
    ["/v1/admin/trip-deletions", [GET]],
  ];

  for (const [routePath, methods] of adminRoutes) {
    httpApi.addRoutes({
      path: routePath,
      methods,
      integration: adminInt,
      authorizer: adminJwtAuthorizer,
    });
  }

  return httpApi;
}
