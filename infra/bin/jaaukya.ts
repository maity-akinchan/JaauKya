#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { JaauKyaStack } from "../lib/jaaukya-stack";

const app = new cdk.App();

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",").map((s) => s.trim())
  : ["http://localhost:3000"];

new JaauKyaStack(app, "JaauKyaStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.JAAUKYA_AWS_REGION ?? process.env.AWS_REGION ?? "ap-south-1",
  },
  allowedOrigins,
  bedrockModelId: process.env.BEDROCK_MODEL_ID ?? "amazon.nova-lite-v1:0",
  searchApiKey: process.env.SEARCH_API_KEY,
  searchApiProvider: process.env.SEARCH_API_PROVIDER ?? "tavily",
});
