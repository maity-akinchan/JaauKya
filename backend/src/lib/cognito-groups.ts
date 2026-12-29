import {
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";

export async function syncCognitoRoleGroup(
  cognito: Pick<CognitoIdentityProviderClient, "send">,
  userPoolId: string,
  username: string,
  targetRole: string,
  managedGroups: readonly string[]
): Promise<void> {
  if (!userPoolId || !username) return;
  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      Username: username,
      GroupName: targetRole,
    })
  );
  for (const group of managedGroups) {
    if (group === targetRole) continue;
    try {
      await cognito.send(
        new AdminRemoveUserFromGroupCommand({
          UserPoolId: userPoolId,
          Username: username,
          GroupName: group,
        })
      );
    } catch {
      // User may not belong to this group yet.
    }
  }
}
