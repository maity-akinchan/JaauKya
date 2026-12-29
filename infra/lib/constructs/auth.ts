import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import type { Construct } from "constructs";

export interface AuthResources {
  userPool: cognito.UserPool;
  adminUserPool: cognito.UserPool;
  androidClient: cognito.UserPoolClient;
  webClient: cognito.UserPoolClient;
  adminClient: cognito.UserPoolClient;
}

const VERIFICATION_EMAIL_HTML = [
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
].join("");

export function createAuthResources(
  scope: Construct,
  enableMobileOtp: boolean
): AuthResources {
  const userPool = new cognito.UserPool(scope, "UserPool", {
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
      emailBody: VERIFICATION_EMAIL_HTML,
    },
    removalPolicy: cdk.RemovalPolicy.RETAIN,
  });

  // Privileged authentication is isolated from consumer accounts. Admin
  // routes receive tokens only from this required-TOTP-MFA issuer.
  const adminUserPool = new cognito.UserPool(scope, "AdminUserPool", {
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

  new cognito.CfnUserPoolGroup(scope, "PrivilegedAdminGroup", {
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

  const consumerGroups = [
    {
      id: "AdminGroup",
      groupName: "admin",
      description: "Platform administrators managing moderation, roles, curated spots, and audits",
      precedence: 0,
    },
    {
      id: "TravelerGroup",
      groupName: "traveler",
      description: "Travelers creating plans, discovering regions, and sharing spots",
      precedence: 1,
    },
    {
      id: "ParentGroup",
      groupName: "parent",
      description: "Parents reviewing shared family proposals and participating in community",
      precedence: 2,
    },
  ] as const;

  for (const group of consumerGroups) {
    new cognito.CfnUserPoolGroup(scope, group.id, {
      userPoolId: userPool.userPoolId,
      groupName: group.groupName,
      description: group.description,
      precedence: group.precedence,
    });
  }

  const androidClient = userPool.addClient("AndroidAppClient", {
    userPoolClientName: "jaaukya-android",
    generateSecret: false,
    authFlows: { userPassword: true, userSrp: true },
    preventUserExistenceErrors: true,
    accessTokenValidity: cdk.Duration.hours(1),
    idTokenValidity: cdk.Duration.hours(1),
    refreshTokenValidity: cdk.Duration.days(30),
  });

  const webClient = userPool.addClient("ParentWebClient", {
    userPoolClientName: "jaaukya-parent-web",
    generateSecret: false,
    authFlows: { userPassword: true, userSrp: true },
    preventUserExistenceErrors: true,
    accessTokenValidity: cdk.Duration.hours(1),
    idTokenValidity: cdk.Duration.hours(1),
    refreshTokenValidity: cdk.Duration.days(7),
  });

  return { userPool, adminUserPool, androidClient, webClient, adminClient };
}
